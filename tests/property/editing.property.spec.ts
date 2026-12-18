import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import {
  applyCutToMentionsValue,
  applyInputChangeToMentionsValue,
  applyInsertTextToMentionsValue,
  applyPasteToMentionsValue,
  getMarkupSelectionRange,
} from '../../src/MentionsInputEditing'
import getPlainText from '../../src/utils/getPlainText'
import { domainContentOptions, domainValueModel } from './arbitraries/domain'
import {
  applyEditToModel,
  isInsideMention,
  plainTextEdit,
  snapOutOfMentions,
  touchesMention,
} from './arbitraries/edits'
import type { PlainTextEdit } from './arbitraries/edits'
import { childrenCaseFor } from './arbitraries/config'
import { normalizeNewlines } from './arbitraries/text'
import {
  buildValueModel,
  createMentionSegment,
  mentionSegment,
  safeText,
} from './arbitraries/value'
import { KNOWN_BUGS, avoids, knownBug } from './knownBugs'
import type { Segment, ValueModel } from './arbitraries/value'
import type { ConfigCase } from './arbitraries/config'

// Contract (README "Editing", "Clipboard"): inserted, pasted or cut text
// replaces the selection, which first grows to cover any mention it cuts into.
// Line breaks are stored as `\n`. The caret lands right after what was inserted,
// or where the removed text was.

const selectionIn = (model: ValueModel): fc.Arbitrary<{ start: number; end: number }> =>
  fc
    .tuple(fc.nat({ max: model.plain.length }), fc.nat({ max: model.plain.length }))
    .map(([first, second]) => ({ start: Math.min(first, second), end: Math.max(first, second) }))

const withCarriageReturns = (text: string): fc.Arbitrary<string> =>
  fc.constantFrom(text, text.replaceAll('\n', '\r\n'), text.replaceAll('\n', '\r'))

const insertCase = domainValueModel().chain((model) =>
  fc.record({
    model: fc.constant(model),
    selection: selectionIn(model),
    inserted: fc.oneof(
      safeText(model.configCase, { ...domainContentOptions(), maxLength: 6 }).map(
        (text): Segment[] => [{ kind: 'text', text: normalizeNewlines(text) }]
      ),
      fc
        .array(mentionSegment(model.configCase, withoutCarriageReturn()), {
          minLength: 1,
          maxLength: 2,
        })
        .map((segments): Segment[] => segments)
    ),
  })
)

function withoutCarriageReturn(): { avoid: ReadonlySet<string> } {
  return { avoid: new Set([...(domainContentOptions().avoid ?? []), '\r']) }
}

const markupOf = (segments: ReadonlyArray<Segment>): string =>
  segments.map((segment) => (segment.kind === 'text' ? segment.text : segment.markup)).join('')

const plainOf = (segments: ReadonlyArray<Segment>): string =>
  segments.map((segment) => (segment.kind === 'text' ? segment.text : segment.shown)).join('')

const defaultCase = childrenCaseFor(['@'])

const mentionOf = (configCase: ConfigCase, id: string, display: string): Segment =>
  createMentionSegment(configCase, 0, id, display)

describe('MentionsInputEditing properties', () => {
  test.prop([insertCase])(
    'inserting text or markup replaces the selection grown to whole mentions',
    ({ model, selection, inserted }) => {
      const { config } = model.configCase
      const result = applyInsertTextToMentionsValue(
        model.value,
        config,
        selection.start,
        selection.end,
        markupOf(inserted)
      )
      const expected = applyEditToModel(model, selection.start, selection.end, inserted)
      const snapped = snapOutOfMentions(model.segments, selection.start, selection.end)

      expect(result.value).toBe(expected.value)
      expect(result.snapshot.plainText).toBe(expected.plain)
      expect(result.nextSelectionStart).toBe(snapped.start + plainOf(inserted).length)
    }
  )

  test.prop([
    domainValueModel().chain((model) =>
      fc.record({
        model: fc.constant(model),
        selection: selectionIn(model),
        text: safeText(model.configCase, { ...domainContentOptions(), maxLength: 6 })
          .map(normalizeNewlines)
          .chain(withCarriageReturns),
      })
    ),
  ])('pasting CRLF or CR text stores the same value as LF text', ({ model, selection, text }) => {
    const { config } = model.configCase
    const pasted = applyPasteToMentionsValue(
      model.value,
      config,
      selection.start,
      selection.end,
      text
    )
    const normalized = applyPasteToMentionsValue(
      model.value,
      config,
      selection.start,
      selection.end,
      normalizeNewlines(text)
    )

    expect(pasted).toEqual(normalized)
  })

  test.prop([
    domainValueModel().chain((model) => fc.tuple(fc.constant(model), selectionIn(model))),
  ])(
    'the markup range of a selection holds exactly the selected text, grown to whole mentions',
    ([model, { start, end }]) => {
      const { config } = model.configCase
      const range = getMarkupSelectionRange(model.value, config, start, end)
      const snapped = snapOutOfMentions(model.segments, start, end)

      expect(
        getPlainText(model.value.slice(range.markupStartIndex, range.markupEndIndex), config)
      ).toBe(model.plain.slice(snapped.start, snapped.end))
    }
  )

  const modelAndRange = domainValueModel().chain((model) =>
    fc.tuple(fc.constant(model), selectionIn(model))
  )

  const cutsNothingWithoutSelection = (model: ValueModel, caret: number): void => {
    expect(applyCutToMentionsValue(model.value, model.configCase.config, caret, caret).value).toBe(
      model.value
    )
  }

  test.prop([
    modelAndRange.filter(
      ([model, { start, end }]) =>
        !(avoids(KNOWN_BUGS.cutWithoutSelection) && start === end && isInsideMention(model, start))
    ),
  ])(
    'cut removes the selection grown to whole mentions, and nothing without one',
    ([model, range]) => {
      const { start, end } = range
      const result = applyCutToMentionsValue(model.value, model.configCase.config, start, end)

      if (start === end) {
        cutsNothingWithoutSelection(model, start)
      } else {
        expect(result.value).toBe(applyEditToModel(model, start, end, '').value)
      }
    }
  )

  knownBug(KNOWN_BUGS.cutWithoutSelection, 'cut with the caret inside a mention', () => {
    cutsNothingWithoutSelection(
      buildValueModel(defaultCase, [mentionOf(defaultCase, 'aa', 'Alice')]),
      1
    )
  })

  const caretLandsWhereTextWas = (model: ValueModel, start: number, end: number): void => {
    const result = applyCutToMentionsValue(model.value, model.configCase.config, start, end)

    expect(result.nextSelectionStart).toBe(snapOutOfMentions(model.segments, start, end).start)
  }

  test.prop([
    modelAndRange.filter(
      ([model, { start, end }]) =>
        start !== end && !(avoids(KNOWN_BUGS.caretAfterCut) && isInsideMention(model, start))
    ),
  ])('after a cut the caret is where the removed text was', ([model, { start, end }]) =>
    caretLandsWhereTextWas(model, start, end)
  )

  knownBug(KNOWN_BUGS.caretAfterCut, 'cut from inside a mention to past its end', () => {
    caretLandsWhereTextWas(
      buildValueModel(defaultCase, [
        mentionOf(defaultCase, 'aa', 'Alice'),
        { kind: 'text', text: ' and Bob' },
      ]),
      2,
      9
    )
  })

  test.prop([
    modelAndRange.filter(([model, { start, end }]) => start !== end && !model.value.includes('\r')),
  ])('pasting the cut markup back where it was restores the value', ([model, { start, end }]) => {
    const { config } = model.configCase
    const range = getMarkupSelectionRange(model.value, config, start, end)
    const clipboard = model.value.slice(range.markupStartIndex, range.markupEndIndex)
    const cut = applyCutToMentionsValue(model.value, config, start, end)
    const at = snapOutOfMentions(model.segments, start, end).start
    const pasted = applyPasteToMentionsValue(cut.value, config, at, at, clipboard)

    expect(pasted.value).toBe(model.value)
  })

  const caretFollowsInsertedText = (model: ValueModel, edit: PlainTextEdit): void => {
    const result = applyInputChangeToMentionsValue(
      model.value,
      edit.newPlain,
      model.configCase.config,
      edit.selectionStartBefore,
      edit.selectionEndBefore,
      edit.selectionEndAfter,
      edit.selectionEndBefore,
      edit.inserted === '' ? null : edit.inserted
    )
    const expected = applyEditToModel(model, edit.affectedStart, edit.affectedEnd, edit.inserted)
    const snapped = snapOutOfMentions(model.segments, edit.affectedStart, edit.affectedEnd)

    expect(result.value).toBe(expected.value)
    expect(result.nextSelectionStart).toBe(snapped.start + edit.inserted.length)
  }

  test.prop([
    domainValueModel()
      .chain((model) => plainTextEdit(model).map((edit) => ({ model, edit })))
      .filter(
        ({ model, edit }) =>
          !(
            avoids(KNOWN_BUGS.caretAfterMentionEdit) &&
            touchesMention(model, edit.affectedStart, edit.affectedEnd)
          )
      ),
  ])('after typing or deleting, the caret is right after the inserted text', ({ model, edit }) =>
    caretFollowsInsertedText(model, edit)
  )

  knownBug(
    KNOWN_BUGS.caretAfterMentionEdit,
    'typing before the last character of a mention',
    () => {
      // "Alice" is a mention; the caret sits between "c" and "e" and the user types "x".
      const model = buildValueModel(defaultCase, [
        mentionOf(defaultCase, 'aa', 'Alice'),
        { kind: 'text', text: ' and Bob' },
      ])
      caretFollowsInsertedText(model, {
        kind: 'replace',
        newPlain: 'Alicxe and Bob',
        selectionStartBefore: 4,
        selectionEndBefore: 4,
        selectionEndAfter: 5,
        affectedStart: 4,
        affectedEnd: 4,
        inserted: 'x',
      })
    }
  )

  test.prop([domainValueModel()])('the snapshot agrees with the value', (model) => {
    const result = applyInsertTextToMentionsValue(model.value, model.configCase.config, 0, 0, '')

    expect(result.value).toBe(model.value)
    expect(result.snapshot.plainText).toBe(model.plain)
    expect(result.snapshot.mentions).toEqual(model.mentions)
    expect(buildValueModel(model.configCase, model.segments).value).toBe(model.value)
  })
})

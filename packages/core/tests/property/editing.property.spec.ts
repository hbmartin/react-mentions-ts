import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import readConfigFromChildren from '../../src/utils/readConfigFromChildren'
import Mention from '../../src/Mention'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import type { MentionComponentProps } from '../../src/types'
import { parse, project } from '../../src/engine/document'
import { copy, edit, selection } from '../../src/engine/edits'
import type { EditResult, Frame, Intent } from '../../src/engine/edits'
import getPlainText from '../../src/utils/getPlainText'
import { getTrustedClipboardMarkup } from '../../src/utils/mentionsClipboard'
import { domainContentOptions, domainValueModel } from './arbitraries/domain'
import {
  applyControlEditToModel,
  controlTextOf,
  controlToPlain,
  editIsModeled,
  frameFor,
  modelsEditsExactly,
  plainTextEdit,
  plainToControl,
  touchesMention,
  toExpectedMention,
} from './arbitraries/edits'
import type { PlainTextEdit } from './arbitraries/edits'
import { normalizeNewlines } from './arbitraries/text'
import { KNOWN_BUGS, avoids, knownBug } from './knownBugs'
import { propertyTimeout } from './fcConfig'
import { buildValueModel, mentionSegment, safeText } from './arbitraries/value'
import type { Segment, ValueModel } from './arbitraries/value'

// Contract (README "Editing", "Clipboard", docs/architecture/v7/README.md section 3):
// inserted, pasted or cut text replaces the selection, which first grows to cover
// any mention it cuts into. Line breaks are stored as `\n`. The caret lands right
// after what was inserted, or where the removed text was.
//
// v7: 6.0's MentionsInputEditing helpers are gone. Insert, paste and cut are the
// engine's `insert-text`, `paste` and `cut` intents, a native change is `input`, and
// the markup range of a selection is what `copy` reports.
//
// A textarea folds CRLF and CR to LF (docs/architecture/v7/README.md section 2), so
// selections and carets are control offsets. The reference model maps them to the
// plain text, which keeps every CR the value stores (applyControlEditToModel).

const editableModel = domainValueModel().filter(modelsEditsExactly)

/** A selection of the control text, in control offsets. */
const selectionIn = (model: ValueModel): fc.Arbitrary<{ start: number; end: number }> => {
  const { length } = controlTextOf(model.plain)
  return fc
    .tuple(fc.nat({ max: length }), fc.nat({ max: length }))
    .map(([first, second]) => ({ start: Math.min(first, second), end: Math.max(first, second) }))
}

const withCarriageReturns = (text: string): fc.Arbitrary<string> =>
  fc.constantFrom(text, text.replaceAll('\n', '\r\n'), text.replaceAll('\n', '\r'))

const insertCase = editableModel.chain((model) =>
  fc
    .record({
      model: fc.constant(model),
      selection: selectionIn(model),
      inserted: fc.oneof(
        safeText(model.configCase, { ...domainContentOptions(), maxLength: 6 }).map(
          (text): Segment[] => [{ kind: 'text', text: normalizeNewlines(text) }]
        ),
        fc
          .array(mentionSegment(model.configCase, domainContentOptions()), {
            minLength: 1,
            maxLength: 2,
          })
          .map((segments): Segment[] => segments)
          .filter((segments) =>
            segments.every(
              (segment) => segment.kind !== 'mention' || segment.markup !== segment.shown
            )
          )
      ),
    })
    .filter(({ model, selection: range, inserted }) =>
      editIsModeled(model, range.start, range.end, inserted)
    )
)

const markupOf = (segments: ReadonlyArray<Segment>): string =>
  segments.map((segment) => (segment.kind === 'text' ? segment.text : segment.markup)).join('')

/** Whether plain offset `at` holds a CR in free text, outside every mention's display. */
const isFreeCarriageReturn = (model: ValueModel, at: number): boolean =>
  model.plain[at] === '\r' &&
  !model.mentions.some(
    ({ plainTextIndex, display }) => plainTextIndex <= at && at < plainTextIndex + display.length
  )

/** Whether free text in plain `[start, end)` holds a CR, which a paste folds to LF. */
const holdsFreeCarriageReturn = (
  model: ValueModel,
  range: { start: number; end: number }
): boolean =>
  Array.from({ length: range.end - range.start }, (_, offset) => range.start + offset).some((at) =>
    isFreeCarriageReturn(model, at)
  )

/** Control offsets right after a free CR that is a break of its own (no LF follows it). */
const afterLoneCarriageReturns = (model: ValueModel): number[] =>
  Array.from({ length: model.plain.length }, (_, at) => at)
    .filter((at) => isFreeCarriageReturn(model, at) && model.plain[at + 1] !== '\n')
    .map((at) => plainToControl(model.plain, at + 1))

type Result = EditResult<Record<string, unknown>>

/** One `@` mention child with the default markup, `@[display](id)`. */
const atConfig = readConfigFromChildren([
  createElement(Mention, {
    key: 0,
    trigger: '@',
    data: [],
  }) as ReactElement<MentionComponentProps>,
])

/** PBT-027: whether pasting plain `[start, end)` back puts an LF after a mention's CR. */
const pasteFoldsIntoMention = (model: ValueModel, range: { start: number; end: number }): boolean =>
  model.mentions.some(({ plainTextIndex, display }) => {
    const end = plainTextIndex + display.length
    return (
      plainTextIndex >= range.start &&
      end < range.end &&
      model.plain[end - 1] === '\r' &&
      isFreeCarriageReturn(model, end)
    )
  })

/** The value and caret after an engine edit; `unchanged` keeps the frame's. */
const outcome = (before: Frame, result: Result): { value: string; caret: number } => {
  if (result.type === 'rejected') {
    throw new Error(`edit rejected: ${result.reason}`)
  }
  return result.type === 'changed'
    ? { value: result.doc.value, caret: result.selection.start }
    : { value: before.view.doc.value, caret: (result.selection ?? before.selection).start }
}

const run = (model: ValueModel, start: number, end: number, intent: Intent) => {
  const frame = frameFor(model.value, model.configCase.config, start, end)
  const result = edit(frame, intent)
  return { frame, result, ...outcome(frame, result) }
}

// Every property's time grows with FC_NUM_RUNS, also on the regular runner. The two about lone
// CRs need the most: most values sampled for them have none, so many runs are rejected.
const timeout = propertyTimeout(5)

describe('engine editing properties (6.0: MentionsInputEditing)', { timeout }, () => {
  test.prop([insertCase])(
    'inserting text or markup replaces the selection grown to whole mentions',
    ({ model, selection: range, inserted }) => {
      const { result, value, caret } = run(model, range.start, range.end, {
        type: 'insert-text',
        text: markupOf(inserted),
      })
      const expected = applyControlEditToModel(model, range.start, range.end, inserted)

      expect(value).toBe(expected.model.value)
      expect(result.type === 'changed' ? result.doc.plainText : model.plain).toBe(
        expected.model.plain
      )
      expect(caret).toBe(expected.caret)
    }
  )

  test.prop([
    editableModel.chain((model) =>
      fc.record({
        model: fc.constant(model),
        selection: selectionIn(model),
        text: safeText(model.configCase, { ...domainContentOptions(), maxLength: 6 })
          .map(normalizeNewlines)
          .chain(withCarriageReturns),
      })
    ),
  ])(
    'pasting CRLF or CR text stores the same value as LF text',
    ({ model, selection: range, text }) => {
      const pasted = run(model, range.start, range.end, { type: 'paste', text })
      const normalized = run(model, range.start, range.end, {
        type: 'paste',
        text: normalizeNewlines(text),
      })

      expect(pasted.result).toEqual(normalized.result)
    }
  )

  test.prop([editableModel.chain((model) => fc.tuple(fc.constant(model), selectionIn(model)))])(
    'copy holds exactly the selected text, and markup grown to whole mentions',
    ([model, { start, end }]) => {
      const { config } = model.configCase
      const fragment = copy(frameFor(model.value, config, start, end))
      const { plain: grown } = applyControlEditToModel(model, start, end, '')

      // v7: copy and cut with nothing selected are no-ops (docs/architecture/v7/README.md section 2).
      if (start === end) {
        expect(fragment).toBeNull()
        return
      }
      // The text flavour is what the control shows; the markup keeps the stored CRs.
      expect(fragment?.text).toBe(controlTextOf(model.plain).slice(start, end))
      expect(getPlainText(fragment?.markup ?? '', config)).toBe(
        model.plain.slice(grown.start, grown.end)
      )
    }
  )

  const modelAndRange = editableModel.chain((model) =>
    fc.tuple(fc.constant(model), selectionIn(model))
  )

  // What the HTML flavour carries: the markup, and where the copied text starts in it. The
  // encoding itself has examples (mentionsClipboard.spec.ts); jsdom keeps every document a
  // DOMParser makes, so running it here would slow each run down.
  test.prop([modelAndRange, fc.boolean(), fc.boolean()])(
    'a paste trusts the markup of any copy or cut with the text it took',
    ([model, range], singleLine, cut) => {
      const { config } = model.configCase
      const view = project(parse(model.value, config), singleLine)
      const start = Math.min(range.start, view.text.length)
      const end = Math.min(range.end, view.text.length)
      const fragment = copy({ view, selection: selection(start, end) }, cut)
      if (fragment === null) {
        return
      }

      expect(getTrustedClipboardMarkup(fragment, fragment.text, config)).toBe(fragment.markup)
    }
  )

  const cutCase = modelAndRange.filter(([model, { start, end }]) =>
    editIsModeled(model, start, end, '')
  )

  // PBT-006 (cut with nothing selected removed the mention around the caret) is fixed in
  // v7: a collapsed cut is a no-op.
  test.prop([cutCase])(
    'cut removes the selection grown to whole mentions, and nothing without one',
    ([model, { start, end }]) => {
      expect(run(model, start, end, { type: 'cut' }).value).toBe(
        start === end ? model.value : applyControlEditToModel(model, start, end, '').model.value
      )
    }
  )

  // PBT-008 (the caret after a cut from inside a mention) is fixed in v7: the caret goes
  // to the start of the widened range (docs/architecture/v7/README.md, "Worked cut").
  test.prop([cutCase.filter(([, { start, end }]) => start !== end)])(
    'after a cut the caret is where the removed text was',
    ([model, { start, end }]) => {
      expect(run(model, start, end, { type: 'cut' }).caret).toBe(
        applyControlEditToModel(model, start, end, '').caret
      )
    }
  )

  // A paste folds a free CR to LF, and a cut that leaves a free CR before an LF adds a
  // guard LF (docs/architecture/v7/README.md section 3). Either way the round trip
  // restores what the control shows, and the stored bytes when neither applies. An LF
  // the paste folds from a CR right after a mention's own CR is PBT-027.
  test.prop([
    cutCase.filter(
      ([model, { start, end }]) =>
        start !== end &&
        !(
          avoids(KNOWN_BUGS.lineBreakFoldsIntoMention) &&
          pasteFoldsIntoMention(model, applyControlEditToModel(model, start, end, '').plain)
        )
    ),
  ])('pasting the cut markup back where it was restores the value', ([model, { start, end }]) => {
    const { config } = model.configCase
    const clipboard = copy(frameFor(model.value, config, start, end))?.markup ?? ''
    const cut = run(model, start, end, { type: 'cut' })
    const expected = applyControlEditToModel(model, start, end, '')
    const pasted = outcome(
      frameFor(cut.value, config, cut.caret),
      edit(frameFor(cut.value, config, cut.caret), { type: 'paste', text: clipboard })
    )

    expect(controlTextOf(getPlainText(pasted.value, config))).toBe(controlTextOf(model.plain))
    if (!expected.guard && !holdsFreeCarriageReturn(model, expected.plain)) {
      expect(pasted.value).toBe(model.value)
    }
  })

  const caretFollowsInsertedText = (model: ValueModel, plainEdit: PlainTextEdit): void => {
    const { value, caret } = run(
      model,
      plainEdit.selectionStartBefore,
      plainEdit.selectionEndBefore,
      {
        type: 'input',
        textAfter: plainEdit.newPlain,
        selectionAfter: selection(plainEdit.selectionEndAfter),
        data: plainEdit.inserted === '' ? null : plainEdit.inserted,
        composing: false,
      }
    )
    const expected = applyControlEditToModel(
      model,
      plainEdit.affectedStart,
      plainEdit.affectedEnd,
      plainEdit.inserted
    )

    expect(value).toBe(expected.model.value)
    expect(caret).toBe(expected.caret)
  }

  // PBT-007 (the caret after an edit that removes a mention) is fixed in v7: when the
  // native text and the edited value disagree, the caret goes after the insertion.
  // A textarea folds CR into LF before it reports a change, so a native edit never
  // inserts one (plainTextEdit edits the control text).
  test.prop([
    editableModel
      .chain((model) => plainTextEdit(model).map((plainEdit) => ({ model, plainEdit })))
      .filter(({ model, plainEdit }) =>
        editIsModeled(model, plainEdit.affectedStart, plainEdit.affectedEnd, plainEdit.inserted)
      ),
  ])(
    'after typing or deleting, the caret is right after the inserted text',
    ({ model, plainEdit }) => caretFollowsInsertedText(model, plainEdit)
  )

  // Contract (docs/architecture/v7/README.md section 3, "Applying a replacement", step 2):
  // where a surviving free CR would fold with a newly adjacent LF, the engine inserts a
  // guard LF, so the control shows exactly what the person typed. Random edits rarely
  // start right after a lone CR, so these do.
  const guardCase = editableModel
    .map((model) => ({ model, offsets: afterLoneCarriageReturns(model) }))
    .filter(({ offsets }) => offsets.length > 0)
    .chain(({ model, offsets }) => {
      const text = controlTextOf(model.plain)
      return (
        fc
          .tuple(
            fc.constantFrom(...offsets),
            fc.nat({ max: text.length }),
            fc.constantFrom('', '\n')
          )
          // A native edit that leaves the control text as it was is a no-op (plainTextEdit).
          .filter(
            ([at, until, inserted]) =>
              until >= at && text.slice(0, at) + inserted + text.slice(until) !== text
          )
          .map(([at, until, inserted]): { model: ValueModel; plainEdit: PlainTextEdit } => ({
            model,
            plainEdit: {
              kind: 'replace',
              newPlain: text.slice(0, at) + inserted + text.slice(until),
              selectionStartBefore: at,
              selectionEndBefore: until,
              selectionEndAfter: at + inserted.length,
              affectedStart: at,
              affectedEnd: until,
              inserted,
            },
          }))
      )
    })
    .filter(({ model, plainEdit }) =>
      editIsModeled(model, plainEdit.affectedStart, plainEdit.affectedEnd, plainEdit.inserted)
    )

  test.prop([guardCase])(
    'an edit right after a lone CR keeps that CR its own break',
    ({ model, plainEdit }) => {
      caretFollowsInsertedText(model, plainEdit)
      const { affectedStart, affectedEnd } = plainEdit
      if (
        touchesMention(
          model,
          controlToPlain(model.plain, affectedStart),
          controlToPlain(model.plain, affectedEnd)
        )
      ) {
        return
      }
      // With no mention to grow over, the control shows exactly the typed text.
      const { value } = run(model, plainEdit.selectionStartBefore, plainEdit.selectionEndBefore, {
        type: 'input',
        textAfter: plainEdit.newPlain,
        selectionAfter: selection(plainEdit.selectionEndAfter),
        data: plainEdit.inserted === '' ? null : plainEdit.inserted,
        composing: false,
      })
      expect(controlTextOf(getPlainText(value, model.configCase.config))).toBe(plainEdit.newPlain)
    }
  )

  /** An edit of a value with CRs: what the frame selects, the intent, and what it replaces. */
  interface CarriageReturnEdit {
    readonly model: ValueModel
    readonly selection: { start: number; end: number }
    readonly intent: Intent
    readonly affected: { start: number; end: number }
    readonly inserted: string
  }

  const carriageReturnEdit = editableModel
    .filter((model) => model.value.includes('\r'))
    .chain((model): fc.Arbitrary<CarriageReturnEdit> => {
      const native = plainTextEdit(model).map((plainEdit): CarriageReturnEdit => ({
        model,
        selection: { start: plainEdit.selectionStartBefore, end: plainEdit.selectionEndBefore },
        intent: {
          type: 'input',
          textAfter: plainEdit.newPlain,
          selectionAfter: selection(plainEdit.selectionEndAfter),
          data: plainEdit.inserted === '' ? null : plainEdit.inserted,
          composing: false,
        },
        affected: { start: plainEdit.affectedStart, end: plainEdit.affectedEnd },
        inserted: plainEdit.inserted,
      }))
      const typed = fc
        .tuple(
          selectionIn(model),
          fc.constantFrom('paste' as const, 'insert-text' as const),
          safeText(model.configCase, { ...domainContentOptions(), maxLength: 6 }).chain(
            withCarriageReturns
          )
        )
        .map(([range, type, text]): CarriageReturnEdit => ({
          model,
          selection: range,
          intent: { type, text },
          affected: range,
          inserted: normalizeNewlines(text),
        }))
      const cut = selectionIn(model)
        .filter(({ start, end }) => start !== end)
        .map((range): CarriageReturnEdit => ({
          model,
          selection: range,
          intent: { type: 'cut' },
          affected: range,
          inserted: '',
        }))
      return fc.oneof(native, typed, cut)
    })
    .filter(({ model, affected, inserted }) =>
      editIsModeled(model, affected.start, affected.end, inserted)
    )

  // Contract (docs/architecture/v7/README.md section 3, "Splice the exact stored target";
  // README "Editing"): an edit replaces its stored range, grown to whole mentions, and
  // nothing else. A CR the value stores outside that range, which the control shows as a
  // folded LF, survives byte for byte; the edit itself stores no CR (a guard is an LF).
  test.prop([carriageReturnEdit])(
    'an edit keeps every stored CR outside its range byte for byte',
    ({ model, selection: range, intent, affected, inserted }) => {
      const { result } = run(model, range.start, range.end, intent)
      const expected = applyControlEditToModel(model, affected.start, affected.end, inserted)

      if (result.type !== 'changed') {
        expect(result.type).toBe('unchanged')
        expect(expected.model.value).toBe(model.value)
        return
      }
      const { replaced, inserted: stored } = result.splice
      const { value } = result.doc
      expect(replaced).toEqual(expected.stored)
      expect(value.slice(0, replaced.start)).toBe(model.value.slice(0, replaced.start))
      expect(value.slice(stored.end)).toBe(model.value.slice(replaced.end))
      expect(value.slice(stored.start, stored.end)).not.toContain('\r')
    }
  )

  test.prop([domainValueModel()])('the parsed document agrees with the value', (model) => {
    const { config } = model.configCase
    const doc = parse(model.value, config)

    expect(edit(frameFor(model.value, config, 0), { type: 'insert-text', text: '' })).toEqual({
      type: 'unchanged',
    })
    expect(doc.plainText).toBe(model.plain)
    expect(doc.occurrences.map((occurrence) => toExpectedMention(config, occurrence))).toEqual(
      model.mentions
    )
    expect(buildValueModel(model.configCase, model.segments).value).toBe(model.value)
  })

  describe('a line break after a mention that ends with CR (PBT-027)', () => {
    // Contract (docs/architecture/v7/README.md section 3, "Applying a replacement",
    // step 2): where a surviving CR would consume a newly adjacent LF intended as a
    // second break, the engine inserts a guard LF, so the textarea shows the break the
    // person typed. The guard covers a CR in free text only, so an LF that comes to
    // follow a mention's CR folds into it, and the person's line break does not show.
    const typeInto = (value: string, at: number, textAfter: string, caretAfter: number) => {
      const frame = frameFor(value, atConfig, at)
      const result = edit(frame, {
        type: 'input',
        textAfter,
        selectionAfter: selection(caretAfter),
        data: null,
        composing: false,
      })
      return result.type === 'changed' ? result.view.text : frame.view.text
    }

    knownBug(KNOWN_BUGS.lineBreakFoldsIntoMention, 'Enter after "@[a\\r](1)"', () => {
      expect(typeInto('@[a\r](1)', 2, 'a\n\n', 3)).toBe('a\n\n')
    })

    knownBug(
      KNOWN_BUGS.lineBreakFoldsIntoMention,
      'Backspace over the "X" in "@[a\\r](1)X\\nb"',
      () => {
        expect(typeInto('@[a\r](1)X\nb', 3, 'a\n\nb', 2)).toBe('a\n\nb')
      }
    )
  })

  describe('single-line input (PBT-026)', () => {
    // Contract (docs/architecture/v7/README.md section 2, README "Upgrading to v7"): a
    // single-line input hides the line breaks the value keeps. Hidden is not undeletable:
    // once the person deletes everything the input shows, nothing should be left behind.
    const config = atConfig
    /** Backspace, or Delete with `forward`: a collapsed caret removes one character. */
    const deleteKey = (frame: Frame, forward = false): EditResult<Record<string, unknown>> => {
      const { start, end } = frame.selection
      const { text } = frame.view
      const from = start === end && !forward ? start - 1 : start
      const to = start === end && forward ? end + 1 : end
      return edit(frame, {
        type: 'input',
        textAfter: text.slice(0, from) + text.slice(to),
        selectionAfter: selection(from),
        inputType: forward ? 'deleteContentForward' : 'deleteContentBackward',
        composing: false,
      })
    }

    // PBT-026, fixed: a deletion that leaves no visible text takes the whole value.
    it('three Backspaces over "ac\\nd" (shown "acd") empty it', () => {
      let frame = frameFor('ac\nd', config, 3, 3, true)
      const steps: Array<{ shown: string; value: string }> = []
      for (let press = 0; press < 3; press += 1) {
        const result = deleteKey(frame)
        expect(result.type).toBe('changed')
        if (result.type !== 'changed') {
          return
        }
        frame = { view: result.view, config, selection: result.selection }
        steps.push({ shown: frame.view.text, value: frame.view.doc.value })
      }
      // Each press removes one shown character; the last also takes the hidden break.
      expect(steps).toEqual([
        { shown: 'ac', value: 'ac\n' },
        { shown: 'a', value: 'a\n' },
        { shown: '', value: '' },
      ])
    })

    it('select all and Delete on "ab\\n" empties it', () => {
      const frame = frameFor('ab\n', config, 0, 2, true)
      const result = deleteKey(frame, true)

      expect(result.type === 'changed' ? result.doc.value : frame.view.doc.value).toBe('')
    })

    // Free text, hidden breaks (LF, CRLF, CR), a mention, one whose display starts with a
    // break, and one the input hides whole.
    const PIECES = ['a', 'b', ' ', '\n', '\r\n', '\r', '@[Ada](1)', '@[\nBo](2)', '@[\n](3)']

    test.prop([
      fc
        .array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 8 })
        .map((pieces) => pieces.join('')),
      fc.array(fc.tuple(fc.nat(), fc.nat()), { minLength: 30, maxLength: 30 }),
    ])(
      'deleting everything the input shows, in any order and any ranges, leaves an empty value',
      (value, picks) => {
        let frame = frameFor(value, config, 0, 0, true)
        fc.pre(frame.view.text.length > 0)
        for (const [first, second] of picks) {
          const { text } = frame.view
          if (text.length === 0) {
            break
          }
          const start = first % text.length
          const end = start + 1 + (second % (text.length - start))
          // One character goes with Backspace at a caret after it, more with Delete on a selection.
          const result = edit(
            { ...frame, selection: end - start === 1 ? selection(end) : selection(start, end) },
            {
              type: 'input',
              textAfter: text.slice(0, start) + text.slice(end),
              selectionAfter: selection(start),
              inputType: end - start === 1 ? 'deleteContentBackward' : 'deleteContentForward',
              composing: false,
            }
          )
          expect(result.type).toBe('changed')
          if (result.type !== 'changed') {
            return
          }
          frame = { view: result.view, config, selection: result.selection }
        }
        expect(frame.view.text).toBe('')
        expect(frame.view.doc.value).toBe('')
      }
    )

    test.prop([
      fc
        .array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 8 })
        .map((pieces) => pieces.join('')),
      fc.nat(),
      fc.nat(),
    ])(
      'deleting some of what the input shows keeps every stored byte outside the grown range',
      (value, first, second) => {
        const view = frameFor(value, config, 0, 0, true).view
        fc.pre(view.text.length > 1)
        const start = first % view.text.length
        const end = start + 1 + (second % (view.text.length - start))
        const result = edit(
          { view, config, selection: selection(start, end) },
          {
            type: 'input',
            textAfter: view.text.slice(0, start) + view.text.slice(end),
            selectionAfter: selection(start),
            inputType: 'deleteContentForward',
            composing: false,
          }
        )
        expect(result.type).toBe('changed')
        if (result.type !== 'changed') {
          return
        }
        const { replaced } = result.splice
        if (result.view.text === '') {
          expect(result.doc.value).toBe('')
          return
        }
        expect(result.doc.value).toBe(value.slice(0, replaced.start) + value.slice(replaced.end))
      }
    )

    // The pieces a single-line input shows nothing of: breaks, and a mention whose display is one.
    const HIDDEN = new Set(['\n', '\r\n', '\r', '@[\n](3)'])
    const hiddenAhead = (pieces: string[]) => pieces.findIndex((piece) => !HIDDEN.has(piece))

    test.prop([
      fc.array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 8 }),
      fc.constantFrom('x', 'yz'),
      fc.constantFrom('input', 'paste', 'insert-text'),
    ])(
      'writing text over everything the input shows keeps what it hides on either side',
      (pieces, inserted, how) => {
        const value = pieces.join('')
        const view = frameFor(value, config, 0, 0, true).view
        fc.pre(view.text.length > 0)
        const before = { view, config, selection: selection(0, view.text.length) }
        const result =
          how === 'input'
            ? edit(before, {
                type: 'input',
                textAfter: inserted,
                selectionAfter: selection(inserted.length),
                inputType: 'insertText',
                data: inserted,
                composing: false,
              })
            : edit(before, { type: how, text: inserted })
        expect(result.type).toBe('changed')
        if (result.type !== 'changed') {
          return
        }
        // The input shows something, so some piece is visible and both counts stop short of it.
        const leading = pieces.slice(0, hiddenAhead(pieces)).join('')
        const trailing = pieces.slice(pieces.length - hiddenAhead(pieces.toReversed())).join('')
        expect(result.view.text).toBe(inserted)
        expect(result.doc.value).toBe(leading + inserted + trailing)
      }
    )
  })
})

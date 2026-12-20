import * as fc from 'fast-check'
import { parse, project } from '../../../src/engine/document'
import type { Occurrence } from '../../../src/engine/document'
import { selection } from '../../../src/engine/edits'
import type { Frame } from '../../../src/engine/edits'
import type { MentionChildConfig, MentionOccurrence } from '../../../src/types'
import { kindOf } from '../../../src/utils/iterateMentionsMarkup'
import { WORD_CHARACTER_CLASS } from '../../../src/utils/markupToRegex'
import { KNOWN_BUGS, avoids } from '../knownBugs'
import type { ExpectedMention, Segment, ValueModel } from './value'
import { buildValueModel, safeText } from './value'

// ---------------------------------------------------------------------------
// v7 engine bridges. 6.0's applyChangeToValue, MentionsInputEditing and
// mapPlainTextIndex are gone: every edit goes through `edit(frame, intent)`
// (src/engine/edits.ts) on a frame built from the parsed document projected into
// the control. A textarea folds CRLF and CR to LF, so control offsets differ from
// plain ones once a value holds a CR: the edit properties work in control offsets and
// map them with the projection model below.

/** The frame a textarea holding `value` would give the engine, with `start`..`end` selected. */
export const frameFor = (
  value: string,
  config: ReadonlyArray<MentionChildConfig>,
  start: number,
  end = start,
  singleLine = false
): Frame => ({
  view: project(parse(value, config), singleLine),
  config,
  selection: selection(start, end),
})

/** The child index of an occurrence: v7 reports a mention's kind, not its child. */
export const childIndexOf = (
  config: ReadonlyArray<MentionChildConfig>,
  occurrence: Pick<MentionOccurrence, 'kind'>
): number => config.findIndex((child) => kindOf(child) === occurrence.kind)

/** A v7 occurrence in the shape the value model predicts. */
export const toExpectedMention = (
  config: ReadonlyArray<MentionChildConfig>,
  occurrence: Occurrence | MentionOccurrence
): ExpectedMention => ({
  id: occurrence.id,
  display: occurrence.display,
  childIndex: childIndexOf(config, occurrence),
  index: occurrence.stored.start,
  plainTextIndex: occurrence.plain.start,
})

/**
 * v7 edits a mention whose stored slice equals its display character by character
 * (docs/architecture/v7/README.md section 1, "Equal strings give character
 * editing, even for a markup serializer"). The reference model below removes
 * mentions whole, so the edit properties leave such values out. A template like
 * `<__id__>` with the `wrapped-id` transform makes one.
 */
export const hasTextEditingMention = (model: ValueModel): boolean =>
  model.segments.some((segment) => segment.kind === 'mention' && segment.markup === segment.shown)

// ---------------------------------------------------------------------------
// The textarea projection, modelled from the contract rather than from the engine
// (docs/architecture/v7/README.md section 2): the control shows the plain text with
// each CRLF and each lone CR folded to one LF. A folded break is one control unit, so
// there is no control offset inside a CRLF, and the offset right after a break maps to
// the plain offset after the whole break ("In a textarea, normally choose the boundary
// after the whole CRLF").

/** What a textarea shows for `plain`. */
export const controlTextOf = (plain: string): string => plain.replaceAll(/\r\n?/g, '\n')

/** The plain offset of a control offset: every folded break counts as one control unit. */
export const controlToPlain = (plain: string, at: number): number => {
  let index = 0
  for (let control = 0; control < at && index < plain.length; control += 1) {
    index += plain[index] === '\r' && plain[index + 1] === '\n' ? 2 : 1
  }
  return index
}

/** The control offset of a plain offset that does not fall inside a CRLF. */
export const plainToControl = (plain: string, at: number): number => {
  let control = 0
  for (let index = 0; index < at; control += 1) {
    index += plain[index] === '\r' && plain[index + 1] === '\n' && index + 1 < at ? 2 : 1
  }
  return control
}

interface MentionSpan {
  readonly start: number
  readonly end: number
}

const mentionSpans = (segments: ReadonlyArray<Segment>): MentionSpan[] => {
  const spans: MentionSpan[] = []
  let offset = 0
  for (const segment of segments) {
    const length = segment.kind === 'text' ? segment.text.length : segment.shown.length
    if (segment.kind === 'mention') {
      spans.push({ start: offset, end: offset + length })
    }
    offset += length
  }
  return spans
}

const plainOfSegment = (segment: Segment): string =>
  segment.kind === 'text' ? segment.text : segment.shown

/** Whether plain offset `at` falls inside a mention's display. */
const inMentionAt = (model: ValueModel, at: number): boolean =>
  mentionSpans(model.segments).some((span) => span.start <= at && at < span.end)

/** Whether some CRLF in the plain text has an edge in `edges` between its CR and its LF. */
const breaksAcross = (model: ValueModel, edges: ReadonlyArray<number>): boolean => {
  const between = new Set(edges)
  return [...model.plain.matchAll(/\r\n/g)].some((match) => between.has(match.index + 1))
}

/**
 * Whether a CRLF ends right where a mention starts: free text's CR meets an atom whose
 * display starts with LF, or a hidden atom sits between the two units. The document's
 * own rules choose between that break's edges ("When free text ends with CR and a
 * following atomic display starts with LF, the atom's left edge takes precedence", and
 * the hidden-atom rule, docs/architecture/v7/README.md section 2). The reference model
 * does not describe those choices, so the edit properties leave such values out.
 */
const breaksIntoMention = (model: ValueModel): boolean =>
  breaksAcross(
    model,
    mentionSpans(model.segments).map(({ start }) => start)
  )

/**
 * Whether a mention whose display ends with CR is followed by an LF: the textarea shows
 * the pair as one break ("A folded CRLF has one visible unit, assigned to the CR, even
 * across spans", section 2). An edit that makes one hides the line break it added
 * (PBT-027).
 */
export const foldsIntoMention = (model: ValueModel): boolean =>
  breaksAcross(
    model,
    mentionSpans(model.segments).map(({ end }) => end)
  )

/** Whether a CRLF straddles a mention edge, which the reference model does not describe. */
export const hasStraddlingBreak = (model: ValueModel): boolean =>
  breaksIntoMention(model) || foldsIntoMention(model)

/**
 * Whether v7 reads the value the way the model built it. The value generators belong
 * to the parser properties (plainText.property.spec.ts), which check this for every
 * model; the edit properties only skip a model the parser reads differently, so they
 * test editing alone.
 */
export const parsesAsModeled = (model: ValueModel): boolean => {
  const { config } = model.configCase
  const doc = parse(model.value, config)
  return (
    doc.plainText === model.plain &&
    doc.occurrences.length === model.mentions.length &&
    doc.occurrences.every((occurrence, index) => {
      const expected = model.mentions[index]
      const actual = toExpectedMention(config, occurrence)
      return (
        actual.id === expected.id &&
        actual.display === expected.display &&
        actual.childIndex === expected.childIndex &&
        actual.index === expected.index &&
        actual.plainTextIndex === expected.plainTextIndex
      )
    })
  )
}

const STARTS_WITH_WORD_CHARACTER = new RegExp(`^${WORD_CHARACTER_CLASS}`, 'u')

/**
 * Whether a value puts a word character right after a mention whose template ends in a
 * placeholder. Such a placeholder reads a whole word (createMarkupSerializer's
 * `idPattern` default), so v7 reads the mention with the glued word in its id: deleting
 * the space in `:alice bob` stores the mention `:alicebob`. The value generators never
 * build such a value; an edit can, and the reference model, which keeps the mention,
 * does not describe it.
 */
export const gluesTrailingMention = (model: ValueModel): boolean =>
  model.segments.some((segment, index) => {
    if (
      segment.kind !== 'mention' ||
      !/__(id|display)__$/.test(model.configCase.templates[segment.childIndex].markup)
    ) {
      return false
    }
    const next = model.segments.at(index + 1)
    const stored = next === undefined ? '' : next.kind === 'text' ? next.text : next.markup
    return STARTS_WITH_WORD_CHARACTER.test(stored)
  })

export interface ControlEditOutcome {
  /** The value the contract promises. */
  readonly model: ValueModel
  /** Where the caret goes, in control offsets: right after what was inserted. */
  readonly caret: number
  /** The edit's range in plain offsets, grown to whole mentions. */
  readonly plain: { readonly start: number; readonly end: number }
  /** The same range in the stored value. */
  readonly stored: { readonly start: number; readonly end: number }
  /** Whether the edit needs a guard LF to keep a free CR's own break. */
  readonly guard: boolean
}

/** The stored offset of a plain offset that falls on a mention edge or in text. */
export const storedOffsetOf = (model: ValueModel, at: number): number => {
  let plain = 0
  let stored = 0
  for (const segment of model.segments) {
    const shown = plainOfSegment(segment)
    if (plain + shown.length > at) {
      return stored + (segment.kind === 'text' ? at - plain : 0)
    }
    plain += shown.length
    stored += segment.kind === 'text' ? segment.text.length : segment.markup.length
  }
  return stored
}

/**
 * The reference edit in control offsets: map `[start, end)` to plain offsets, grow it to
 * whole mentions, and splice `inserted` in. If free text before the edit ends with a CR
 * and what follows the splice starts with an LF, the two would fold into one break the
 * person did not type: the engine then inserts a guard LF right after the CR
 * ("insert a guard LF before the second break", docs/architecture/v7/README.md
 * section 3, "Applying a replacement"), so the CR keeps its own break.
 */
export const applyControlEditToModel = (
  model: ValueModel,
  start: number,
  end: number,
  inserted: string | ReadonlyArray<Segment>
): ControlEditOutcome => {
  const snapped = snapOutOfMentions(
    model.segments,
    controlToPlain(model.plain, start),
    controlToPlain(model.plain, end)
  )
  const insertedSegments: ReadonlyArray<Segment> =
    typeof inserted === 'string' ? [{ kind: 'text', text: inserted }] : inserted
  const insertedPlain = insertedSegments.map(plainOfSegment).join('')
  const following = `${insertedPlain}${model.plain.slice(snapped.end)}`
  const guard =
    model.plain[snapped.start - 1] === '\r' &&
    !inMentionAt(model, snapped.start - 1) &&
    following.startsWith('\n')
  const next = applyEditToModel(
    model,
    snapped.start,
    snapped.end,
    guard ? [{ kind: 'text', text: '\n' }, ...insertedSegments] : insertedSegments
  )
  const caretPlain = snapped.start + Number(guard) + insertedPlain.length
  return {
    model: next,
    caret: plainToControl(next.plain, caretPlain),
    plain: snapped,
    stored: {
      start: storedOffsetOf(model, snapped.start),
      end: storedOffsetOf(model, snapped.end),
    },
    guard,
  }
}

/**
 * Whether the reference model describes replacing control `[start, end)` with `inserted`
 * exactly: the result glues no word onto a trailing placeholder, and no CRLF straddles
 * the start of a mention. One that comes to follow a mention's CR is PBT-027: with
 * known bugs included the edit stays, and the reference model, which adds no guard LF
 * for a mention's CR, predicts the stored bytes but not the break the person typed.
 */
export const editIsModeled = (
  model: ValueModel,
  start: number,
  end: number,
  inserted: string | ReadonlyArray<Segment>
): boolean => {
  const { model: next } = applyControlEditToModel(model, start, end, inserted)
  return (
    !gluesTrailingMention(next) &&
    !breaksIntoMention(next) &&
    !(avoids(KNOWN_BUGS.lineBreakFoldsIntoMention) && foldsIntoMention(next))
  )
}

/** Values the editing reference model describes exactly under v7. */
export const modelsEditsExactly = (model: ValueModel): boolean =>
  !hasTextEditingMention(model) && !hasStraddlingBreak(model) && parsesAsModeled(model)

/**
 * An edit the way a textarea reports it: the control text after the change, the
 * selection before it, and the caret after it, all in control offsets (a folded break
 * is one unit). `affected` is the range of the old control text the user replaced, and
 * `inserted` what took its place. `newPlain` keeps 6.0's name: for a value without CR
 * the control text is the plain text.
 */
export interface PlainTextEdit {
  readonly kind: 'replace' | 'backspace' | 'delete' | 'combine'
  readonly newPlain: string
  readonly selectionStartBefore: number
  readonly selectionEndBefore: number
  readonly selectionEndAfter: number
  readonly affectedStart: number
  readonly affectedEnd: number
  readonly inserted: string
}

const replaceEdit = (
  plain: string,
  start: number,
  end: number,
  inserted: string
): PlainTextEdit => ({
  kind: 'replace',
  newPlain: plain.slice(0, start) + inserted + plain.slice(end),
  selectionStartBefore: start,
  selectionEndBefore: end,
  selectionEndAfter: start + inserted.length,
  affectedStart: start,
  affectedEnd: end,
  inserted,
})

const backspaceEdit = (plain: string, caret: number, count: number): PlainTextEdit => ({
  kind: 'backspace',
  newPlain: plain.slice(0, caret - count) + plain.slice(caret),
  selectionStartBefore: caret,
  selectionEndBefore: caret,
  selectionEndAfter: caret - count,
  affectedStart: caret - count,
  affectedEnd: caret,
  inserted: '',
})

const deleteEdit = (plain: string, caret: number, count: number): PlainTextEdit => ({
  kind: 'delete',
  newPlain: plain.slice(0, caret) + plain.slice(caret + count),
  selectionStartBefore: caret,
  selectionEndBefore: caret,
  selectionEndAfter: caret,
  affectedStart: caret,
  affectedEnd: caret + count,
  inserted: '',
})

/** An IME or dead-key composition that swaps the character before the caret. */
const combineEdit = (plain: string, caret: number, replacement: string): PlainTextEdit => ({
  kind: 'combine',
  newPlain: plain.slice(0, caret - 1) + replacement + plain.slice(caret),
  selectionStartBefore: caret,
  selectionEndBefore: caret,
  selectionEndAfter: caret,
  affectedStart: caret - 1,
  affectedEnd: caret,
  inserted: replacement,
})

const COMBINING_CANDIDATES = ['é', 'ü', 'ñ', 'å', 'x', 'Q', '7']

export type EditKind = PlainTextEdit['kind']

const ALL_KINDS: ReadonlyArray<EditKind> = ['replace', 'backspace', 'delete', 'combine']

/**
 * A realistic edit of the text the control shows, inserting only text that cannot
 * form markup. Offsets are control offsets: a textarea folds CRLF and CR to LF, and
 * never reports a CR in what was typed. Only `replace` is possible on an empty text,
 * so pick models with text when asking for the other kinds.
 */
export const plainTextEdit = (
  model: ValueModel,
  kinds: ReadonlyArray<EditKind> = ALL_KINDS
): fc.Arbitrary<PlainTextEdit> => {
  const plain = controlTextOf(model.plain)
  const length = plain.length
  const insertion = safeText(model.configCase, { maxLength: 4 }).map(controlTextOf)
  const position = fc.nat({ max: length })

  // A native edit that leaves the control text as it was is a no-op, even where it
  // replaced a folded CRLF or CR with an LF (docs/architecture/v7/README.md section 3,
  // "Allow a no-op"); applyChangeToValue.property.spec.ts checks that case.
  const replace = fc
    .tuple(position, position, insertion)
    .map(([first, second, inserted]) =>
      replaceEdit(plain, Math.min(first, second), Math.max(first, second), inserted)
    )
    .filter((replacement) => replacement.newPlain !== plain)

  const byKind: Partial<Record<EditKind, fc.Arbitrary<PlainTextEdit>>> = { replace }

  if (length > 0) {
    byKind.backspace = fc
      .tuple(fc.integer({ min: 1, max: length }), fc.integer({ min: 1, max: 2 }))
      .map(([caret, count]) => backspaceEdit(plain, caret, Math.min(count, caret)))
    byKind.delete = fc
      .tuple(fc.nat({ max: length - 1 }), fc.integer({ min: 1, max: 2 }))
      .map(([caret, count]) => deleteEdit(plain, caret, Math.min(count, length - caret)))
    byKind.combine = fc
      .tuple(
        fc.integer({ min: 1, max: length }),
        fc.constantFrom(
          ...COMBINING_CANDIDATES.filter((char) => !model.configCase.literalChars.has(char))
        )
      )
      .map(([caret, replacement]) =>
        combineEdit(plain, caret, plain[caret - 1] === replacement ? 'Ω' : replacement)
      )
  }

  const edits = kinds.flatMap((kind) => byKind[kind] ?? [])
  if (edits.length === 0) {
    throw new Error(`No ${kinds.join('/')} edit is possible on ${JSON.stringify(plain)}`)
  }
  return fc.oneof(...edits)
}

/** Moves an index that falls strictly inside a mention to that mention's start or end. */
export const snapOutOfMentions = (
  segments: ReadonlyArray<Segment>,
  start: number,
  end: number
): { start: number; end: number } => {
  let snappedStart = start
  let snappedEnd = end
  for (const span of mentionSpans(segments)) {
    if (span.start < start && start < span.end) {
      snappedStart = span.start
    }
    if (span.start < end && end < span.end) {
      snappedEnd = span.end
    }
  }
  return { start: snappedStart, end: snappedEnd }
}

/** Whether an edit of `[start, end)` (grown to whole mentions) removes a mention. */
export const touchesMention = (model: ValueModel, start: number, end: number): boolean => {
  const snapped = snapOutOfMentions(model.segments, start, end)
  return model.mentions.some(
    ({ plainTextIndex, display }) =>
      plainTextIndex < snapped.end && plainTextIndex + display.length > snapped.start
  )
}

/**
 * Whether deleting `[start, end)` loses the caret (PBT-021): the deletion
 * removes a mention, and starts at the mention's start or before it.
 */
export const deletionLosesCaret = (model: ValueModel, start: number, end: number): boolean =>
  touchesMention(model, start, end) && !isInsideMention(model, start)

/** Whether `index` falls strictly inside a mention. */
export const isInsideMention = (model: ValueModel, index: number): boolean =>
  model.mentions.some(
    ({ plainTextIndex, display }) =>
      plainTextIndex < index && index < plainTextIndex + display.length
  )

/**
 * The value the contract promises after an edit: text outside the edit is kept,
 * any mention the edit touches is removed whole, and the inserted text lands in
 * the gap. Mentions the edit does not touch are kept unchanged.
 */
export const applyEditToModel = (
  model: ValueModel,
  affectedStart: number,
  affectedEnd: number,
  inserted: string | ReadonlyArray<Segment>
): ValueModel => {
  const { start, end } = snapOutOfMentions(model.segments, affectedStart, affectedEnd)
  const insertedSegments: ReadonlyArray<Segment> =
    typeof inserted === 'string' ? [{ kind: 'text', text: inserted }] : inserted
  const kept: Segment[] = []
  let offset = 0
  let insertedPlaced = false

  const placeInserted = (): void => {
    if (!insertedPlaced) {
      kept.push(...insertedSegments)
      insertedPlaced = true
    }
  }

  for (const segment of model.segments) {
    const length = segment.kind === 'text' ? segment.text.length : segment.shown.length
    const segmentStart = offset
    const segmentEnd = offset + length
    offset = segmentEnd

    if (segment.kind === 'mention') {
      if (segmentEnd <= start) {
        kept.push(segment)
      } else if (segmentStart >= end) {
        placeInserted()
        kept.push(segment)
      }
      // A mention overlapping [start, end) is removed whole.
      continue
    }

    const before = segment.text.slice(0, Math.max(0, Math.min(length, start - segmentStart)))
    const after = segment.text.slice(Math.max(0, Math.min(length, end - segmentStart)))
    if (segmentEnd <= start) {
      kept.push(segment)
      continue
    }
    if (segmentStart >= end) {
      placeInserted()
      kept.push(segment)
      continue
    }
    kept.push({ kind: 'text', text: before })
    placeInserted()
    kept.push({ kind: 'text', text: after })
  }
  placeInserted()

  return buildValueModel(model.configCase, kept)
}

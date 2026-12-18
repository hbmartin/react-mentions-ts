import * as fc from 'fast-check'
import type { Segment, ValueModel } from './value'
import { buildValueModel, safeText } from './value'

/**
 * An edit the way a textarea reports it: the plain text after the change, the
 * selection before it, and the caret after it. `affected` is the range of the
 * old plain text the user replaced, and `inserted` what took its place.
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
 * A realistic edit of the model's plain text, inserting only text that cannot
 * form markup. Only `replace` is possible on an empty text, so pick models with
 * text when asking for the other kinds.
 */
export const plainTextEdit = (
  model: ValueModel,
  kinds: ReadonlyArray<EditKind> = ALL_KINDS
): fc.Arbitrary<PlainTextEdit> => {
  const { plain } = model
  const length = plain.length
  const insertion = safeText(model.configCase, { maxLength: 4 })
  const position = fc.nat({ max: length })

  const replace = fc
    .tuple(position, position, insertion)
    .filter(([first, second, inserted]) => first !== second || inserted !== '')
    .map(([first, second, inserted]) =>
      replaceEdit(plain, Math.min(first, second), Math.max(first, second), inserted)
    )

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

import { currentRow, getSuggestionData, type Context, type Suggestions } from './suggestions'
import type {
  QueryInfo,
  SuggestionDataItem,
  MentionChildConfig,
  MentionIdentifier,
  MentionInsertion,
} from '../types'
import {
  parse,
  project,
  resolveRange,
  toPlain,
  toStored,
  validRange,
  toControl,
  type Control,
  type RangeAt,
  type Document,
  type Projection,
  type Stored,
  type Occurrence,
} from './document'

type Selection = RangeAt<Control>
type Config<Extra extends Record<string, unknown>> = readonly MentionChildConfig<Extra>[]
export interface Frame<Extra extends Record<string, unknown> = Record<string, unknown>> {
  readonly view: Projection
  readonly config: Config<Extra>
  readonly selection: Selection
}
export type Intent =
  | {
      type: 'input'
      textAfter: string
      selectionAfter: Selection
      data?: string | null
      inputType?: string
      composing: boolean
    }
  | { type: 'cut' }
  | { type: 'paste' | 'insert-text'; text: string }
interface Choice {
  id: MentionIdentifier
  display: string
}
interface PickOrigin {
  type: 'pick'
  choice: Choice
  childIndex: number
  insertion: MentionInsertion
}
export type Cause = { type: Intent['type'] } | { type: 'pick'; choice: Choice; mention: Occurrence }
export interface Splice {
  replaced: RangeAt<Stored>
  inserted: RangeAt<Stored>
}
export type EditResult<Extra extends Record<string, unknown>> =
  | {
      type: 'changed'
      doc: Document<Extra>
      view: Projection
      selection: Selection
      cause: Cause
      splice: Splice
      removedAtomic: Occurrence[]
      restoreSelection: boolean
      queries: 'refresh' | 'close' | 'suspend'
    }
  | { type: 'unchanged'; queries?: 'close' }
  | {
      type: 'rejected'
      reason: 'invalid-range' | 'unreadable-pick' | 'serializer' | 'stale'
      error?: unknown
    }
export const selection = (start: number, end = start): Selection => ({
  start: start as Control,
  end: end as Control,
})

export function inferReplacement(
  before: Omit<Frame, 'config'>,
  input: Extract<Intent, { type: 'input' }>
) {
  const old = before.view.text
  const next = input.textAfter
  if (old === next) {
    return null
  }
  const { start, end } = before.selection
  const caret = input.selectionAfter.end
  // A stale selection can explain the new string by replacing a whole
  // mention. Prefer a reconstruction that also explains the native data.
  const data = input.data
  if (
    data !== null &&
    data !== undefined &&
    data.length > 0 &&
    next.slice(caret - data.length, caret) === data
  ) {
    const from = caret - data.length
    const until = caret + old.length - next.length
    if (
      from >= 0 &&
      until >= from &&
      old.slice(0, from) === next.slice(0, from) &&
      old.slice(until) === next.slice(caret)
    ) {
      return { target: selection(from, until), text: data }
    }
  }
  const width = next.length - old.length + end - start
  if (
    width >= 0 &&
    start + width === caret &&
    next.startsWith(old.slice(0, start)) &&
    next.slice(caret) === old.slice(end)
  ) {
    return { target: before.selection, text: next.slice(start, caret) }
  }
  // Limit the common prefix at the native caret. If a stale before selection
  // would expand through unrelated atoms, keep the smallest actual change.
  let prefix = 0
  const limit = Math.min(old.length, next.length, caret)
  while (prefix < limit && old[prefix] === next[prefix]) {
    prefix += 1
  }
  let suffix = 0
  while (
    suffix < old.length - prefix &&
    suffix < next.length - prefix &&
    old[old.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix += 1
  }
  return {
    target: selection(prefix, old.length - suffix),
    text: next.slice(prefix, next.length - suffix),
  }
}

export function removedAtomic(
  before: Document,
  after: Document,
  splice: Splice,
  retained = 0
): Occurrence[] {
  const { replaced, inserted } = splice
  const byStart = new Map<number, Occurrence>(
    after.occurrences.map((item) => [item.stored.start, item])
  )
  return before.occurrences.filter((item) => {
    if (item.editing === 'text') {
      return false
    }
    const { start, end } = item.stored
    let shift = start >= replaced.end ? inserted.end - replaced.end : 0
    if (start < replaced.end && end > replaced.start) {
      // The protected interval immediately precedes the LF and moves
      // intact to the end of the insertion. Revalidate each occurrence.
      if (start < replaced.end - 1 - retained || end > replaced.end - 1) {
        return true
      }
      shift = inserted.end - (replaced.end - 1)
    }
    const next = byStart.get(start + shift)
    return (
      next?.editing !== 'atomic' ||
      next.kind !== item.kind ||
      next.id !== item.id ||
      next.stored.end !== end + shift
    )
  })
}

function normalize<Extra extends Record<string, unknown>>(
  text: string,
  config: Config<Extra>
): string {
  if (!text.includes('\r')) {
    return text
  }
  return parse(text, config)
    .spans.map((span) => {
      const raw = text.slice(span.stored.start, span.stored.end)
      return span.type === 'text' ? raw.replaceAll(/\r\n?/g, '\n') : raw
    })
    .join('')
}

function apply<Extra extends Record<string, unknown>>(
  before: Frame<Extra>,
  target: RangeAt<Stored>,
  text: string,
  origin: Intent | PickOrigin
): EditResult<Extra> {
  const { doc, singleLine } = before.view
  const { start, end } = target
  if (
    start < 0 ||
    start > end ||
    end > doc.value.length ||
    !Number.isInteger(start) ||
    !Number.isInteger(end)
  ) {
    return { type: 'rejected', reason: 'invalid-range' }
  }
  // A single displayed newline can contain hidden stored occurrences.
  // Consume both free units, carrying the protected middle across the edit.
  let tail = ''
  let until = end
  if (!singleLine && start < end && before.view.breaks.length > 0) {
    const at = toPlain(doc, end, 'end')
    if (doc.plainText[at - 1] === '\r' && doc.plainText[at] === '\n') {
      const lineFeed = toStored(doc, at, 'end')
      if (
        lineFeed > end &&
        doc.spans.some((span) => span.type === 'text' && span.stored.start === lineFeed)
      ) {
        tail = doc.value.slice(end, lineFeed)
        until = (lineFeed + 1) as Stored
      }
    }
  }

  const prefix = doc.value.slice(0, start)
  const suffix = tail + doc.value.slice(until)
  const value = prefix + text + suffix
  const unchanged = value === doc.value
  if (unchanged && origin.type !== 'pick') {
    return { type: 'unchanged' }
  }
  let next = unchanged ? doc : parse(value, before.config)
  // Check the candidate display. An LF may come from an atomic label
  // whose stored representation starts with a completely different byte.
  const guard =
    !unchanged &&
    !singleLine &&
    prefix.endsWith('\r') &&
    next.plainText[toPlain(next, start, 'start')] === '\n' &&
    next.spans.some(
      (span) => span.type === 'text' && span.stored.start < start && span.stored.end >= start
    )
  if (guard) {
    next = parse(`${prefix}\n${text}${suffix}`, before.config)
  }
  const inserted = { start, end: (start + Number(guard) + text.length + tail.length) as Stored }
  const splice = { replaced: { start, end: until }, inserted }
  let cause: Cause
  if (origin.type === 'pick') {
    const { mention, expectedId, markup } = origin.insertion
    const base = start + Number(guard)
    const found = next.occurrences.find(
      (item) =>
        item.childIndex === origin.childIndex &&
        item.stored.start === base + mention.start &&
        item.stored.end === base + mention.end &&
        item.id === expectedId
    )
    if (!found || mention.start < 0 || mention.end > markup.length) {
      return { type: 'rejected', reason: 'unreadable-pick' }
    }
    if (unchanged) {
      return { type: 'unchanged', queries: 'close' }
    }
    cause = { type: 'pick', choice: origin.choice, mention: found }
  } else {
    cause = { type: origin.type }
  }
  const view = project(next, singleLine)
  const caret = toControl(view, toPlain(next, inserted.end, 'end'))
  const native =
    origin.type === 'input' && origin.textAfter === view.text ? origin.selectionAfter : null
  return {
    type: 'changed',
    doc: next,
    view,
    splice,
    cause,
    removedAtomic: removedAtomic(doc, next, splice, tail.length),
    selection: native ?? selection(caret),
    restoreSelection: native === null,
    queries:
      origin.type === 'pick'
        ? 'close'
        : origin.type === 'input' && origin.composing
          ? 'suspend'
          : 'refresh',
  }
}

export function copy(before: Omit<Frame, 'config'>) {
  const { view, selection: range } = before
  if (range.start === range.end) {
    return null
  }
  const extent = resolveRange(view, range, 'selection')
  return extent
    ? {
        stored: extent.stored,
        text: view.text.slice(range.start, range.end),
        markup: view.doc.value.slice(extent.stored.start, extent.stored.end),
      }
    : null
}
export function edit<Extra extends Record<string, unknown>>(
  before: Frame<Extra>,
  intent: Intent
): EditResult<Extra> {
  try {
    if (intent.type === 'input' && !validRange(intent.selectionAfter, intent.textAfter)) {
      return { type: 'rejected', reason: 'invalid-range' }
    }
    if (intent.type === 'cut' && before.selection.start === before.selection.end) {
      return { type: 'unchanged' }
    }
    const change =
      intent.type === 'input'
        ? inferReplacement(before, intent)
        : {
            target: before.selection,
            text: intent.type === 'cut' ? '' : normalize(intent.text, before.config),
          }
    if (!change) {
      return { type: 'unchanged' }
    }
    const extent = resolveRange(before.view, change.target, 'edit')
    return extent
      ? apply(before, extent.stored, change.text, intent)
      : { type: 'rejected', reason: 'invalid-range' }
  } catch (error) {
    return { type: 'rejected', reason: 'serializer', error }
  }
}

// A pick must prove membership in a live query before we can call a writer.
// Only this operation can supply a pick range to apply().
export function accept<Extra extends Record<string, unknown>>(
  current: Context<Extra>,
  state: Suggestions<Extra>,
  row: { queryInfo: QueryInfo; result: SuggestionDataItem<Extra> }
): EditResult<Extra> {
  const query = currentRow(current, state, row.queryInfo, row.result)
  if (!query) {
    return { type: 'rejected', reason: 'stale' }
  }
  const { view, caret, config } = current
  const { childIndex, replace: target } = query
  const before = { view, config, selection: selection(caret) }
  const child = config[childIndex]
  const choice = getSuggestionData(row.result)
  try {
    const insertion = child.serializer.insert(choice)
    const text = child.appendSpaceOnAdd === true ? `${insertion.markup} ` : insertion.markup
    return apply(before, target, text, { type: 'pick', choice, childIndex, insertion })
  } catch (error) {
    return { type: 'rejected', reason: 'serializer', error }
  }
}

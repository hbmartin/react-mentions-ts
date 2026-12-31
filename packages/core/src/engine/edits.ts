import { choiceOf, currentRow, type Context, type Suggestions } from './suggestions'
import type {
  QueryInfo,
  SuggestionDataItem,
  MentionChildConfig,
  MentionChoice,
  MentionInsertion,
  MentionSerializer,
  RejectedPick,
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
import { toControlText } from '../utils/controlText'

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
interface PickOrigin<Extra extends Record<string, unknown>> {
  type: 'pick'
  choice: MentionChoice<Extra>
  kind: string
  insertion: MentionInsertion
}
export type Cause<Extra extends Record<string, unknown>> =
  | { type: Intent['type'] }
  | { type: 'pick'; choice: MentionChoice<Extra>; mention: Occurrence }
export interface Splice {
  replaced: RangeAt<Stored>
  inserted: RangeAt<Stored>
}
export type EditResult<Extra extends Record<string, unknown>> =
  | {
      type: 'changed'
      doc: Document
      view: Projection
      selection: Selection
      cause: Cause<Extra>
      splice: Splice
      removedAtomic: Occurrence[]
      restoreSelection: boolean
      queries: 'refresh' | 'close' | 'suspend'
    }
  // A paste or insertText of the selected text changes nothing but still moves the caret.
  | {
      type: 'unchanged'
      queries?: 'close'
      selection?: Selection
      cause?: { type: 'paste' | 'insert-text' }
    }
  | {
      type: 'rejected'
      reason: 'invalid-range' | 'unreadable-pick' | 'serializer' | 'stale'
      error?: unknown
      /** The pick that inserted nothing and why, for `onRejectedPick`. */
      pick?: Omit<RejectedPick<Extra>, 'error'>
    }
export const selection = (start: number, end = start): Selection => ({
  start: start as Control,
  end: end as Control,
})

function inferReplacement(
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
  // A stale selection can cover a preceding label. Conversely an IME
  // can report the entire recomposed word for a one-character insertion.
  const data = input.data ?? ''
  const from = caret - data.length
  const until = caret + old.length - next.length
  // Both candidates end at the same old offset when the suffix survives.
  const sameSuffix = until >= 0 && old.slice(until) === next.slice(caret)
  const matchesData =
    sameSuffix &&
    data.length > 0 &&
    from >= 0 &&
    until >= from &&
    next.slice(from, caret) === data &&
    next.startsWith(old.slice(0, from))
  // Prefer the narrower reconstruction unless the tracked composition
  // explicitly selected a wider range.
  if (
    (!matchesData ||
      start >= from ||
      input.composing ||
      input.inputType === 'insertCompositionText') &&
    sameSuffix &&
    end === until &&
    start <= caret &&
    next.startsWith(old.slice(0, start))
  ) {
    return { target: before.selection, text: next.slice(start, caret) }
  }
  if (matchesData) {
    return { target: selection(from, until), text: data }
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

/**
 * The smallest change that turns the text shown into `next`, for text whose caret is not
 * known: the selection before it and the caret after it that `edit` reads that change from.
 * The same change can often stand in several places, as an `A` typed before `Ada` could
 * have gone in on either side of the first `A`. It stands where it touches no mention if it
 * can, and otherwise where it ends inside none. If every equivalent place ends inside an
 * atomic mention, it grows to that mention's bounds so `edit` keeps the user's text instead
 * of dropping the matched prefix or suffix letters. Null when the text is as it was.
 */
export function smallestChange(view: Projection, next: string) {
  const old = view.text
  // With the caret at the end, the change found starts as late in the text as it can.
  const change = inferReplacement(
    { view, selection: selection(0) },
    { type: 'input', textAfter: next, selectionAfter: selection(next.length), composing: false }
  )
  if (!change) {
    return null
  }
  const { start, end } = change.target
  const caret = start + change.text.length
  const touched = (from: number, to = from) =>
    resolveRange(view, selection(from, to), 'query') === null
  let best = 0
  let least = 3
  for (let shift = 0; ; shift += 1) {
    const from = start - shift
    const to = end - shift
    const cost = touched(from, to) ? (touched(from) || touched(to) ? 2 : 1) : 0
    if (cost < least) {
      least = cost
      best = shift
    }
    // One place to the left is the same change when the character that it passes is the
    // one that the change ends with.
    if (cost === 0 || from === 0 || old[to - 1] !== next[caret - shift - 1]) {
      const fromBest = start - best
      const toBest = end - best
      const expanded = least === 2 ? resolveRange(view, selection(fromBest, toBest), 'edit') : null
      const left = expanded ? toControl(view, expanded.plain.start) : fromBest
      const right = expanded ? toControl(view, expanded.plain.end) : toBest
      return {
        selection: selection(left, right),
        selectionAfter: selection(caret - best + right - toBest),
      }
    }
  }
}

function removedAtomic(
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
      // intact to the start of the insertion. Revalidate each occurrence.
      if (start < replaced.end - 1 - retained || end > replaced.end - 1) {
        return true
      }
      shift = inserted.start - (replaced.end - 1 - retained)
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

// Both sides of the splice still meet at the same displayed CRLF.
function keepsFoldedPair(
  doc: Document,
  next: Document,
  start: Stored,
  end: Stored,
  insertedEnd: Stored
) {
  const at = toPlain(doc, start, 'start')
  return (
    doc.plainText[at] === '\n' &&
    at === toPlain(doc, end, 'end') &&
    toPlain(next, start, 'start') === toPlain(next, insertedEnd, 'end')
  )
}

function apply<Extra extends Record<string, unknown>>(
  before: Frame<Extra>,
  target: RangeAt<Stored>,
  text: string,
  origin: Intent | PickOrigin<Extra>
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
  let retained = ''
  let until = end
  if (!singleLine && start < end && before.view.breaks.length > 0) {
    const at = toPlain(doc, end, 'end')
    if (doc.plainText[at - 1] === '\r' && doc.plainText[at] === '\n') {
      const lineFeed = toStored(doc, at, 'end')
      if (
        lineFeed > end &&
        doc.spans.some((span) => span.type === 'text' && span.stored.start === lineFeed)
      ) {
        retained = doc.value.slice(end, lineFeed)
        until = (lineFeed + 1) as Stored
      }
    }
  }

  const prefix = doc.value.slice(0, start)
  // Match collapsed caret affinity. Retained zero-width atoms precede
  // the replacement so the next keystroke continues the same text run.
  const suffix = doc.value.slice(until)
  const value = prefix + retained + text + suffix
  const unchanged = value === doc.value
  if (unchanged && origin.type !== 'pick') {
    // Pasting the selected text over itself still puts the caret after it, as a
    // native paste does.
    if (origin.type === 'paste' || origin.type === 'insert-text') {
      const textEnd = (start + retained.length + text.length) as Stored
      const caret = toControl(before.view, toPlain(doc, textEnd, 'end'))
      if (caret !== before.selection.start || caret !== before.selection.end) {
        return { type: 'unchanged', selection: selection(caret), cause: { type: origin.type } }
      }
    }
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
    !keepsFoldedPair(doc, next, start, until, (start + retained.length + text.length) as Stored) &&
    next.spans.some(
      (span) => span.type === 'text' && span.stored.start < start && span.stored.end >= start
    )
  if (guard) {
    next = parse(`${prefix}${retained}\n${text}${suffix}`, before.config)
  }
  const base = start + retained.length + Number(guard)
  const inserted = { start, end: (base + text.length) as Stored }
  const splice = { replaced: { start, end: until }, inserted }
  let cause: Cause<Extra>
  if (origin.type === 'pick') {
    const { mention, expectedId, markup } = origin.insertion
    const found = next.occurrences.find(
      (item) =>
        item.kind === origin.kind &&
        item.stored.start === base + mention.start &&
        item.stored.end === base + mention.end &&
        item.id === expectedId
    )
    if (!found || mention.start < 0 || mention.end > markup.length) {
      // accept() says why, and makes the error.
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
    removedAtomic: removedAtomic(doc, next, splice, retained.length),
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

export interface Fragment {
  /** What the selection covers, grown to whole mentions. Rich-text targets show it. */
  readonly shown: RangeAt<Stored>
  /** The selected text, as the control shows it. */
  readonly text: string
  /** What the selection covers or, with `cut`, all that the cut removes. */
  readonly markup: string
  /** Where `text` starts in what `markup` shows on its own, in the same kind of control. */
  readonly offset: number
}

/**
 * What a copy puts on the clipboard. With `cut`, the markup is what the cut removes, which in a
 * single-line input can be more than the selection.
 */
export function copy(before: Omit<Frame, 'config'>, cut = false): Fragment | null {
  const { view, selection: range } = before
  if (range.start === range.end) {
    return null
  }
  const shown = resolveRange(view, range, 'selection')?.stored
  const stored = cut ? resolveRange(view, range, 'delete')?.stored : shown
  if (!shown || !stored) {
    return null
  }
  // The control shows a line break that starts the markup as part of a CR before it, and the
  // markup on its own shows it. Count back from the end, which reads the same either way.
  const start = toPlain(view.doc, stored.start, 'start')
  const end = toPlain(view.doc, stored.end, 'end')
  const alone = toControlText(view.doc.plainText.slice(start, end), view.singleLine)
  return {
    shown,
    text: view.text.slice(range.start, range.end),
    markup: view.doc.value.slice(stored.start, stored.end),
    offset: alone.length - (toControl(view, end) - range.start),
  }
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
    const extent = resolveRange(before.view, change.target, change.text === '' ? 'delete' : 'edit')
    return extent
      ? apply(before, extent.stored, change.text, intent)
      : { type: 'rejected', reason: 'invalid-range' }
  } catch (error) {
    return { type: 'rejected', reason: 'serializer', error }
  }
}

const UNREADABLE = {
  id: ': its id is cut short',
  display: ': its display is cut short',
  markup: ' on its own',
  context: ' where it lands',
} satisfies Record<Exclude<RejectedPick['reason'], 'serializer'>, string>

// Read as the start of what was given, and no more: the format ended it early.
const cutShort = (read: string | null | undefined, given: string): boolean =>
  typeof read === 'string' && read.length > 0 && read !== given && given.startsWith(read)

// Why a pick doesn't read back where it lands, from reading what it inserted on its own.
const unreadable = (
  serializer: MentionSerializer,
  { markup, mention, expectedId }: MentionInsertion,
  display: string
): keyof typeof UNREADABLE => {
  const alone = serializer.findAll(markup).find((match) => match.index === mention.start)
  // Read whole on its own: what it reads as the display is then the serializer's choice, as
  // the stored `#news` is for a plain-text mention, and not a display cut short.
  if (
    mention.start >= 0 &&
    mention.end <= markup.length &&
    alone?.id === expectedId &&
    alone.index + alone.markup.length === mention.end
  ) {
    return 'context'
  }
  if (cutShort(alone?.display, display)) {
    return 'display'
  }
  return cutShort(alone?.id, expectedId) ? 'id' : 'markup'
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
  const { kind } = query
  let choice: MentionChoice<Extra> | undefined
  try {
    // The serializer gets the id and display alone; the app gets the item it supplied.
    choice = choiceOf(row.result)
    const insertion = child.serializer.insert({ id: choice.id, display: choice.display })
    const text = child.appendSpaceOnAdd === true ? `${insertion.markup} ` : insertion.markup
    const result = apply(before, target, text, { type: 'pick', choice, kind, insertion })
    if (result.type !== 'rejected' || result.reason !== 'unreadable-pick') {
      return result
    }
    const reason = unreadable(child.serializer, insertion, choice.display)
    return {
      ...result,
      // Only the kind and the reason: the markup, id and display can hold what the person
      // typed or chose, and reportError hands the error to every global error handler.
      error: new TypeError(
        `A ${JSON.stringify(kind)} pick doesn't read back as that mention${UNREADABLE[reason]}`
      ),
      pick: { kind, choice, reason },
    }
  } catch (error) {
    return {
      type: 'rejected',
      reason: 'serializer',
      error,
      ...(choice && { pick: { kind, choice, reason: 'serializer' } }),
    }
  }
}

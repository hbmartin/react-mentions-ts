import {
  project,
  type Document,
  type Occurrence,
  type Projection,
  type RangeAt,
  type Control,
} from './document'
import type { EditResult } from './edits'
import type { MentionOccurrence, MentionsInputChangeEvent } from '../types'

export type Proposal<Extra extends Record<string, unknown> = Record<string, unknown>> = Extract<
  EditResult<Extra>,
  { type: 'changed' }
>
export interface BoundFrame {
  readonly view: Projection
  readonly selection: RangeAt<Control> | null
}
export interface Pending {
  readonly base: Projection
  readonly change: Proposal
  readonly target: object
}

// Lower case first, then upper: Σ has two small forms, chosen by what follows it in the text.
const letters = (text: string) => text.toLowerCase().toUpperCase()
const sameLetters = (left: string, right: string) =>
  left === right || letters(left) === letters(right)

// Text without what a mask or a number format puts in it.
const bare = (text: string) => text.replaceAll(/[\p{P}\s]/gu, '')

// Whether two or more characters at the start are the same, or at the end, with a letter among
// them. Punctuation and spaces alone don't count: a mask that puts brackets around the text leaves
// those by chance, so any at that end are read up to the first letter.
const sharesEdge = (text: string, next: string): boolean =>
  [/^(?:[^\p{P}\s].|[\p{P}\s]+[^\p{P}\s])/su, /(?:.[^\p{P}\s]|[^\p{P}\s][\p{P}\s]+)$/su].some(
    (edge) => {
      const found = edge.exec(text)
      return found !== null && found[0] === edge.exec(next)?.[0]
    }
  )

/**
 * Where a caret in `text` belongs in the text an owner put in its place: before what followed
 * it, or else after what preceded it, if that is still there in any letter case. A caret at the
 * start stays there when what followed it is trimmed at either end or changed only further on.
 * One at the end of non-empty text goes after what the owner added only if that ends in a
 * horizontal space, as after a comma, to type on from.
 */
export function carryCaret(text: string, at: Control, next: string): Control | null {
  const from = next.length - (text.length - at)
  const atEnd = at === text.length
  if (!atEnd && from >= 0 && sameLetters(next.slice(from), text.slice(at))) {
    return from as Control
  }
  if (at === 0 && !atEnd) {
    // The new text is the old with more after it, what a cut at either end left of it, or was
    // changed only further on. Punctuation and spaces put in or taken out there, as when digits
    // are grouped anew, don't matter unless the text starts with one, as a mask's brackets do.
    const before = letters(text)
    const after = letters(next)
    const [first] = before
    return after.startsWith(before) ||
      before.includes(after) ||
      (after.startsWith(first) &&
        (sharesEdge(before, after) ||
          (bare(first) !== '' && sharesEdge(bare(before), bare(after)))))
      ? at
      : null
  }
  if (
    at > 0 &&
    sameLetters(next.slice(0, at), text.slice(0, at)) &&
    !(atEnd && /[\t\p{Zs}]$/u.test(next.slice(at)))
  ) {
    return Math.min(at, next.length) as Control
  }
  return atEnd ? (next.length as Control) : null
}

// The proposed selection in the value an owner made of the edit, unless it has moved since. A
// value that is the edit's own or the old one was not made of it: only the definitions differ.
function carrySelection(
  { base, change }: Pending,
  view: Projection,
  range: BoundFrame['selection']
): { restore: BoundFrame['selection']; dropped: boolean } {
  const { doc, selection, queries } = change
  const { value } = view.doc
  if (
    // The IME owns the selection while it composes.
    queries === 'suspend' ||
    value === doc.value ||
    value === base.doc.value ||
    selection.start !== range?.start ||
    selection.end !== range.end
  ) {
    return { restore: null, dropped: false }
  }
  const { text } = change.view
  const next = view.text
  // Where the owner kept the text and put more after it, a non-empty selection stays where it
  // was instead of letting either end jump into an appended copy of what followed it.
  if (
    selection.start < selection.end &&
    next.length > text.length &&
    sameLetters(next.slice(0, text.length), text)
  ) {
    return { restore: selection, dropped: false }
  }
  const start = carryCaret(text, selection.start, next)
  const end =
    start === null || selection.end === selection.start
      ? start
      : carryCaret(text, selection.end, next)
  return start === null || end === null || start > end
    ? { restore: null, dropped: true }
    : { restore: { start, end }, dropped: false }
}

export function reconcile(
  previous: BoundFrame | null,
  pending: Pending | null,
  doc: Document,
  singleLine: boolean,
  range: BoundFrame['selection']
): {
  type: 'echo' | 'reuse' | 'replace' | 'reject'
  frame: BoundFrame
  restore: BoundFrame['selection']
  dropped?: boolean
  answered?: Proposal | null
} {
  const prior = previous?.view
  const answers = prior?.singleLine === singleLine && (!pending || prior === pending.base)
  if (previous && prior && answers) {
    if (pending?.change.doc === doc) {
      const { view, selection, restoreSelection } = pending.change
      const current = selection.start === range?.start && selection.end === range.end
      return {
        type: 'echo',
        frame: { view, selection: range },
        restore: current && restoreSelection ? selection : null,
      }
    }
    if (prior.doc === doc) {
      if (pending) {
        return { type: 'reject', frame: previous, restore: null }
      }
      const same =
        previous.selection?.start === range?.start && previous.selection?.end === range?.end
      return {
        type: 'reuse',
        frame: same ? previous : { view: prior, selection: range },
        restore: null,
      }
    }
  }
  const view = project(doc, singleLine)
  const carried = pending && answers ? carrySelection(pending, view, range) : null
  return {
    type: 'replace',
    frame: { view, selection: null },
    restore: carried?.restore ?? null,
    dropped: carried?.dropped ?? false,
    answered: pending && answers && doc.value !== pending.base.doc.value ? pending.change : null,
  }
}

export const mentionFor = ({
  id,
  kind,
  display,
  editing,
  stored,
  plain,
}: Occurrence): MentionOccurrence => ({
  id,
  kind,
  display,
  editing,
  stored: { ...stored },
  plain: { ...plain },
})
export const contextFor = (doc: Document) => ({
  value: doc.value,
  plainTextValue: doc.plainText,
  idValue: doc.idValue,
  mentions: doc.occurrences.map((item) => mentionFor(item)),
})
export function eventFor<Extra extends Record<string, unknown>>(
  before: Document,
  change: Proposal<Extra>,
  nativeEvent?: Event
): MentionsInputChangeEvent<Extra> {
  const { cause, removedAtomic, splice, doc } = change
  return {
    ...contextFor(doc),
    previousValue: before.value,
    ...splice,
    nativeEvent,
    removedAtomic: removedAtomic.map((item) => mentionFor(item)),
    cause: cause.type === 'pick' ? { ...cause, mention: mentionFor(cause.mention) } : cause,
  }
}

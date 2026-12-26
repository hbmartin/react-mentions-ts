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

// Characters a mask, bullet, symbol prefix, or number format puts around content.
const NON_CONTENT = /^[\p{P}\p{Sm}\p{Sc}\p{Sk}\p{Cf}\p{M}\s]/u
const MARK = /^\p{M}$/u
const EMOJI = /^\p{So}/u
const isContent = (unit: string) => !NON_CONTENT.test(unit)
const contentOf = (units: string[]) => units.filter((unit) => isContent(unit))

// Groups code points into visual units (base + marks/skin-tone, flag pairs, emoji ZWJ chains).
const unitsOf = (text: string): string[] => {
  const units: string[] = []
  let pendingFlag = false
  let pendingJoin = false
  for (const char of text) {
    const code = Number(char.codePointAt(0))
    const regional = code >= 0x1_f1_e6 && code <= 0x1_f1_ff
    const last = units.length - 1
    const previous = last === -1 ? '' : units[last]
    if (pendingJoin) {
      pendingJoin = false
      if (EMOJI.test(char)) {
        units[last] = `${previous}\u200D${char}`
        continue
      }
      units.push('\u200D')
    }
    if (char === '\u200D' && EMOJI.test(previous)) {
      pendingJoin = true
      pendingFlag = false
    } else if (
      (pendingFlag && regional) ||
      (previous !== '' &&
        isContent(previous) &&
        (MARK.test(char) || (code >= 0x1_f3_fb && code <= 0x1_f3_ff)))
    ) {
      units[last] = previous + char
      pendingFlag = false
    } else {
      units.push(char)
      pendingFlag = regional
    }
  }
  if (pendingJoin) {
    units.push('\u200D')
  }
  return units
}

// Whether a caret at offset 0 of `before` still belongs at offset 0 of `after`: the owner
// appended to it, trimmed it, regrouped its separators without prepending new ones, or edited
// only past its first content unit while keeping a multi-unit (or whole-word) edge intact.
function keepStart(before: string, after: string): boolean {
  if (after.startsWith(before) || before.includes(after)) {
    return true
  }
  const beforeUnits = unitsOf(before)
  const afterUnits = unitsOf(after)
  const beforeStart = beforeUnits.findIndex((unit) => isContent(unit))
  const afterStart = afterUnits.findIndex((unit) => isContent(unit))
  if (beforeStart === -1 || afterStart === -1) {
    return false
  }
  const beforeLead = beforeUnits.slice(0, beforeStart).join('')
  const afterLead = afterUnits.slice(0, afterStart).join('')
  if (!beforeLead.includes(afterLead) && !beforeLead.replaceAll(/ +/g, ' ').includes(afterLead)) {
    return false
  }
  const left = beforeUnits.slice(beforeStart)
  const right = afterUnits.slice(afterStart)
  if (left[0] !== right[0]) {
    return false
  }
  let prefixLength = 0
  while (
    prefixLength < left.length &&
    prefixLength < right.length &&
    left[prefixLength] === right[prefixLength]
  ) {
    prefixLength += 1
  }
  let suffixLength = 0
  while (
    suffixLength < left.length - prefixLength &&
    suffixLength < right.length - prefixLength &&
    left[left.length - 1 - suffixLength] === right[right.length - 1 - suffixLength]
  ) {
    suffixLength += 1
  }
  const prefix = left.slice(0, prefixLength)
  const suffix = suffixLength > 0 ? left.slice(left.length - suffixLength) : []
  const suffixStart = suffix.findIndex((unit) => isContent(unit))
  if (
    contentOf(prefix).length >= 2 ||
    contentOf(suffix).length >= 2 ||
    prefix.some((unit) => /\s/u.test(unit)) ||
    (suffixStart !== -1 && suffix.slice(0, suffixStart).some((unit) => /\s/u.test(unit)))
  ) {
    return true
  }
  const bareLeft = contentOf(left)
  const bareRight = contentOf(right)
  return (
    bareLeft.length >= 2 &&
    bareLeft.length === bareRight.length &&
    bareLeft.every((unit, index) => unit === bareRight[index])
  )
}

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
    return keepStart(letters(text), letters(next)) ? at : null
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

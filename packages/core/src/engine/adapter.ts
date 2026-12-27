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

const ENTITIES: Record<string, string> = {
  '&AMP;': '&',
  '&LT;': '<',
  '&GT;': '>',
}

// A case-folded text as one that stays at the start is compared: with a run of white space as one
// space, any quotation mark or escaped HTML character as the same one, and without what only sets
// an emoji's look.
const plain = (folded: string) =>
  folded
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(/&(?:AMP|LT|GT|QUOT|APOS|#39);/g, (entity) => ENTITIES[entity] ?? '"')
    .replaceAll(/['\p{Pi}\p{Pf}\u201A\u201E]/gu, '"')
    .replaceAll(/[\uFE0E\uFE0F\u20E3]/gu, '')
// A plain text with a ticked leading checkbox as an empty one.
const unticked = (text: string) => text.replace(/^([\p{P}\p{Sm}\s]*)\[X\](?= |$)/u, '$1[ ]')

// The characters a mask, bullet, symbol prefix, or number format puts around content.
const LEAD = /^[\p{P}\p{Sm}\p{Sc}\p{Sk}\p{Cf}\p{M}\s]*/u
const leadOf = (text: string): string => LEAD.exec(text)?.[0] ?? ''
const MARK = /^\p{M}$/u
const EMOJI = /^\p{So}/u
const DIGIT = /^\p{Nd}$/u
const isContent = (unit: string) => leadOf(unit) === ''
const contentOf = (units: string[]) => units.filter((unit) => isContent(unit))
// The zero digit of the decimal script `unit` belongs to (every `\p{Nd}` script is 10 digits).
const zeroOf = (unit: string): string => {
  const start = Number(unit.codePointAt(0))
  let code = start
  while (DIGIT.test(String.fromCodePoint(code - 1))) {
    code -= 1
  }
  return String.fromCodePoint(start - ((start - code) % 10))
}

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

// How many units two lists have in common from their start.
const shared = (left: string[], right: string[]): number => {
  const end = left.findIndex((unit, index) => unit !== right[index])
  return end === -1 ? left.length : end
}
// Whether the units shared at an edge, read inward, are more than chance: two letters or digits,
// or a whole word.
const holdsWord = (edge: string[]): boolean => {
  const first = edge.findIndex((unit) => isContent(unit))
  return first !== -1 && (contentOf(edge).length > 1 || edge.includes(' ', first))
}
// What an owner puts in beside zeros to pad a number, time or price, or to escape a character.
const FILL = /^[.,٫．，:\\\p{Pd}]$/u
// Whether `whole` has every unit of `part` in order, with only padding between them.
const isWithin = (part: string[], whole: string[], zero: string): boolean => {
  let found = 0
  for (const unit of whole) {
    if (unit === part[found]) {
      found += 1
    } else if (unit !== zero && !FILL.test(unit)) {
      return false
    }
  }
  return found === part.length
}
const bareLead = (lead: string): string => lead.replaceAll(/[\p{Sc} ]/gu, '')
// Leading punctuation with a heading or quote of any depth as the same, and without a checkbox.
// Only a space after them tells these from a mask.
const bareMarks = (lead: string): string =>
  bareLead(lead.replace(/^(?:(#)#*|(>)[> ]*) /u, '$1$2').replace(/\[[ \p{P}\p{Sm}]\] /u, ''))
// What is before a leading checkbox, whatever its mark says of the task, or undefined for none.
const beforeBox = (text: string): string | undefined =>
  /^([\p{P}\p{Sm}\s]*?)\[[ \p{P}\p{Sm}]\](?: |$)/u.exec(text)?.[1]
// The digits that a list of letters and digits starts with.
const numberOf = (bare: string[]): string => bare.join('').replace(/\P{Nd}.*/u, '')

// Whether a caret at the start of `before` still belongs at the start of `after`: the owner put
// more after it, cut it at either end, or changed it only further on. A mask that wraps the text
// again, or text that has one letter in common by chance, is none of these.
function keepStart(before: string, after: string): boolean {
  if (before === '' || after === '') {
    return false
  }
  const box = beforeBox(before)
  if (
    after.startsWith(before) ||
    before.includes(after) ||
    // A checkbox is as good as a word: the task's text and state are what comes later.
    (box !== undefined && box === beforeBox(after))
  ) {
    return true
  }
  const [wasLead, nowLead] = [leadOf(before), leadOf(after)]
  const [left, right] = [
    unitsOf(before.slice(wasLead.length)),
    unitsOf(after.slice(nowLead.length)),
  ]
  const [wasBare, nowBare] = [contentOf(left), contentOf(right)]
  const sameFirst = wasLead !== '' && wasLead.codePointAt(0) === nowLead.codePointAt(0)
  // The leading punctuation may be cut, or get spaces, one currency sign, a checkbox, or more marks
  // of a heading or quote. Any other is what a mask puts there.
  if (
    left.length === 0 ||
    right.length === 0 ||
    !(
      wasLead.includes(nowLead) ||
      (sameFirst &&
        (bareLead(wasLead) === bareLead(nowLead) ||
          bareMarks(`${wasLead} `) === bareMarks(nowLead)) &&
        !/\p{Sc}.*\p{Sc}/u.test(nowLead))
    )
  ) {
    return false
  }
  const [revLeft, revRight] = [left.toReversed(), right.toReversed()]
  const tail = shared(revLeft, revRight)
  const trimTail =
    revLeft[0] === ' ' && revRight[0] !== ' ' ? shared(revLeft.slice(1), revRight) : tail
  // Text put in or cut right after kept leading punctuation or spaces, leaving the rest intact.
  if (
    sameFirst &&
    ((wasBare.length > 1 && tail === left.length) ||
      (nowBare.length > 1 && trimTail === right.length))
  ) {
    return true
  }
  if (left[0] !== right[0]) {
    return false
  }
  const start = shared(left, right)
  const kept = shared(wasBare, nowBare)
  const [leftTight, rightTight] = [left, right].map((units) => units.filter((unit) => unit !== ' '))
  const number = numberOf(wasBare)
  const digit = wasBare.find((unit) => DIGIT.test(unit)) ?? ''
  const zero = digit === '' ? '' : zeroOf(digit)
  return (
    holdsWord(left.slice(0, start)) ||
    holdsWord(revLeft.slice(0, Math.min(tail, left.length - start, right.length - start))) ||
    // A first word of one letter or digit is still whole, and only spaces or padding were put in
    // or taken out: `5 €` as `5,00 €`, `٥ €` as `٥٫٠٠ €`, `A-1` as `A-01`, `9-5` as `9:00-5:00`.
    ([...left.slice(1, 2), ...right.slice(1, 2)].every((unit) => !isContent(unit)) &&
      (isWithin(leftTight, rightTight, zero) || isWithin(rightTight, leftTight, zero))) ||
    // The same content units grouped anew. When three or more are left, some at the end may be
    // cut, and a number may be zero-padded to length or get a unit: `930` as `9:30 AM`.
    (kept >= 2 && wasBare.length === kept && nowBare.length === kept) ||
    (kept > 2 &&
      (nowBare.length === kept ||
        (number.length > 2 && numberOf(nowBare).slice(number.length).replaceAll(zero, '') === '')))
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
    const [foldedText, foldedNext] = [letters(text), letters(next)]
    const [was, now] = [plain(foldedText), plain(foldedNext)]
    return foldedNext.startsWith(foldedText) ||
      foldedText.includes(foldedNext) ||
      keepStart(was, now) ||
      keepStart(unticked(was), unticked(now))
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

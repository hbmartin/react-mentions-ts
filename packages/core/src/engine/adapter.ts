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
// A plain text with a ticked leading task checkbox as an empty one.
const unticked = (text: string) => text.replace(/^([> ]*(?:[-*+] )?)\[X\](?= |$)/u, '$1[ ]')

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
// Characters an owner puts in beside zeros to pad a number, time, or whole price (`5,– €`).
const NUM_FILL = /^[.,٫．，:\u2013\u2014]$/u
// Whether `whole` has every unit of `part` in order, with only numeric padding (when `part` holds
// a digit) or backslash escapes before kept punctuation/symbols between them.
const isWithin = (part: string[], whole: string[]): boolean => {
  const digit = part.find((unit) => DIGIT.test(unit))
  const zero = digit === undefined ? '' : zeroOf(digit)
  let found = 0
  for (let index = 0; index < whole.length; index += 1) {
    const unit = whole[index]
    if (unit === part[found]) {
      found += 1
    } else if (
      !(
        (unit === '\\' &&
          found < part.length &&
          whole[index + 1] === part[found] &&
          !isContent(part[found])) ||
        (zero !== '' && (unit === zero || NUM_FILL.test(unit)))
      )
    ) {
      return false
    }
  }
  return found === part.length
}
const bareLead = (lead: string): string => lead.replaceAll(/[\p{Sc} ]/gu, '')
// Leading punctuation with a spaced Markdown heading, quote, or list checkbox.
const LIST_BOX = /^([> ]*[-*+] )\[[ \p{P}\p{Sm}]\] /u
const HEADING_OR_QUOTE = /^( ?)(?:(#)#*|(>)[> ]*) /u
const bareMarks = (lead: string): string =>
  bareLead(lead.replace(LIST_BOX, '$1').replace(HEADING_OR_QUOTE, '$1$2$3'))
const TASK_BOX = /^([> ]*(?:[-*+] )?)\[[ X\p{P}\p{Sm}]\]( ?)/u
// A balanced inline Markdown wrapper at the start of a text, such as `~~`, `**` or `_`, and a code
// span, which may have a space at either end that isn't shown.
const WRAPPER = /^(~~|\*\*|__|[*_])(\S|\S.*?\S)\1(?=$|[\s\p{P}])/u
const CODE = /^` ?(\S|\S.*?\S) ?`(?=$|[\s\p{P}])/u
// Task text without the wrappers it starts with. They nest a few deep, as in `~~***text***~~`.
const unwrapTask = (text: string, depth = 4): string =>
  depth === 0 ? text : unwrapTask(text.replace(WRAPPER, '$2').replace(CODE, '$1'), depth - 1)
// Leading decimal-digit visual units (counts visual units, avoiding UTF-16 length skew on astral digits).
const leadingDigits = (bare: string[]): string[] => {
  const end = bare.findIndex((unit) => !DIGIT.test(unit))
  return end === -1 ? bare : bare.slice(0, end)
}
const GROUP_SEP = /^[ \-./,٫．，"\u066C]$/u
const UNIT_NUM = /^[\p{Nd} \-./,٫．，:"\u066C]+/u
// Whether what follows the leading number looks like at most a single unit (`USD`, `m²`, `m2`).
const hasUnitTail = (units: string[]): boolean => {
  const tail = units.join('').replace(UNIT_NUM, '').trim()
  return !tail.includes(' ') && !/\p{Nd}{2}/u.test(tail)
}
const isCompatiblePrefix = (was: string, now: string): boolean =>
  was.includes(now) ||
  (was !== '' && was.codePointAt(0) === now.codePointAt(0) && bareMarks(was) === bareMarks(now))
// Two texts past the checkboxes that both start with, and whether those go together. A loop, as
// each empty line of a long checklist is one more checkbox once white space is collapsed.
const pastBoxes = (before: string, after: string): [string, string, boolean] => {
  let [was, now] = [before, after]
  for (;;) {
    const nowBox = TASK_BOX.exec(now)
    const wasBox = nowBox?.[2] === ' ' ? TASK_BOX.exec(was) : null
    if (!nowBox || !wasBox) {
      return [was, now, true]
    }
    const wasTask = was.slice(wasBox[0].length)
    const nowTask = now.slice(nowBox[0].length)
    if (!wasTask || !nowTask || !isCompatiblePrefix(wasBox[1], nowBox[1])) {
      return [was, now, false]
    }
    was = wasTask
    now = nowTask
  }
}
// What a label ends in, and the wrappers that may come between it and the text of its task.
const LABEL_END = /[ :\uFF1A\p{Pe}][~*_`]*$/u
// Whether a label was put in between a checkbox and the whole of its text: `- [ ] Urgent: buy milk`.
// Text that is now part of a word, or that has only marks before it, as from a mask, has no label.
const hasLabel = (was: string, now: string): boolean => {
  let at = now.indexOf(was, leadOf(now).length + 1)
  while (at !== -1) {
    const end = at + was.length
    if (
      LABEL_END.test(now.slice(Math.max(0, at - 9), at)) &&
      !/^[\p{L}\p{M}\p{N}]/u.test(now.slice(end, end + 2))
    ) {
      return contentOf(unitsOf(was)).length > 1
    }
    at = now.indexOf(was, at + 1)
  }
  return false
}
const isCompatibleLead = (wasLead: string, nowLead: string, sameFirst: boolean): boolean =>
  wasLead.includes(nowLead) ||
  (sameFirst &&
    (bareLead(wasLead) === bareLead(nowLead) ||
      ((HEADING_OR_QUOTE.test(nowLead) || LIST_BOX.test(nowLead)) &&
        bareMarks(`${wasLead} `) === bareMarks(nowLead))) &&
    !/\p{Sc}.*\p{Sc}/u.test(nowLead))
// Whether regrouped content units still represent the same text (exact, truncated code/list, or
// leading 3+ digit number zero-padded/trimmed with an optional single unit).
const isGroupedMatch = (
  left: string[],
  right: string[],
  wasBare: string[],
  nowBare: string[],
  leftTight: string[],
  rightTight: string[],
  kept: number
): boolean => {
  if (kept >= 2 && wasBare.length === kept && nowBare.length === kept) {
    return true
  }
  if (kept <= 2) {
    return false
  }
  if (
    nowBare.length === kept &&
    ((!isContent(left[1]) && shared(leftTight, rightTight) === rightTight.length) ||
      (nowBare.some((unit) => DIGIT.test(unit)) &&
        right
          .slice(0, right.findLastIndex((unit) => isContent(unit)) + 1)
          .every((unit) => isContent(unit) || GROUP_SEP.test(unit))))
  ) {
    return true
  }
  const [wasNum, nowNum] = [leadingDigits(wasBare), leadingDigits(nowBare)]
  const sharedDigits = shared(wasNum, nowNum)
  if (sharedDigits <= 2) {
    return false
  }
  const zero = zeroOf(wasNum[0])
  return (
    wasNum.slice(sharedDigits).every((unit) => unit === zero) &&
    nowNum.slice(sharedDigits).every((unit) => unit === zero) &&
    hasUnitTail(left) &&
    hasUnitTail(right)
  )
}

// Whether one text is the other with more put after it, or cut at either end.
const isCut = (was: string, now: string): boolean => now.startsWith(was) || was.includes(now)
// Whether a start caret is kept where both texts are tasks, by what follows their checkboxes, or
// undefined where they are not.
const keepTask = (before: string, after: string): boolean | undefined => {
  const [was, now, fits] = pastBoxes(before, after)
  if (!fits) {
    return isCut(was, now)
  }
  return was === before
    ? undefined
    : keepStart(was, now, true) || keepStart(unwrapTask(was), unwrapTask(now), true)
}

// Whether a caret at the start of `before` still belongs at the start of `after`: the owner put
// more after it, cut it at either end, or changed it only further on. A mask that wraps the text
// again, or text that has one letter in common by chance, is none of these. For the texts of two
// tasks, `inTask`, the checkbox before them is what the caret stays at, so the owner may also have
// put a label in between.
function keepStart(before: string, after: string, inTask = false): boolean {
  if (before === '' || after === '') {
    return false
  }
  if (isCut(before, after) || (inTask && hasLabel(before, after))) {
    return true
  }
  const kept = inTask ? undefined : keepTask(before, after)
  if (kept !== undefined) {
    return kept
  }
  const [wasLead, nowLead] = [leadOf(before), leadOf(after)]
  const [left, right] = [
    unitsOf(before.slice(wasLead.length)),
    unitsOf(after.slice(nowLead.length)),
  ]
  const [wasBare, nowBare] = [contentOf(left), contentOf(right)]
  const sameFirst = wasLead !== '' && wasLead.codePointAt(0) === nowLead.codePointAt(0)
  // The leading punctuation may be cut, or get spaces, one currency sign, a list checkbox, or more
  // marks of a heading or quote. Any other is what a mask puts there.
  if (left.length === 0 || right.length === 0 || !isCompatibleLead(wasLead, nowLead, sameFirst)) {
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
  const same = shared(wasBare, nowBare)
  const [leftTight, rightTight] = [left, right].map((units) => units.filter((unit) => unit !== ' '))
  return (
    holdsWord(left.slice(0, start)) ||
    holdsWord(revLeft.slice(0, Math.min(tail, left.length - start, right.length - start))) ||
    // A first word of one letter or digit is still whole, and only spaces, numeric padding, or
    // backslash escapes were put in or taken out: `5 €` as `5,00 €`, `A-1` as `A-01`, `x*` as `x\*`.
    ([...left.slice(1, 2), ...right.slice(1, 2)].every((unit) => !isContent(unit)) &&
      (isWithin(leftTight, rightTight) || isWithin(rightTight, leftTight))) ||
    isGroupedMatch(left, right, wasBare, nowBare, leftTight, rightTight, same)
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
    const [untickedWas, untickedNow] = [unticked(was), unticked(now)]
    return foldedNext.startsWith(foldedText) ||
      foldedText.includes(foldedNext) ||
      keepStart(was, now) ||
      ((untickedWas !== was || untickedNow !== now) && keepStart(untickedWas, untickedNow))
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

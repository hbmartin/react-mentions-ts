import type { Control } from './document'

// Lower case first, then upper: Σ has two small forms, chosen by what follows it in the text.
const letters = (text: string) => text.toLowerCase().toUpperCase()
export const sameLetters = (left: string, right: string) =>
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

const isRegional = (code: number): boolean => code >= 0x1_f1_e6 && code <= 0x1_f1_ff
const isSkinTone = (code: number): boolean => code >= 0x1_f3_fb && code <= 0x1_f3_ff

// Groups code points into visual units (base + marks/skin-tone, flag pairs, emoji ZWJ chains).
const unitsOf = (text: string): string[] => {
  const units: string[] = []
  let pendingFlag = false
  let pendingJoin = false
  for (const char of text) {
    const code = Number(char.codePointAt(0))
    const regional = isRegional(code)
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
      (previous !== '' && isContent(previous) && (MARK.test(char) || isSkinTone(code)))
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
    } else if (!(
      (unit === '\\' &&
        found < part.length &&
        whole[index + 1] === part[found] &&
        !isContent(part[found])) ||
      (zero !== '' && (unit === zero || NUM_FILL.test(unit)))
    )) {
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
// A balanced inline Markdown wrapper at the start of a text (`~~`, `**`, `__`, `*`, `_`), or a
// code span (single or double backticks, which may have a space at either end that isn't shown).
const WRAPPER = /^(~~|\*\*|__|[*_])(\S|\S.*?\S)\1(?=$|[\s\p{P}\p{S}])/u
const CODE = /^(``|`) ?(\S|\S.*?\S) ?\1(?=$|[\s\p{P}\p{S}])/u
const stripWrapper = (text: string, pattern: RegExp): string => {
  const match = pattern.exec(text)
  // Do not unwrap marks-only spans such as `***` -> `*` or `__]__` -> `]`.
  if (!match || leadOf(match[2]).length === match[2].length) {
    return text
  }
  return match[2] + text.slice(match[0].length)
}
// Task text without the wrappers it starts with: up to four emphasis/strike layers, then an
// innermost code span (Markdown syntax inside a code span is literal and not unwrapped).
const unwrapTask = (text: string): string => {
  let current = text
  for (let depth = 0; depth < 4; depth += 1) {
    const next = stripWrapper(current, WRAPPER)
    if (next === current) {
      break
    }
    current = next
  }
  return stripWrapper(current, CODE)
}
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
// What ends a short label prefix before a task's text (`TODO: `, `(urgent) `, `待辦：`, `**TODO:**`).
const LABEL_SEP = /[ :\uFF1A\p{Pe}][~*_`]*/gu
// Characters that continue a word or multi-code-point visual unit (letters, marks, digits, `_`,
// emoji ZWJ, skin-tone modifiers, and regional-indicator flag code points).
const WORD_TAIL = /^[\p{L}\p{M}\p{N}\p{Pc}]/u
const isWordTail = (tail: string): boolean => {
  const code = tail.codePointAt(0)
  return (
    code !== undefined &&
    (WORD_TAIL.test(tail) || code === 0x20_0d || isSkinTone(code) || isRegional(code))
  )
}
const MAX_LABEL = 24
const matchesAtStart = (was: string, rest: string): boolean =>
  rest.startsWith(was) && !isWordTail(rest.slice(was.length, was.length + 2))
// Whether a short label was put in between a checkbox and the whole of its text:
// `- [ ] Urgent: buy milk`. Text that is now part of a word, follows a numeric colon (`15:30`),
// sits deep inside replaced prose, or has only marks before it (as from a mask) has no label.
const hasLabel = (was: string, now: string): boolean => {
  const offset = leadOf(now).length
  const maxAt = Math.min(now.length - was.length, offset + MAX_LABEL)
  if (was.length < 2 || offset + 1 > maxAt) {
    return false
  }
  const prefix = now.slice(offset, maxAt)
  LABEL_SEP.lastIndex = 0
  for (let match = LABEL_SEP.exec(prefix); match !== null; match = LABEL_SEP.exec(prefix)) {
    const sepAt = offset + match.index
    const rest = now.slice(sepAt + 1)
    // A bare colon between digits (`15:30`) is a time or ratio, not a label.
    if (match[0] === ':' && /\p{Nd}:\p{Nd}/u.test(now.slice(Math.max(0, sepAt - 2), sepAt + 3))) {
      continue
    }
    if (
      matchesAtStart(was, rest) ||
      matchesAtStart(was, unwrapTask(rest)) ||
      (match[0].length > 1 && matchesAtStart(was, now.slice(offset + LABEL_SEP.lastIndex)))
    ) {
      return contentOf(unitsOf(was)).length > 1
    }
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

// Whether one text is the other with more put after it, or cut at either end. Inside a task body,
// cutting from the left (such as removing a label) requires more than one content unit to remain,
// matching `hasLabel` and preventing single-letter or punctuation-only false matches (`a**` -> `**`).
const isCut = (was: string, now: string, inTask = false): boolean =>
  now.startsWith(was) ||
  was.startsWith(now) ||
  (was.includes(now) && (!inTask || contentOf(unitsOf(now)).length > 1))
// Whether a start caret is kept where both texts are tasks, by what follows their checkboxes, or
// undefined where they are not.
const keepTask = (before: string, after: string): boolean | undefined => {
  const [was, now, fits] = pastBoxes(before, after)
  if (!fits) {
    return isCut(unticked(was), unticked(now))
  }
  if (was === before) {
    return undefined
  }
  if (keepStart(was, now, true)) {
    return true
  }
  const [unwrappedWas, unwrappedNow] = [unwrapTask(was), unwrapTask(now)]
  return (
    (unwrappedWas !== was || unwrappedNow !== now) && keepStart(unwrappedWas, unwrappedNow, true)
  )
}

// Whether a caret at the start of `before` still belongs at the start of `after`: the owner put
// more after it, cut it at either end, or changed it only further on. A mask that wraps the text
// again, or text that has one letter in common by chance, is none of these. For the texts of two
// tasks, `inTask`, the checkbox before them is what the caret stays at, so the owner may also have
// put a label in between.
function keepStart(before: string, after: string, inTask = false): boolean {
  if (isCut(before, after, inTask) || (inTask && hasLabel(before, after))) {
    return true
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
    if (foldedNext.startsWith(foldedText) || foldedText.includes(foldedNext)) {
      return at
    }
    const [was, now] = [plain(foldedText), plain(foldedNext)]
    if (was === '' || now === '') {
      return null
    }
    const [untickedWas, untickedNow] = [unticked(was), unticked(now)]
    return isCut(was, now) ||
      (keepTask(was, now) ??
        (keepStart(was, now) ||
          ((untickedWas !== was || untickedNow !== now) && keepStart(untickedWas, untickedNow))))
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

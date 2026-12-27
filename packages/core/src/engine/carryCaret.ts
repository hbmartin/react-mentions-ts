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
// space, or as one line break if it has any, any quotation mark or escaped HTML character as the
// same one, and without what only sets an emoji's look.
const plainLines = (folded: string) =>
  folded
    .replaceAll(/[\uFE0E\uFE0F\u20E3]/gu, '')
    .replaceAll(/\s+/gu, (run) => (/[\n\r]/u.test(run) ? '\n' : ' '))
    .replaceAll(/&(?:AMP|LT|GT|QUOT|APOS|#39);/g, (entity) => ENTITIES[entity] ?? '"')
    .replaceAll(/['\p{Pi}\p{Pf}\u201A\u201E]/gu, '"')
// Such a text on one line, with every character at the same place.
const onOneLine = (lines: string) => lines.replaceAll('\n', ' ')
// A plain text with a ticked leading task checkbox as an empty one.
const unticked = (text: string) => text.replace(/^([> ]*(?:[-*+] )?)\[X\](?= |$)/u, '$1[ ]')

// The characters a mask, bullet, symbol prefix, or number format puts around content.
const LEAD = /^[\p{P}\p{Sm}\p{Sc}\p{Sk}\p{Cf}\p{M}\s]*/u
const leadOf = (text: string): string => LEAD.exec(text)?.[0] ?? ''
const hasContent = (text: string): boolean => leadOf(text).length < text.length
const MARK = /^\p{M}$/u
const EMOJI = /^\p{So}/u
const DIGIT = /^\p{Nd}$/u
const WORD_CHAR = /[\p{L}\p{N}]/u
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
// code span (between runs of as many backticks, with maybe a space at either end that isn't shown).
const WRAPPER =
  /^(~~|\*\*|__|[*_])(\S|\S.*?\S)\1(?=$|[\s\p{P}\p{S}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}])/u
const CODE = /^(`+)(?!`) ?(\S|\S.*?\S) ?(?<!`)\1(?!`)/u
const stripWrapper = (text: string, pattern: RegExp): string => {
  const match = pattern.exec(text)
  if (
    !match ||
    (match[1].startsWith('`')
      ? (match[2].match(/`+/g) ?? []).some((run) => run.length === match[1].length)
      : match[2].replaceAll(match[1][0], '') === '' ||
        (text[match[0].length] === match[1][0] && !match[2].startsWith(match[1][0])) ||
        (match[1].startsWith('_') && WORD_CHAR.test(text[match[0].length] ?? '')))
  ) {
    return text
  }
  const bare = match[2] + text.slice(match[0].length)
  // Do not leave only marks of a text, as of `***` -> `*` or `__]__` -> `]`.
  return hasContent(bare) ? bare : text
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
// Characters that continue a word or multi-code-point visual unit: letters, marks, digits, `_`
// (unless an open `_` emphasis may close after the word), emoji ZWJ, skin-tone modifiers, and the
// second half of a flag.
const WORD_TAIL = /^\p{Pc}*[\p{L}\p{M}\p{N}]/u
const MARK_RUN = /\\[\p{P}\p{S}]|(`+|\*+|_+|~+|=+)/gu
const TICKS = /`+/gu
// Unclosed inline Markdown wrapper runs in `text`, in opening order. Code spans are opaque, and
// escaped marks or in-word/right-only runs (`MY_LABEL`, `2*3`, `TODO**`) open nothing. When
// `whole` is true, returns `[]` only if the opening run at index 0 closes at the end and not before.
const openMarks = (text: string, whole = false): string[] | null => {
  const stack: string[] = []
  MARK_RUN.lastIndex = 0
  for (let match = MARK_RUN.exec(text); match !== null; match = MARK_RUN.exec(text)) {
    const run = match[1]
    if (!run) {
      continue
    }
    const start = match.index
    const end = start + run.length
    if (run.startsWith('`')) {
      TICKS.lastIndex = end
      let close = -1
      for (let tick = TICKS.exec(text); tick !== null; tick = TICKS.exec(text)) {
        if (tick[0].length === run.length) {
          close = TICKS.lastIndex
          break
        }
      }
      if (whole && start === 0) {
        return close === text.length ? [] : null
      }
      if (close === -1) {
        stack.push(run)
        break
      }
      MARK_RUN.lastIndex = close
      continue
    }
    const mark = run[0]
    const pairOnly = mark === '~' || mark === '='
    if (pairOnly && run.length !== 2) {
      continue
    }
    const [prev, next] = [text[start - 1] ?? '', text[end] ?? '']
    const [prevWord, nextWord] = [WORD_CHAR.test(prev), WORD_CHAR.test(next)]
    if (mark === '_' && prevWord && nextWord) {
      continue
    }
    let rem = run.length
    if (/\S/u.test(prev) || (!/\S/u.test(next) && stack.at(-1) === run)) {
      while (rem > 0) {
        const top = stack.at(-1)
        if (
          top === undefined ||
          !top.startsWith(mark) ||
          top.length > rem ||
          (mark === '_' && nextWord)
        ) {
          break
        }
        stack.pop()
        rem -= top.length
        if (whole && stack.length === 0) {
          return end === text.length && rem === 0 ? [] : null
        }
      }
    }
    if (rem > 0 && /\S/u.test(next) && !prevWord && (!pairOnly || rem === 2)) {
      stack.push(mark.repeat(rem))
    } else if (whole && start === 0) {
      return null
    }
  }
  return stack
}
// Whether `text` ends in an odd run of regional-indicator code points (an uncompleted flag).
const hasHalfFlag = (text: string): boolean => {
  let odd = false
  for (let index = text.length; index >= 2; index -= 2) {
    if (!isRegional(Number(text.codePointAt(index - 2)))) {
      break
    }
    odd = !odd
  }
  return odd
}
const closesUnderscore = (before: string, tail: string): boolean => {
  const top = openMarks(before)?.at(-1) ?? ''
  return top.startsWith('_') && tail.startsWith(top) && tail[top.length] !== '_'
}
const matchesAtStart = (body: string, rest: string, prefix: string): boolean => {
  if (!rest.startsWith(body)) {
    return false
  }
  const tail = rest.slice(body.length)
  const code = tail.codePointAt(0)
  return (
    code === undefined ||
    !(
      WORD_TAIL.test(tail) ||
      (/^\p{Pc}/u.test(tail) && !closesUnderscore(prefix + body, tail)) ||
      code === 0x20_0d ||
      isSkinTone(code) ||
      (isRegional(code) && hasHalfFlag(body))
    )
  )
}
// A label is short, unless it ends in a delimiter (`:`, or a dash, pipe, arrow, or emoji set off by
// a space, as ` — `, ` | `, ` → `), is one wrapped/bracketed part (`[ABC-1](...)`, `**Waiting…**`),
// or is a date/time range, optionally after one leading word or emoji.
const MAX_LABEL = 24
const MAX_MARKED_LABEL = 256
const LABEL_END =
  /(?:[:\uFF1A]| (?:[\p{Pd}|>\u2190-\u21FF\u2794-\u27BF]+|\p{ExtPict}[\p{ExtPict}\p{EMod}\u200D]*|\p{RI}{2})) ?$/u
// One word before a single wrapped part or date: `TODO: [ABC-1](...)`, `Due 27 December 2026, 10:00`.
const FIRST_WORD = /^[^\p{L}\p{N}]*[\p{L}\p{N}][^\s\p{Ps}*_~`=<]*[^\p{L}\p{N}\p{Ps}*_~`=<]*/u
const MAX_DATE = 40
const DATE_START = /^\p{Nd}+(?:[:./-]\p{Nd}| \p{L}+ \p{Nd}{4}(?:$|[^\p{L}\p{N}]))/u
const DATE_END =
  /\p{Nd}(?:[:/]\p{Nd}{2}|[./-]\p{Nd}+[./-]\p{Nd}{2,4}|\p{Nd}{3}[./-]\p{Nd}+[./-]\p{Nd})$/u
const MARK_OPENER = /^(?:\*{1,3}|_{1,3}|~~|==|`+)/u
const isDatePart = (part: string): boolean =>
  part.length < MAX_DATE && DATE_START.test(part) && DATE_END.test(part)
// Whether the mark or bracket that `part` starts with is closed at its end and not before. Nested
// emphasis (`**a *b***`) and Markdown link tails (`[ABC-1](...)`, `[ABC-1][1]`) are allowed.
const isOnePart = (part: string, allowTail = true): boolean => {
  if (MARK_OPENER.test(part)) {
    return openMarks(part, true)?.length === 0
  }
  if (!/^[\p{Ps}<]/u.test(part)) {
    return false
  }
  // The code of a closing bracket is one or two after its opening one's.
  const close = String.fromCodePoint(
    Number(part.codePointAt(0)) + (/^[[{<\uFF3B\uFF5B]/u.test(part) ? 2 : 1)
  )
  let depth = 0
  let end = 0
  do {
    depth += Number(part[end] === part[0]) - Number(part[end] === close)
    end += 1
  } while (depth > 0 && end < part.length)
  return (
    depth === 0 &&
    (end === part.length ||
      (allowTail &&
        part.startsWith('[') &&
        /^[[(]/u.test(part[end] ?? '') &&
        isOnePart(part.slice(end), false)))
  )
}
const LITERAL_MARKS = /\\[\p{P}\p{S}]|(?<=[\p{L}\p{N}])_+(?=[\p{L}\p{N}])/gu
const isLongLabel = (label: string, fullLabel: string): boolean =>
  LABEL_END.test(label) ||
  [
    fullLabel
      .replaceAll(LITERAL_MARKS, '')
      .replace(/^[^\p{L}\p{N}\p{Ps}*_~`=<]+/u, '')
      .trimEnd(),
    label.replaceAll(LITERAL_MARKS, '').replace(FIRST_WORD, '').trimEnd(),
  ].some((segment) => isOnePart(segment) || isDatePart(segment))
const HOUR = /(?:^|[^\p{L}\p{N}]|\p{Nd}T)\p{Nd}+:$/u
// Whether each run of the marks between a label and a task's text closes unclosed opener(s) of the
// same delimiter and length that the label opened.
const closesLabel = (marks: string, before: string): boolean => {
  const stack = openMarks(before) ?? []
  for (const run of marks.match(/(.)\1*/gu) ?? []) {
    let rem = run.length
    while (rem > 0) {
      const top = stack.pop()
      if (
        top === undefined ||
        !top.startsWith(run[0]) ||
        (run.startsWith('`') ? top.length !== rem : top.length > rem)
      ) {
        return false
      }
      rem -= top.length
    }
  }
  return true
}
const INLINE_WRAPPER = /^(?:\*\*?|~~)$/u
const CJK_START = /^[\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/u
// Whether `labeled` is a label with the whole of `body` after it: `Urgent: buy milk`. Text that is
// part of a word, follows the colon of a time (`15:30`, `2026-12-27T15:30`), sits deep inside
// prose, or has only marks before it (as from a mask) has no label. When `exact` is true, only
// marks may follow `body`.
const isLabeled = (body: string, labeled: string, exact = false): boolean => {
  const offset = leadOf(labeled).length
  const maxAt = Math.min(labeled.length - body.length, offset + MAX_MARKED_LABEL)
  if (maxAt <= offset) {
    return false
  }
  const prefix = labeled.slice(offset, maxAt)
  LABEL_SEP.lastIndex = 0
  for (let match = LABEL_SEP.exec(prefix); match !== null; match = LABEL_SEP.exec(prefix)) {
    const label = prefix.slice(0, match.index + 1)
    const fullLabel = labeled.slice(0, offset + label.length)
    const rest = labeled.slice(offset + label.length)
    const afterSep = labeled.slice(offset + LABEL_SEP.lastIndex)
    if (
      (label.length > MAX_LABEL && !isLongLabel(label, fullLabel)) ||
      // A colon between numbers (`15:30`, `2026-12-27T15:30`, `15:**30**`) is a time or ratio.
      (match[0].startsWith(':') && HOUR.test(label) && /^ ?\p{Nd}/u.test(afterSep))
    ) {
      continue
    }
    const marks = match[0].slice(1)
    const closes = marks !== '' && closesLabel(marks, fullLabel.slice(0, -1))
    const matches = (candidate: string, openPrefix = fullLabel): boolean =>
      matchesAtStart(body, candidate, openPrefix) &&
      !(exact && hasContent(candidate.slice(body.length)))
    if (
      matches(rest) ||
      (!closes && matches(unwrapTask(rest))) ||
      (marks !== '' &&
        // Else they may wrap CJK text up to an immediately following character (`**買牛奶**吧`).
        (closes
          ? matches(afterSep, `${fullLabel}${marks} `)
          : INLINE_WRAPPER.test(marks) &&
            afterSep.startsWith(marks, body.length) &&
            afterSep[body.length + marks.length] !== marks[0] &&
            CJK_START.test(afterSep.slice(body.length + marks.length)) &&
            matches(afterSep, fullLabel)))
    ) {
      return true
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
// which may be without its wrapper here, a marks-only prefix cannot match text with content unless
// it is a task checkbox, and a cut from the left (such as removing a label) must leave more than one
// content unit, a trailing task checkbox, or a single content unit with only marks after it that is
// all that followed a label.
const isCut = (was: string, now: string, inTask = false): boolean => {
  if (now.startsWith(was) || was.startsWith(now)) {
    if (!inTask) {
      return true
    }
    const [short, long] = was.length <= now.length ? [was, now] : [now, was]
    return hasContent(short) || !hasContent(long) || TASK_BOX.test(short)
  }
  if (!inTask) {
    return was.includes(now)
  }
  const trimmedNow = now.trimEnd()
  if (!was.includes(trimmedNow)) {
    return false
  }
  const { length } = contentOf(unitsOf(trimmedNow))
  return (
    length > 1 ||
    (TASK_BOX.test(trimmedNow) && was.trimEnd().endsWith(` ${trimmedNow}`)) ||
    (length === 1 && isLabeled(trimmedNow, was, true))
  )
}
// A task's text as it is, and without its wrappers where it has any.
const formsOf = (text: string): string[] => [...new Set([text, unwrapTask(text)])]
// Whether one text goes on where the other ends, not with more of the mark it ends in, and without
// letting bare wrapper/bracket delimiters (`*`, `**`, `_`, `` ` ``, `(`) match unrelated text.
const goesOn = (short: string, long: string): boolean =>
  short.trim() !== '' &&
  long.startsWith(short) &&
  long[short.length] !== short.at(-1) &&
  (hasContent(short) ||
    !hasContent(long) ||
    short.endsWith(' ') ||
    (!/^[~*_`\p{Ps}]+$/u.test(short) && (long[short.length] === ' ' || /^[@#]$/u.test(short))))
// Whether a start caret is kept where both texts are tasks, by what follows their checkboxes, or
// undefined where they are not. `lines` is `before` with its line breaks.
const keepTask = (before: string, after: string, lines: string): boolean | undefined => {
  const [was, now, fits] = pastBoxes(before, after)
  if (!fits) {
    return isCut(unticked(was), unticked(now))
  }
  if (was === before) {
    return undefined
  }
  const [end, left] = [before.trimEnd(), now.trimEnd()]
  if (
    // Text as it is may be only marks: unlike what is in a wrapper, those are no chance match.
    goesOn(was, now) ||
    goesOn(now, was) ||
    // The lines below a cleared task are whole, however short: a rule, an empty bullet, a digit.
    (end.endsWith(left) && lines[end.length - left.length - 1] === '\n')
  ) {
    return true
  }
  // Each form with each, as a wrapped text may get one more wrapper that shows its marks as they are.
  const forms = formsOf(now)
  return formsOf(was).some((form) => forms.some((other) => keepStart(form, other, true)))
}

// Whether a caret at the start of `before` still belongs at the start of `after`: the owner put
// more after it, cut it at either end, or changed it only further on. A mask that wraps the text
// again, or text that has one letter in common by chance, is none of these. For the texts of two
// tasks, `inTask`, the checkbox before them is what the caret stays at, so the owner may also have
// put a label in between.
function keepStart(before: string, after: string, inTask = false): boolean {
  if (
    isCut(before, after, inTask) ||
    (inTask &&
      before.length > 1 &&
      isLabeled(before, after) &&
      contentOf(unitsOf(before)).length > 1)
  ) {
    return true
  }
  const [wasLead, nowLead] = [leadOf(before), leadOf(after)]
  const sameFirst = wasLead !== '' && wasLead.codePointAt(0) === nowLead.codePointAt(0)
  // The leading punctuation may be cut, or get spaces, one currency sign, a list checkbox, or more
  // marks of a heading or quote. Any other is what a mask puts there.
  if (
    wasLead.length === before.length ||
    nowLead.length === after.length ||
    !isCompatibleLead(wasLead, nowLead, sameFirst) ||
    (!sameFirst && before.codePointAt(wasLead.length) !== after.codePointAt(nowLead.length))
  ) {
    return false
  }
  const [left, right] = [
    unitsOf(before.slice(wasLead.length)),
    unitsOf(after.slice(nowLead.length)),
  ]
  const [wasBare, nowBare] = [contentOf(left), contentOf(right)]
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
    const lines = plainLines(foldedText)
    const [was, now] = [onOneLine(lines), onOneLine(plainLines(foldedNext))]
    if (was === '' || now === '') {
      return null
    }
    const [untickedWas, untickedNow] = [unticked(was), unticked(now)]
    return isCut(was, now) ||
      (keepTask(was, now, lines) ??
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

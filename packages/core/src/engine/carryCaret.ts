import type { Control } from './document'

// Lower case first, then upper: Σ has two small forms, chosen by what follows it in the text.
const letters = (text: string) => text.toLowerCase().toUpperCase()
export const sameLetters = (left: string, right: string) =>
  left === right || letters(left) === letters(right)

const ENTITIES: Record<string, string> = {
  '&AMP;': '&',
  '&LT;': '<',
  '&GT;': '>',
  '&QUOT;': '"',
}
// Scripts written without spaces, where a mark between two letters is no part of a word.
const SPACELESS =
  /[\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}]/u
const firstChar = (text: string): string => /^./su.exec(text)?.[0] ?? ''
const lastChar = (text: string): string => /.$/su.exec(text.slice(-2))?.[0] ?? ''
// A quotation mark as `"`, or as `'` where it is an apostrophe, which opens and closes no quote:
// `it's`, `the 90’s`, but not the marks of `6'2"` or `"a"b`.
const plainQuote = (quote: string, at: number, text: string): string => {
  const prev = lastChar(text.slice(Math.max(0, at - 2), at))
  const after = text.slice(at + 1, at + 4)
  return /^(?:[\p{L}\p{M}]['\u2018\u2019]\p{L}|\p{Nd}['\u2018\u2019]S(?![\p{L}\p{N}\p{M}]))/u.test(
    prev + quote + after
  ) && !SPACELESS.test(prev + firstChar(after))
    ? "'"
    : '"'
}

// A case-folded text as one that stays at the start is compared: with a run of white space as one
// space, or as one line break if it has any, any quotation mark, apostrophe or escaped HTML
// character as the same one, and without what only sets an emoji's look.
const plainLines = (folded: string) =>
  folded
    .replaceAll(/[\uFE0E\uFE0F\u20E3]/gu, '')
    .replaceAll(/\s+/gu, (run) => (/[\n\r]/u.test(run) ? '\n' : ' '))
    .replaceAll(/&(?:AMP|LT|GT|QUOT|APOS|#39);/g, (entity) => ENTITIES[entity] ?? "'")
    .replaceAll(/['\p{Pi}\p{Pf}\u201A\u201E]/gu, plainQuote)
// What follows an apostrophe tells it from a quotation mark, and may be what changed (`d'` as `d'or`),
// so two texts are compared with both as the same.
const asQuotes = (text: string) => text.replaceAll("'", '"')
const asQuote = (char: string | undefined) => (char === "'" ? '"' : char)
// How many characters `text` has in common with `other` from `from` on. It stops at the first that
// differs, as a long text is compared after each label that it may have.
const sharedQuoted = (text: string, from: number, other: string): number => {
  let length = 0
  while (length < other.length && asQuote(text[from + length]) === asQuote(other[length])) {
    length += 1
  }
  return length
}
const startsQuoted = (text: string, prefix: string): boolean =>
  text.startsWith(prefix) ||
  (text.length >= prefix.length && sharedQuoted(text, 0, prefix) === prefix.length)
const MARK_OR_SPACE = new Set('*_~=` ')
const MAX_UNMARKED = 64
// The same but for marks and spaces, which are all that a wrapper adds to a text, bounded so
// repeated label separators cannot amplify scans over long bodies or mark runs.
const startsUnmarked = (text: string, prefix: string): boolean => {
  let [at, from] = [0, 0]
  for (let steps = 0; from < prefix.length && steps < MAX_UNMARKED; steps += 1) {
    if (MARK_OR_SPACE.has(prefix[from])) {
      from += 1
    } else if (MARK_OR_SPACE.has(text[at])) {
      at += 1
    } else if (asQuote(text[at]) === asQuote(prefix[from])) {
      at += 1
      from += 1
    } else {
      return false
    }
  }
  return true
}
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
// A run of marks with the characters before and after it (before it, also a colon and space that a
// label ends in), or an escaped mark, which is as it is.
const MARK_RUN =
  /\\[\p{P}\p{S}]|(?=[`*_~=])(?<=([\p{L}\p{N}]\p{M}*|\S|[:\uFF1A] |))(`+|\*+|_+|~+|=+)(?=(\S?))/gu
const TICKS = /`+/gu
// Where the last run of so many backticks starts, or a negative number.
type LastTick = (size: number) => number
const lastTickOf = (text: string): LastTick => {
  let last: Map<number, number> | undefined
  return (size) => {
    last ??= new Map(Array.from(text.matchAll(/`+/gu), (run) => [run[0].length, run.index]))
    return last.get(size) ?? -1
  }
}
// Where the code span ends that `size` backticks before `from` open, or 0.
const codeEnd = (text: string, from: number, size: number): number => {
  TICKS.lastIndex = from
  let run = TICKS.exec(text)
  while (run && run[0].length !== size) {
    run = TICKS.exec(text)
  }
  return TICKS.lastIndex
}
// Whether an odd number of quotation marks is before a place, and of escaped ones (`\"`): a text that
// escapes them has a pair of those, and one on its own opens no quote for the others to close.
type Quoted = readonly [plain: boolean, escaped: boolean]
interface Opener {
  readonly mark: string
  readonly at: number
  readonly quoted: Quoted
  size: number
}
// The last of the `open` marks that a run of `size` closes, without those after it, which close
// nothing: one as long, or else (unless `exact`) a shorter one, or a part of one longer than `part`.
// Only so far back, as each mark of a long text may close none of the many before it.
const MAX_OPEN = 64
const openerFor = (
  open: Opener[],
  mark: string,
  size: number,
  exact: boolean,
  part = Infinity
): Opener | undefined => {
  const last = open.slice(-MAX_OPEN)
  let index = last.findLastIndex((each) => each.mark === mark && each.size === size)
  if (index === -1 && !exact) {
    index = last.findLastIndex(
      (each) => each.mark === mark && (each.size < size || each.size > part)
    )
  }
  if (index !== -1) {
    open.length -= last.length - index - 1
  }
  return last[index]
}
// Whether a run of marks may close or open others, by the characters before and after it, and whether
// it is inside text of a script without spaces, where it goes only with a run as long. Marks between
// spaces (`2 * 3`), or inside a word (`MY_LABEL`, `2*3`), open and close nothing.
const flanksOf = (
  mark: string,
  prev: string,
  next: string
): { closes: boolean; opens: boolean; isLoose: boolean } => {
  const isTouched = prev !== '' && WORD_CHAR.test(next)
  const isLoose = isTouched && mark !== '_' && SPACELESS.test(prev + next)
  return {
    closes: prev !== '' && (isLoose ? !/\p{Ps}/u.test(prev) : !isTouched),
    opens: next !== '' && (isLoose || !WORD_CHAR.test(prev)),
    isLoose,
  }
}
// `~~` and `==` go in pairs: four are two marks that open or close one after the other.
const isPaired = (mark: string): boolean => mark === '~' || mark === '='
// Closes what a run of `size` marks can, and gives how many of them are left. Stops where the marks
// that the text starts with are closed but for `rest` of them, by `used` marks.
const closeMarks = (
  open: Opener[],
  mark: string,
  size: number,
  exact: boolean,
  rest: number,
  part: number,
  steps?: number[]
): { left: number; used: number } => {
  let left = size
  while (left > 0) {
    const opener = openerFor(open, mark, isPaired(mark) ? Math.min(left, 2) : left, exact, part)
    if (!opener) {
      break
    }
    const used = Math.min(left, opener.size)
    left -= used
    opener.size -= used
    steps?.push(used)
    if (opener.at === 0 && opener.size <= rest) {
      return { left, used }
    }
    if (opener.size === 0) {
      open.pop()
    }
  }
  return { left, used: 0 }
}
// What `quoted` is at `to`, where it is `quoted` at `from`. A mark right after a digit closes a quote or
// is an inch sign, as in `15"` or `15\"`, but opens none.
const quotedAt = (text: string, from: number, to: number, quoted: Quoted): Quoted => {
  let plain = quoted[0]
  let escaped = quoted[1]
  let isEscape = false
  for (let at = from; at < to; at += 1) {
    const char = text[at]
    if (char === '"') {
      const before = at - (isEscape ? 1 : 0)
      const isInch = DIGIT.test(lastChar(text.slice(Math.max(0, before - 2), before)))
      if (isEscape) {
        escaped = !escaped && !isInch
      } else {
        plain = !plain && !isInch
      }
    }
    isEscape = char === '\\' && !isEscape
  }
  return plain === quoted[0] && escaped === quoted[1] ? quoted : [plain, escaped]
}
// Where the run of `mark` that goes up to `end` starts.
const runStart = (text: string, mark: string, end: number): number => {
  let start = end
  while (text[start - 1] === mark) {
    start -= 1
  }
  return start
}
const MARK_START = /^[*_~=`]/u
// The inline Markdown marks that `text` opens and doesn't close. With `rest`, only up to where the
// marks it starts with are closed but for `rest` of them, at `end`, by `used` marks. Without it, the
// text is what comes before a task's own, and `lastTick` tells of a code span that ends further on.
const scanMarks = (
  text: string,
  rest = -1,
  part = 2,
  lastTick = lastTickOf(text)
): { open: Opener[]; end: number; used: number } => {
  const open: Opener[] = []
  if (rest !== -1 && !MARK_START.test(text)) {
    return { open, end: 0, used: 0 }
  }
  let quoted: Quoted = [false, false]
  let quotesTo = 0
  MARK_RUN.lastIndex = 0
  for (let match = MARK_RUN.exec(text); match !== null; match = MARK_RUN.exec(text)) {
    const [, before = '', run, next = ''] = match
    const { index } = match
    if (rest !== -1 && index > 0 && open.length === 0) {
      break
    }
    if (!run) {
      continue
    }
    const mark = run[0]
    let size = run.length
    if (mark === '`') {
      const isCode = lastTick(size) > index
      const end = isCode ? codeEnd(text, index + size, size) : 0
      if (rest !== -1 && index === 0) {
        return { open, end, used: 0 }
      }
      if (end !== 0) {
        MARK_RUN.lastIndex = end
        quoted = quotedAt(text, quotesTo, index, quoted)
        quotesTo = end
      } else if (isCode) {
        open.push({ mark, size, at: index, quoted })
        break
      }
      continue
    }
    if (isPaired(mark) && size % 2 !== 0) {
      continue
    }
    quoted = quotedAt(text, quotesTo, index, quoted)
    quotesTo = index
    // A label may end in a colon and space inside its marks: `**TODO: ** `.
    const prev = before.endsWith(' ') && (rest !== -1 || next !== '') ? '' : before
    const { closes, opens, isLoose } = flanksOf(mark, prev, next)
    // A quotation mark right before the run may open a quote, where one in it would have closed:
    // `買"*最終*"`, not `*"最終"*`.
    const matchSize = isPaired(mark) ? Math.min(size, 2) : size
    const opener =
      isLoose && prev === '"'
        ? open.slice(-MAX_OPEN).findLast((each) => each.mark === mark && each.size === matchSize)
        : undefined
    // It goes with those of its own kind, escaped or not.
    const kind = opener === undefined ? 0 : (index - 1 - runStart(text, '\\', index - 1)) % 2
    if (closes && (opener === undefined || opener.quoted[kind] === quoted[kind])) {
      const { left, used } = closeMarks(open, mark, size, isLoose, rest, part)
      if (used > 0) {
        // Marks left over close nothing: `**buy milk***`.
        return { open, end: left === 0 ? index + size : 0, used }
      }
      size = left
    }
    if (opens) {
      const step = isPaired(mark) ? 2 : size
      for (let at = index; size > 0; at += step, size -= step) {
        open.push({ mark, size: step, at, quoted })
      }
    }
  }
  return { open, end: 0, used: 0 }
}
// A code span at the start of a text (between runs of as many backticks, with maybe a space at
// either end that isn't shown).
const CODE = /^(`+)(?!`) ?(\S|\S.*?\S) ?(?<!`)\1(?!`)/u
// Marks of one kind that may wrap a task with a stray mark of that kind.
const STRAY_OPEN = /^(([*_]|~~|==)\2*)(?=[^\s*_~=])/u
// Where the first task of a text ends: with the text, or before the line of the next checkbox
// (bulleted or bare, maybe in a blockquote, or after an empty bullet/blockquote line). One within a
// line is text: `sort [x] first`.
const NEXT_BOX = /\[[ X\p{P}\p{Sm}]\](?=\s|$)/gu
const taskEnd = (lines: string): number => {
  NEXT_BOX.lastIndex = 0
  for (let match = NEXT_BOX.exec(lines); match !== null; match = NEXT_BOX.exec(lines)) {
    let at = match.index
    // A bullet on the same line right before the checkbox (`- [ ]`, `> - [ ]`), never crossing `\n`.
    if (at >= 2 && lines[at - 1] === ' ' && /[-*+]/u.test(lines[at - 2])) {
      at -= 2
    }
    let end = -1
    while (at > 0 && /[ \n>]/u.test(lines[at - 1])) {
      at -= 1
      if (lines[at] === '\n') {
        end = at
        // An empty bullet line right before it (`\n-\n[ ]`, `\n> -\n[ ]`), only on its own line.
        if (at >= 2 && /[-*+]/u.test(lines[at - 1])) {
          let back = at - 1
          while (back > 0 && /[ >]/u.test(lines[back - 1])) {
            back -= 1
          }
          if (back > 0 && lines[back - 1] === '\n') {
            at = back
          }
        }
      }
    }
    if (end !== -1) {
      return end
    }
  }
  return /[ \n]$/u.test(lines) ? lines.length - 1 : lines.length
}
// What `strayWrapper` needs to know of the text it compares with, looked up once for all its calls.
interface StrayOther {
  readonly text: string
  readonly end: () => number
  readonly quoted: () => string
  // Whether its first task opens such a mark and doesn't close it, of that size if one is given.
  readonly hasOpen: (mark: string, size?: number) => boolean
}
const strayOtherOf = (lines: string): StrayOther => {
  const text = onOneLine(lines)
  let end: number | undefined
  let quoted: string | undefined
  let open: Opener[] | undefined
  const endOf = () => (end ??= taskEnd(lines))
  return {
    text,
    end: endOf,
    quoted: () => (quoted ??= asQuotes(text.slice(0, endOf()))),
    hasOpen: (mark, size) => {
      open ??= scanMarks(text.slice(0, endOf())).open
      return open.some(
        (each) => each.mark === mark && (size === undefined || isPaired(mark) || each.size === size)
      )
    },
  }
}
// Shared per-`isLabeled` scan cache so unclosed full-run openers and task-end positions are not
// re-scanned across repeated label separators.
interface WrapCache {
  readonly end: () => number
  readonly scan: (text: string, rest: number, part: number) => { end: number; used: number }
}
// The wrapper of a task that has a stray mark of the same kind, by what `other` tells of its text:
// it is closed right after what the two have in common (`*buy *milk* soon`), or at the end of the
// task (`_rename _id column_`) where `other` has a stray mark or marks at its own end.
const strayWrapper = (
  lines: string,
  text: string,
  other: StrayOther,
  textEnd?: () => number
): { end: number; used: number } => {
  const marks = STRAY_OPEN.exec(text)?.[1] ?? ''
  const used = marks.length
  if (used === 0) {
    return { end: 0, used }
  }
  const [mark] = marks
  const at = used + sharedQuoted(text, used, other.text)
  // The task may end in such marks of its own: `==check a====`.
  const before = lastChar(text.slice(used, runStart(text, mark, at)))
  const after = firstChar(text.slice(at + used))
  if (
    at > used &&
    text.startsWith(marks, at) &&
    after !== mark &&
    !/[\s\\]/u.test(before) &&
    flanksOf(mark, before, after).closes
  ) {
    return { end: at + used, used }
  }
  const end = textEnd ? textEnd() : taskEnd(lines)
  const start = runStart(text, mark, end)
  const own = end - start - used
  if (own < 0 || /[\s\\]/u.test(text[start - 1])) {
    return { end: 0, used }
  }
  const isClosed =
    own === 0
      ? other.hasOpen(mark, used) ||
        // Or one of another size, where the whole of the other task starts it or follows a label
        // inside it: `*fix src/**/x.ts glob*`, `**TODO:*****.ts files**`.
        (other.hasOpen(mark) &&
          start - used >= other.quoted().length &&
          hasOtherTask(asQuotes(text.slice(used, start)), other.quoted()))
      : own === other.end() - runStart(other.text, mark, other.end())
  return { end: isClosed ? end : 0, used }
}
// Where the marks that `text` starts with are closed, and how many of them go together. A mark that
// may be the text's own is only read as a wrapper of what `other` starts with.
const wrapperOf = (
  lines: string,
  other: StrayOther,
  cache?: WrapCache
): { end: number; used: number } => {
  const text = onOneLine(lines)
  const scan = cache
    ? cache.scan
    : (value: string, rest: number, part: number) => scanMarks(value, rest, part)
  const part = scan(text, Infinity, 2)
  // A `**` may also be two marks with an end each: `**buy* milk*`.
  const found = part.end === 0 && /^(?:\*\*|__)/u.test(text) ? scan(text, 0, 1) : part
  return found.end === 0 ? strayWrapper(lines, text, other, cache?.end) : found
}
// Task text without the wrappers it starts with: up to four emphasis/strike layers, then an
// innermost code span (Markdown syntax inside a code span is literal and not unwrapped). Marks that
// are all there is, as in `***` or `__]__`, are no wrapper. The text has its line breaks.
const unwrapTask = (text: string, other: StrayOther, cache?: WrapCache): string => {
  let current = text
  for (let depth = 0; depth < 4 && /^[*_~=]/u.test(current); depth += 1) {
    const { end, used } = wrapperOf(current, other, depth === 0 ? cache : undefined)
    const bare = current.slice(used, Math.max(used, end - used)) + current.slice(end)
    if (end === 0 || !hasContent(bare)) {
      break
    }
    current = bare
  }
  const code = CODE.exec(onOneLine(current))
  if (!code || (code[2].match(/`+/g) ?? []).some((run) => run.length === code[1].length)) {
    return current
  }
  const start = code[0].indexOf(code[2], code[1].length)
  const bare = current.slice(start, start + code[2].length) + current.slice(code[0].length)
  return hasContent(bare) ? bare : current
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
// What ends a short label prefix before a task's text (`TODO: `, `(urgent) `, `待辦：`, `**TODO:**`),
// but for the marks after it.
const LABEL_SEP = /[ :\uFF1A\p{Pe}]/gu
const MARKS = /^[~*_`=]*/u
// Characters that continue a word or multi-code-point visual unit: letters, marks, digits, `_`
// (unless an open `_` emphasis may close after the word), emoji ZWJ, skin-tone modifiers, and the
// second half of a flag.
const WORD_TAIL = /^\p{Pc}*[\p{L}\p{M}\p{N}]/u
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
const closesAll = (open: Opener[], run: string, part = Infinity): boolean =>
  closeMarks(open, run[0], run.length, run.startsWith('`'), -1, part).left === 0
const closesUnderscore = (before: string, tail: string, lastTick: LastTick): boolean => {
  const run = /^_+/u.exec(tail)?.[0]
  return run !== undefined && closesAll(scanMarks(before, -1, 2, lastTick).open, run, 2)
}
const matchesAtStart = (
  body: string,
  rest: string,
  prefix: string,
  lastTick: LastTick
): boolean => {
  if (!startsQuoted(rest, body)) {
    return false
  }
  const tail = rest.slice(body.length)
  const code = tail.codePointAt(0)
  return (
    code === undefined ||
    !(
      WORD_TAIL.test(tail) ||
      (/^\p{Pc}/u.test(tail) && !closesUnderscore(prefix + body, tail, lastTick)) ||
      code === 0x20_0d ||
      isSkinTone(code) ||
      (isRegional(code) && hasHalfFlag(body))
    )
  )
}
// A label is short, unless it ends in a delimiter (`:`, or a dash, pipe, arrow, bullet, check mark or
// emoji set off by a space, as ` — `, ` | `, ` => `), is only wrapped or bracketed parts
// (`[ABC-1](...)`, `**P1** (waiting…)`), or is a date/time range, optionally after one leading word.
const MAX_LABEL = 24
const MAX_MARKED_LABEL = 256
const LABEL_END =
  /(?:[:\uFF1A]| (?:[~=]*[\p{Pd}|\u00A6>\u2190-\u21FF\u2500-\u27BF\u27F0-\u27FF\u2900-\u297F\u2B00-\u2BFF]+|[\p{ExtPict}\p{RI}][\p{ExtPict}\p{RI}\p{EMod}\u200D]*)) ?$/u
// What a label may have before it that wraps nothing: escaped marks, a bullet, any other symbol, and
// tags with no space after them.
const LABEL_LEAD = /^(?:\\[\p{P}\p{S}]|[*_~=<](?= )|[^\p{L}\p{N}\p{Ps}*_~`=<])+/u
const TAG = /^<[A-Z][\w:.-]*(?:\/|( [^<>]*)|)>(?=[*\\"@#]|[^\s\p{Po}\p{Pe}\p{Pd}])/u
// Attributes that a tag may have with no value. Any other word makes it a label in angle brackets, as
// the date in `<Due 27 December 2026>`.
const TAG_FLAGS = new Set([
  'AUTOPLAY',
  'CHECKED',
  'CONTROLS',
  'DISABLED',
  'HIDDEN',
  'LOOP',
  'MULTIPLE',
  'MUTED',
  'OPEN',
  'READONLY',
  'REQUIRED',
  'REVERSED',
  'SELECTED',
])
// How long the tag is that `text` starts with, if any.
const tagLength = (text: string): number => {
  const [tag = '', attributes = ''] = TAG.exec(text) ?? []
  const body = attributes.replace(/ ?\/$/u, '')
  return body.includes('=') || body.split(' ').every((word) => word === '' || TAG_FLAGS.has(word))
    ? tag.length
    : 0
}
const labelStart = (text: string): number => {
  let start = 0
  for (;;) {
    const rest = text.slice(start)
    const length = LABEL_LEAD.exec(rest)?.[0].length ?? tagLength(rest)
    if (length === 0) {
      return start
    }
    start += length
  }
}
// One word before such parts or a date: `TODO: [ABC-1](...)`, `Due 27 December 2026, 10:00`.
const FIRST_WORD = /^[\p{L}\p{N}](?:\\[\p{P}\p{S}]|[^\s\p{Ps}*_~`=<])*[^\p{L}\p{N}\p{Ps}*_~`=<\\]*/u
const IN_WORD = /(?<=[\p{L}\p{N}]\p{M}*)_+(?=[\p{L}\p{N}])/gu
const MAX_DATE = 40
// Month names and abbreviations across English, German, French, Spanish, Italian, Portuguese,
// Dutch, and Nordic languages (input is already upper-cased by `letters`).
const MONTH =
  /^(?:J[AÄ]N(?:[NUV]\p{L}*|EIRO|)|ENE(?:RO|)|GEN(?:N\p{L}*|)|F[EÉ][BV](?:[BR]\p{L}*|ER\p{L}*|)|M[AÄ]R(?:CH|TS|[SZ]O?|[CÇ]O|)|MR[TZ]|MAART|MA[IJY]O?|MEI|MAG(?:G\p{L}*|)|A[BPV]R(?:I\p{L}*|)|JU(?:[LN](?:[EIY]|[IH]O|)|IN|IL(?:L\p{L}*|))|GIU(?:G\p{L}*|)|LUG(?:L\p{L}*|)|AUG(?:U\p{L}*|)|AGO(?:S\p{L}*|)|AO[UÛ]T?|(?:SEPT?|SETT?|NOV|D(?:[EÉ]C|EZ|ES|IC))(?:I?EM\p{L}*|)|O(?:[CKT]T|UT)(?:[OU]B\p{L}*|))(?=[.,]* )/u
// Months that are also English words. With another word right after them, or after a number, and no
// year between, unless it is short or a word for a time, they are no date: `5 may items 10:00`, not
// `5 May around 10:00`.
const MONTH_WORD = /^(?:MAY|MARCH|SET|OUT) (?!(?:19|20)\d\d )(\p{Nd}+(?:\p{L}{1,2}|) |)(\p{L}+)/u
// A comma, a period or a range sets a date off from any word but one for what the days would count, and
// `or`: `may 5, items 10:00`, not `May 5, London 10:00`.
const MONTH_AMBIGUOUS = /^(?:MAY|MARCH|SET|OUT)(?=[.,]* )/u
const BIG_NUM_WORD = /^(?!(?:19|20)\d\d[.,]? )\p{Nd}{3,}(?:[\p{Pd}/]\p{Nd}+|)[.,]? (\p{L}+)/u
const COUNTED = /^[.,]? (OR|PEOPLE|\p{L}*[^AIOUS\P{L}]S)(?=[.,]? )/u
const TIME_WORDS = new Set([
  'FROM',
  'UNTIL',
  'TILL',
  'SINCE',
  'BEFORE',
  'AFTER',
  'AROUND',
  'ABOUT',
  'APPROX',
  'APPROXIMATELY',
  'ROUGHLY',
  'BETWEEN',
  'STARTING',
  'ENDING',
  'CIRCA',
  'ALLE',
  'DALLE',
  'DESDE',
  'ÀS',
  'ANTES',
  'APÓS',
  'VERS',
  'VERSO',
  'MORNING',
  'EVENING',
  'WEEK',
  'WEEKEND',
  'TUES',
  'WEDS',
  'THUR',
  'THURS',
])
const isTimeWord = (word: string): boolean =>
  TIME_WORDS.has(word) || /(?:DAY|NOON|(?<!K)NIGHT)$/u.test(word)
// Those that no language puts before the day: `set 20 at 10:00`.
const DAY_FIRST = /^(?:SET|OUT|AGO|GEN|LUG|MAG|DES)[., ]/u
// What may be before the month: `27 de mayo`, `Deadline of December 27`.
const DAY_PREP = /^(?:OF|D[EI]) /u
const DATE_NUM =
  /^[~=<]?\p{Nd}+(?:[:./-]\p{Nd}|[年月년월]|, (?:19|20)\d\d(?!\p{Nd})| \p{L}+ (?:19|20)\d\d[^\p{L}\p{N}])/u
// The day before or after a month's name, and what may put it in a range: `27-28 May`,
// `December 27 and 28`.
const DAY = /^\p{Nd}{1,2}(?:\p{L}{1,2}|\.|)/u
const DAY_JOIN = /^(?: ?[\p{Pd}/&] ?| (?:AND|UND|ET?|Y|OG|EN|TO|BIS|A) )/u
const DAY_END = /^[.,]? /u
// Where the range of days or the day that `text` starts with may end.
const dayEnds = (text: string): number[] => {
  const day = DAY.exec(text)?.[0].length ?? 0
  const join = DAY_JOIN.exec(text.slice(day))?.[0].length ?? 0
  const last = join === 0 ? 0 : (DAY.exec(text.slice(day + join))?.[0].length ?? 0)
  const ends = last === 0 ? [day] : [day + join + last, day]
  return day === 0 ? [] : ends.filter((end) => DAY_END.test(text.slice(end)))
}
// Nor is `may 5 or 10:00`.
const isProseWord = (word: string, hasNum: boolean): boolean =>
  word.length > 3 ? !isTimeWord(word) : hasNum && word === 'OR'
// The only short words that count right after a month with its day before it, where most others are
// acronyms: `5 may pts 10:00`, not `5 May, NHS 10:00`.
const SHORT_COUNTED = /^(?:OR|PTS|IDS|LBS|PRS)$/u
const isCounted = (after: string, isAfterMonth = false): boolean => {
  const word = COUNTED.exec(after)?.[1]
  return (
    word !== undefined &&
    !isTimeWord(word) &&
    (!isAfterMonth || word.length > 3 || SHORT_COUNTED.test(word))
  )
}
// The word after a day or a range of days: `5-6 knight`, `5, knight`.
const DAY_WORD = /^[.,]? (\p{L}+)/u
const isNoMonth = (text: string, hasDay: boolean): boolean => {
  // A period after a month before its day only shortens it: `may. 5 knight` is as `may 5 knight`, and
  // `May. 5, London` as `May 5, London`.
  const [, number = '', word = ''] =
    MONTH_WORD.exec(hasDay ? text : text.replace(/^(\p{L}+)\. /u, '$1 ')) ?? []
  if (isProseWord(word, number !== '')) {
    return true
  }
  const head = MONTH_AMBIGUOUS.exec(text)?.[0]
  if (head === undefined) {
    return false
  }
  const tail = text.slice(head.length)
  const after = tail.replace(DAY_END, '')
  const bigWord = BIG_NUM_WORD.exec(after)?.[1]
  if (bigWord !== undefined && isProseWord(bigWord, true)) {
    return true
  }
  const [end = 0] = dayEnds(after)
  if (end === 0) {
    return isCounted(tail, true)
  }
  const rest = after.slice(end)
  // A comma right after the month allows only a time or time word after the day(s): `May, 5 10:00` and
  // `May, 5-6 around 10:00`, not `may, 5-6 knight`.
  return (
    isCounted(rest) ||
    (!hasDay && tail.startsWith(',') && isProseWord(DAY_WORD.exec(rest)?.[1] ?? '', true))
  )
}
// What may follow the day and month: a number or bracket, with a word before it at most, or a year
// that ends the date, maybe after a weekday: `27 December (Sunday), 2026`.
const TIME_TAIL = /^(?:[.,]? \p{L}+|)[.,]? [\p{Nd}\p{Ps}\p{Pd}@]/u
const YEAR_TAIL = /^[.,]*(?: \p{L}{1,3}| \(\p{L}+\.?\),?|(?<=,) \p{L}+\.?,|) (?:19|20)\d\d$/u
const DATE_END =
  /\p{Nd}(?:[:/]\p{Nd}{2}(?: [AP]M)?|[./-]\p{Nd}+[./-]\p{Nd}{2,4}|\p{Nd}{3}[./-]\p{Nd}+[./-]\p{Nd})$/u
// A date or time that is all digits (`27.12.`, `2026年`), or was cut from its month (`December 27,
// 2026, 10:00`), or has a word before a year (`27 December 2026, 10:00`), or one with a month name.
const isDate = (part: string): boolean => {
  if (part.length >= MAX_DATE) {
    return false
  }
  const isTimed = DATE_END.test(part)
  if (isTimed && DATE_NUM.test(part)) {
    return true
  }
  const start = part.replace(/^[~=<]/u, '')
  const [days = 0] = dayEnds(start)
  const afterDays = start.slice(days).trimStart()
  const [prep = ''] = DAY_PREP.exec(afterDays) ?? []
  const text = afterDays.slice(prep.length)
  const month = MONTH.exec(text)?.[0]
  if (
    month === undefined ||
    // After `de` or `di`, it is no English word: `5 de set sexta 10:00`.
    (!prep.startsWith('D') && isNoMonth(text, days > 0)) ||
    (days === 0 && DAY_FIRST.test(text))
  ) {
    return false
  }
  const tail = text.slice(month.length)
  const after = tail.replace(DAY_END, '')
  const tails = days === 0 ? dayEnds(after).map((end) => after.slice(end)) : [tail]
  return tails.some((each) => (isTimed ? TIME_TAIL : YEAR_TAIL).test(each))
}
// A bracket, or what is code, escaped or part of a smiley, where brackets open and close nothing.
const BRACKET = /\\[\p{P}\p{S}]|`+|(?<= )[:;]-?[()]|[\p{Ps}\p{Pe}<>]/gu
const PART_SEP = /^[^\p{L}\p{N}\p{Ps}\p{Pe}*_~`=<]+/u
// Marks that are closed after a space: `**TODO: **`, `**[ABC-1](...) **`.
const SPACED = /^(([*_]|~~|==)\2*)(?=[^\s*_~=]).*?(?<=[:\uFF1A\p{Pe}]) \1(?= |$)/u
// Where the mark or bracket that `text` starts with is closed, or 0. One bracket may follow another
// at once in a Markdown link (`[ABC-1](...)`, `[ABC-1][1]`).
const partEnd = (text: string, allowTail = true): number => {
  if (!/^[\p{Ps}<]/u.test(text)) {
    // A `**` may also be two marks with an end each: `**Waiting* for legal*`.
    const markEnd = scanMarks(text, 0).end || scanMarks(text, 0, 1).end
    if (markEnd !== 0) {
      return markEnd
    }
    // A label may end in a space after a colon, or after brackets with no words beside them.
    const [spaced, mark] = SPACED.exec(text) ?? ['', '']
    const inner = spaced.slice(mark.length, -mark.length - 1)
    return /[:\uFF1A]$/u.test(inner) || isParts(inner) ? spaced.length : 0
  }
  // The code of a closing bracket is one or two after its opening one's.
  const open = firstChar(text)
  const close = String.fromCodePoint(
    Number(text.codePointAt(0)) + (/^[[{<\uFF3B\uFF5B]/u.test(text) ? 2 : 1)
  )
  const lastTick = lastTickOf(text)
  let depth = 0
  BRACKET.lastIndex = 0
  do {
    const token = BRACKET.exec(text)
    if (!token) {
      // The last one closes it, though it looks like a smiley: `(waiting :)`.
      return depth === 1 && close === ')' && / [:;]-?\)$/u.test(text) ? text.length : 0
    }
    const [value] = token
    if (value.startsWith('`') && lastTick(value.length) > token.index) {
      BRACKET.lastIndex = codeEnd(text, BRACKET.lastIndex, value.length)
    }
    depth += Number(value === open) - Number(value === close)
  } while (depth > 0)
  const end = BRACKET.lastIndex
  if (allowTail && text.startsWith('[') && /^[[(]/u.test(text.slice(end))) {
    const tail = partEnd(text.slice(end), false)
    return tail === 0 ? 0 : end + tail
  }
  return end
}
// What follows such parts at the start of `text`, with no words between them.
const afterParts = (text: string): string => {
  let rest = text
  for (;;) {
    const end = partEnd(rest)
    const after = rest.slice(end).replace(PART_SEP, '')
    if (end === 0 || (after !== '' && after.length === rest.length - end)) {
      return rest
    }
    rest = after
  }
}
function isParts(text: string): boolean {
  return text !== '' && afterParts(text) === ''
}
const isDateOrRange = (text: string): boolean =>
  isDate(text) || text.split(/ \p{Pd} /u).every((each) => isDate(each))
// `bare` is the label without what it has before it that wraps nothing.
const isLongLabel = (label: string, bare?: string): boolean => {
  if (LABEL_END.test(label) && !hasHalfFlag(label.trimEnd())) {
    return true
  }
  const trimmed = (bare ?? label.slice(labelStart(label))).trimEnd()
  if (trimmed === '' || trimmed.length > 2 * MAX_MARKED_LABEL) {
    return false
  }
  const rest = afterParts(trimmed)
  if (rest === '' || isDateOrRange(rest)) {
    return true
  }
  const afterWord = rest.replaceAll(IN_WORD, '').replace(FIRST_WORD, '')
  if (afterWord === '' || afterWord === rest) {
    return false
  }
  // After such parts, one more word is prose unless a date follows: `(urgent) Due 27 May 2026`.
  const tail = rest === trimmed ? afterParts(afterWord) : afterWord
  return tail === '' || isDateOrRange(tail)
}
// Whether `inner` starts with `otherTask` (`fix src/**/x.ts glob`), or ends with it right after a
// label and any marks between the two. Those are skipped one by one: a long run of marks further
// back is not read again and again.
function hasOtherTask(inner: string, otherTask: string): boolean {
  if (inner.startsWith(otherTask)) {
    return true
  }
  let end = inner.endsWith(otherTask) ? inner.length - otherTask.length : 0
  while (end > 0 && MARK_START.test(inner[end - 1])) {
    end -= 1
  }
  const bare = inner.slice(0, end)
  return /[ :\uFF1A\p{Pe}]$/u.test(bare) && (bare.length <= MAX_LABEL || isLongLabel(bare))
}
const HOUR = /(?:^|[^\p{L}\p{N}]|\p{Nd}T)\p{Nd}+:$/u
// Prefix lengths of `marks` that close one or more marks opened in `before`.
const labelCloseSteps = (marks: string, before: string, lastTick: LastTick): number[] => {
  const { open } = scanMarks(before, -1, 2, lastTick)
  const steps: number[] = []
  let closed = 0
  for (const run of marks.match(/(.)\1*/gu) ?? []) {
    const used: number[] = []
    const { left } = closeMarks(open, run[0], run.length, run.startsWith('`'), -1, Infinity, used)
    for (const count of used) {
      closed += count
      steps.push(closed)
    }
    if (left > 0) {
      break
    }
  }
  return steps
}
const INLINE_WRAPPER = /^(?:\*{1,3}|~~|==|`+)$/u
// How many of the marks after a label may be tried as those that wrap the text, from the first one on.
// The label's own wrappers are closed first, so as many of those may be nested, with any number of
// stray marks before them. Each try reads to the text end.
const MAX_SPLITS = 8
// Whether `labeled` is a label with the whole of `body` after it: `Urgent: buy milk`. Text that is
// part of a word, follows the colon of a time (`15:30`, `2026-12-27T15:30`), sits deep inside
// prose, or has only marks before it (as from a mask) has no label. When `exact` is true, only
// marks may follow `body`. Both have their line breaks.
const isLabeled = (bodyLines: string, labeledLines: string, exact = false): boolean => {
  const [body, labeled] = [onOneLine(bodyLines), onOneLine(labeledLines)]
  const offset = leadOf(labeled).length
  const maxAt = Math.min(labeled.length - body.length, offset + MAX_MARKED_LABEL)
  if (maxAt <= offset) {
    return false
  }
  const bodyInfo = strayOtherOf(bodyLines)
  let labeledEnd: number | undefined
  const unclosed: readonly [Set<number>, Set<number>] = [new Set(), new Set()]
  const bodyMarks = MARKS.exec(body)?.[0] ?? ''
  const start = labelStart(labeled)
  // Where a bracket around both the label and the text ends: `(Due 27 December 2026: buy milk)`.
  const isBracketed = /^[\p{Ps}<]/u.test(labeled.slice(start))
  const around = isBracketed ? start + partEnd(labeled.slice(start)) : 0
  const innerStart = isBracketed ? start + 1 + labelStart(labeled.slice(start + 1)) : start
  const lastTick = lastTickOf(labeled)
  const scanAt = (shift: number, text: string, rest: number, part: number) => {
    const seen = unclosed[part - 1]
    if (seen.has(shift)) {
      return { end: 0, used: 0 }
    }
    const found = scanMarks(text, rest, part, (size) => lastTick(size) - shift)
    if (found.end === 0 && found.used === 0) {
      for (const { mark, at, size, quoted } of found.open) {
        const pos = shift + at
        if (!quoted[0] && !quoted[1] && labeled[pos - 1] !== mark && labeled[pos + size] !== mark) {
          seen.add(pos)
        }
      }
    }
    return found
  }
  const prefix = labeled.slice(offset, maxAt)
  LABEL_SEP.lastIndex = 0
  for (let match = LABEL_SEP.exec(prefix); match !== null; match = LABEL_SEP.exec(prefix)) {
    const label = prefix.slice(0, match.index + 1)
    const fullLabel = labeled.slice(0, offset + label.length)
    const rest = labeled.slice(offset + label.length)
    const from = around > fullLabel.length + body.length ? innerStart : start
    if (
      (label.length > MAX_LABEL && !isLongLabel(label, fullLabel.slice(from))) ||
      // A colon between numbers (`15:30`, `2026-12-27T15:30`, `15:**30**`) is a time or ratio.
      (match[0] === ':' && HOUR.test(label) && /^[~*_`=]* ?\p{Nd}/u.test(rest))
    ) {
      continue
    }
    // The marks that the text itself starts with are not between the two: `TODO: **==hot== milk**`,
    // unless all of `between` already closes the label (`**TODO:**`).
    const between = MARKS.exec(rest)?.[0] ?? ''
    const others = between.endsWith(bodyMarks)
      ? between.slice(0, between.length - bodyMarks.length)
      : between
    const stepsIn = (marks: string): number[] =>
      marks === '' ? [] : labelCloseSteps(marks, fullLabel.slice(0, -1), lastTick)
    const betweenSteps = stepsIn(between)
    const betweenClosed = betweenSteps.at(-1) ?? 0
    const marks = betweenClosed === between.length ? between : others
    const afterSep = rest.slice(marks.length)
    const steps = marks === between ? betweenSteps : stepsIn(marks)
    const closed = steps.at(-1) ?? 0
    const closes = marks !== '' && closed === marks.length
    const hardClose = closes && (marks.startsWith('`') || match[0] !== ' ')
    const splits = steps.filter((step) => step < marks.length)
    const wrapSplits = splits.slice(0, MAX_SPLITS)
    const matches = (candidate: string, openPrefix: string): boolean =>
      matchesAtStart(
        body,
        candidate,
        openPrefix,
        openPrefix === fullLabel && candidate === rest
          ? lastTick
          : lastTickOf(openPrefix + candidate)
      ) && !(exact && hasContent(candidate.slice(body.length)))
    // Whether the text is there without its wrapper, after `skipped` marks that end the label.
    const isWrapped = (skipped: number): boolean => {
      const shift = fullLabel.length + skipped
      const wrapped = labeledLines.slice(shift)
      const bare = unwrapTask(wrapped, bodyInfo, {
        end: () =>
          (labeledEnd ??= taskEnd(labeledLines)) > shift ? labeledEnd - shift : taskEnd(wrapped),
        scan: (text, value, part) => scanAt(shift, text, value, part),
      })
      return bare !== wrapped && matches(onOneLine(bare), fullLabel + rest.slice(0, skipped))
    }
    // Whether the marks after those `skipped` ones wrap text of a script without spaces that goes on
    // at once: `**買牛奶**吧`.
    const isInline = (skipped: number): boolean => {
      const wrap = marks.slice(skipped)
      const end = body.length + wrap.length
      return (
        INLINE_WRAPPER.test(wrap) &&
        afterSep.startsWith(wrap, body.length) &&
        afterSep[end] !== wrap[0] &&
        SPACELESS.test(firstChar(afterSep.slice(end))) &&
        matches(afterSep, skipped === 0 ? fullLabel : `${fullLabel}${marks.slice(0, skipped)} `)
      )
    }
    if (
      matches(rest, fullLabel) ||
      (closes
        ? matches(afterSep, `${fullLabel}${marks} `) ||
          // The text's own marks may seem to close a stray one: `*.ts **P1:***buy* milk`.
          (others !== marks &&
            (stepsIn(others).at(-1) ?? 0) === others.length &&
            matches(rest.slice(others.length), `${fullLabel}${others} `))
        : isInline(0) || splits.some((step) => isInline(step))) ||
      // Last, as only these read the text to its end. The first marks may end the label, and the others
      // wrap the text: `**TODO:****buy milk**`, `*.ts **P1:****buy milk**`, `_id **P1:**_buy milk_`.
      (MARK_START.test(rest) &&
        startsUnmarked(rest.slice(between.length), body) &&
        ((!hardClose && isWrapped(0)) || wrapSplits.some((step) => isWrapped(step))))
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
const isCut = (before: string, after: string, inTask = false): boolean => {
  const [was, now] = [asQuotes(onOneLine(before)), asQuotes(onOneLine(after))]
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
    (length === 1 && isLabeled(after.trimEnd(), before, true))
  )
}
// A task's text as it is, and without its wrappers where it has any, with its line breaks.
const formsOf = (text: string, other: string): string[] => [
  ...new Set([text, unwrapTask(text, strayOtherOf(other))]),
]
// A mark that opens or closes a wrapper, quote, escape, or bracket, with text right after it. A `* ` is a bullet.
const BARE_OPENER = /^(?!\* $)(?:(?:[~*_`\p{Ps}\p{Pe}<"\\]|==)+.|!+\S)$/u
// Whether one text goes on where the other ends, not with more of the mark it ends in, and without
// letting a bare wrapper, quote, or bracket (`*`, `**`, `_`, `` ` ``, `(`, `<`, `"`) match unrelated text.
const goesOn = (short: string, long: string): boolean =>
  short.trim() !== '' &&
  asQuotes(long).startsWith(asQuotes(short)) &&
  long[short.length] !== short.at(-1) &&
  (hasContent(short) ||
    !hasContent(long) ||
    short.endsWith(' ') ||
    !BARE_OPENER.test(long.slice(0, short.length + 1)))
// Whether a start caret is kept where both texts are tasks, by what follows their checkboxes, or
// undefined where they are not. `lines` and `nextLines` are the two with their line breaks.
const keepTask = (
  before: string,
  after: string,
  lines: string,
  nextLines: string
): boolean | undefined => {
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
    (asQuotes(end).endsWith(asQuotes(left)) && lines[end.length - left.length - 1] === '\n')
  ) {
    return true
  }
  // Each form with each, as a wrapped text may get one more wrapper that shows its marks as they are.
  const [wasLines, nowLines] = [lines.slice(-was.length), nextLines.slice(-now.length)]
  const forms = formsOf(nowLines, wasLines)
  return formsOf(wasLines, nowLines).some((form) =>
    forms.some((other) => keepStart(form, other, true))
  )
}

// Whether a caret at the start of `was` still belongs at the start of `now`: the owner put
// more after it, cut it at either end, or changed it only further on. A mask that wraps the text
// again, or text that has one letter in common by chance, is none of these. For the texts of two
// tasks, `inTask`, the checkbox before them is what the caret stays at, so the owner may also have
// put a label in between, and the texts have their line breaks.
function keepStart(was: string, now: string, inTask = false): boolean {
  if (
    isCut(was, now, inTask) ||
    (inTask &&
      was.length > 1 &&
      hasContent(was) &&
      isLabeled(was, now) &&
      contentOf(unitsOf(was)).length > 1)
  ) {
    return true
  }
  const [before, after] = [asQuotes(onOneLine(was)), asQuotes(onOneLine(now))]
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
    const [lines, nextLines] = [plainLines(foldedText), plainLines(foldedNext)]
    const [was, now] = [onOneLine(lines), onOneLine(nextLines)]
    if (was === '' || now === '') {
      return null
    }
    const [untickedWas, untickedNow] = [unticked(was), unticked(now)]
    return isCut(was, now) ||
      (keepTask(was, now, lines, nextLines) ??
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

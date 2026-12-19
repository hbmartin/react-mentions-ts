/**
 * The control shows the plain text with line breaks held its own way: a textarea holds `\r\n`
 * and `\r` as `\n`, and a single-line input drops them. Where the text has such line breaks,
 * offsets in the control and in the text differ, so the caret, the selection and what the
 * control reports as typed are read and written through these.
 */

/**
 * Ranges of the text, `[start, end)`, that the caret never goes inside where one of their
 * ends shows at the same place: mentions edited as a whole.
 */
export type AtomicRanges = ReadonlyArray<readonly [start: number, end: number]>

/** Whether the control is a single-line input, also one from another window. */
export const isSingleLineControl = (element: Element | null | undefined): boolean =>
  element?.localName === 'input'

/** Whether the control holds some line break of the text otherwise than the text does. */
export const holdsHiddenLineBreaks = (text: string, singleLine: boolean): boolean =>
  singleLine ? /[\r\n]/.test(text) : text.includes('\r')

/** The text as the control holds it. */
export const toControlText = (text: string, singleLine: boolean): string => {
  if (!holdsHiddenLineBreaks(text, singleLine)) {
    return text
  }
  return singleLine ? text.replaceAll(/[\r\n]/g, '') : text.replaceAll(/\r\n?/g, '\n')
}

/** Where an offset in the text is in the control. */
export const toControlOffset = (text: string, offset: number, singleLine: boolean): number =>
  holdsHiddenLineBreaks(text, singleLine)
    ? toControlText(text.slice(0, offset), singleLine).length
    : offset

// Whether the character at `index` is one the control holds no character for: any line break
// in an input, the `\n` of a `\r\n` in a textarea.
const isHiddenAt = (text: string, index: number, singleLine: boolean): boolean => {
  const character = text[index]
  return singleLine
    ? character === '\r' || character === '\n'
    : character === '\n' && text[index - 1] === '\r'
}

/**
 * Consecutive parts of one text, each as the control holds it: a `\r\n` split between two
 * parts is one line break, held in the first.
 */
export const toControlParts = (
  parts: readonly string[],
  singleLine: boolean
): readonly string[] => {
  const text = parts.join('')
  if (!holdsHiddenLineBreaks(text, singleLine)) {
    return parts
  }
  let index = 0
  return parts.map((part) => {
    let held = ''
    for (const end = index + part.length; index < end; index += 1) {
      if (!isHiddenAt(text, index, singleLine)) {
        held += text[index] === '\r' ? '\n' : text[index]
      }
    }
    return held
  })
}

/**
 * Where an offset in the control is in the text. In a textarea that is one place, never
 * between `\r` and `\n`. In an input, line breaks the control dropped there come before it
 * (`'after'`) or after it (`'before'`), unless that puts it inside an atomic range one of
 * whose ends is among those places: then it is at that end.
 */
export const toTextOffset = (
  text: string,
  controlOffset: number,
  singleLine: boolean,
  bias: 'before' | 'after' = 'after',
  atomic: AtomicRanges = []
): number => {
  if (!holdsHiddenLineBreaks(text, singleLine)) {
    return controlOffset
  }
  // The places that show at the offset: from `first`, before the line breaks the control
  // holds no character for there, to `last`, after them.
  let first = 0
  let count = 0
  while (first < text.length && count < controlOffset) {
    if (!isHiddenAt(text, first, singleLine)) {
      count += 1
    }
    first += 1
  }
  let last = first
  while (last < text.length && isHiddenAt(text, last, singleLine)) {
    last += 1
  }
  if (!singleLine) {
    return last
  }

  const offset = bias === 'before' ? first : last
  const range = atomic.find(([start, end]) => start < offset && offset < end)
  if (range === undefined) {
    return offset
  }
  const ends = bias === 'before' ? range : [range[1], range[0]]
  return ends.find((end) => first <= end && end <= last) ?? offset
}

/**
 * A control selection in the text: a caret lands after line breaks the control dropped there;
 * a range keeps those at its end outside it. Neither goes inside an atomic range where one of
 * its ends shows at the same place.
 */
export const toTextRange = (
  text: string,
  start: number | null,
  end: number | null,
  singleLine: boolean,
  atomic: AtomicRanges = []
): [number | null, number | null] => [
  start === null ? null : toTextOffset(text, start, singleLine, 'after', atomic),
  end === null
    ? null
    : toTextOffset(text, end, singleLine, end === start ? 'after' : 'before', atomic),
]

interface SelectionChange {
  readonly selectionStartBefore: number
  readonly selectionEndBefore: number
  readonly selectionEndAfter: number
}

/**
 * What the control reports as typed, in the text: its new value is the old text as the
 * control held it with one range replaced, found around the selection before and after. That
 * range is replaced in the text, whose line breaks the control holds otherwise stay as they
 * are, and no two of them join into one.
 */
export const toTextChange = (
  text: string,
  controlValue: string,
  { selectionStartBefore, selectionEndBefore, selectionEndAfter }: SelectionChange,
  singleLine: boolean,
  atomic: AtomicRanges = []
): SelectionChange & { readonly plainTextValue: string } => {
  const oldControlValue = toControlText(text, singleLine)
  const prefixLimit = Math.min(
    selectionStartBefore,
    selectionEndAfter,
    oldControlValue.length,
    controlValue.length
  )
  let prefix = 0
  while (prefix < prefixLimit && oldControlValue[prefix] === controlValue[prefix]) {
    prefix += 1
  }
  const suffixLimit = Math.max(
    0,
    Math.min(
      oldControlValue.length - Math.max(prefix, selectionEndBefore),
      controlValue.length - Math.max(prefix, selectionEndAfter)
    )
  )
  let suffix = 0
  while (
    suffix < suffixLimit &&
    oldControlValue[oldControlValue.length - 1 - suffix] ===
      controlValue[controlValue.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const removedEnd = oldControlValue.length - suffix
  const typed = controlValue.slice(prefix, controlValue.length - suffix)
  const start = toTextOffset(text, prefix, singleLine, 'after', atomic)
  const end =
    removedEnd > prefix
      ? Math.max(start, toTextOffset(text, removedEnd, singleLine, 'before', atomic))
      : start
  // A lone `\r` right before the change would join a `\n` the change puts after it into one
  // line break, where the control shows two: it gets a `\n` of its own first. An end of the
  // change inside an atomic range takes in the whole range, and what is next to that counts.
  const spliceStart = atomic.find(([from, to]) => from < start && start < to)?.[0] ?? start
  const spliceEnd = atomic.find(([from, to]) => from < end && end < to)?.[1] ?? end
  const joinsLineBreaks =
    (typed.length > 0 || end > start) &&
    text[spliceStart - 1] === '\r' &&
    (typed.length > 0 ? typed[0] : text[spliceEnd]) === '\n'
  const inserted = joinsLineBreaks ? `\n${typed}` : typed

  return {
    plainTextValue: text.slice(0, start) + inserted + text.slice(end),
    selectionStartBefore: start,
    selectionEndBefore: end,
    selectionEndAfter: start + inserted.length,
  }
}

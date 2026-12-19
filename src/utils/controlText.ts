/**
 * The control shows the plain text with line breaks held its own way: a textarea holds `\r\n`
 * and `\r` as `\n`, and a single-line input drops them. Where the text has such line breaks,
 * offsets in the control and in the text differ, so the caret, the selection and what the
 * control reports as typed are read and written through these.
 */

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
 * Where an offset in the control is in the text. In a textarea that is one place, never
 * between `\r` and `\n`; in an input, line breaks the control dropped there come before it
 * (`'after'`) or after it (`'before'`).
 */
export const toTextOffset = (
  text: string,
  controlOffset: number,
  singleLine: boolean,
  bias: 'before' | 'after' = 'after'
): number => {
  if (!holdsHiddenLineBreaks(text, singleLine)) {
    return controlOffset
  }
  let index = 0
  let count = 0
  while (index < text.length && (count < controlOffset || isHiddenAt(text, index, singleLine))) {
    if (count === controlOffset && bias === 'before' && singleLine) {
      break
    }
    if (!isHiddenAt(text, index, singleLine)) {
      count += 1
    }
    index += 1
  }
  return index
}

/**
 * A control selection in the text: a caret lands after line breaks the control dropped there;
 * a range keeps those at its end outside it.
 */
export const toTextRange = (
  text: string,
  start: number | null,
  end: number | null,
  singleLine: boolean
): [number | null, number | null] => [
  start === null ? null : toTextOffset(text, start, singleLine),
  end === null ? null : toTextOffset(text, end, singleLine, end === start ? 'after' : 'before'),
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
 * are.
 */
export const toTextChange = (
  text: string,
  controlValue: string,
  { selectionStartBefore, selectionEndBefore, selectionEndAfter }: SelectionChange,
  singleLine: boolean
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
  const inserted = controlValue.slice(prefix, controlValue.length - suffix)
  const start = toTextOffset(text, prefix, singleLine)
  const end =
    removedEnd > prefix
      ? Math.max(start, toTextOffset(text, removedEnd, singleLine, 'before'))
      : start

  return {
    plainTextValue: text.slice(0, start) + inserted + text.slice(end),
    selectionStartBefore: start,
    selectionEndBefore: end,
    selectionEndAfter: start + inserted.length,
  }
}

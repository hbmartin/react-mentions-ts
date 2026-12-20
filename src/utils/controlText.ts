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

import createInternalRegExp from './createInternalRegExp'
import escapeRegex, { escapeRegexClass } from './escapeRegex'
import PLACEHOLDERS from './placeholders'

// A placeholder that ends the markup has no closing character to stop at, so it takes a
// whole word: letters, digits and underscores in any script.
export const DEFAULT_TRAILING_PLACEHOLDER_PATTERN = String.raw`[\p{L}\p{N}_]+`

const getPlaceholderGroup = (markup: string, placeholder: string): string => {
  const rest = markup.slice(markup.indexOf(placeholder) + placeholder.length)
  const nextCodePoint = rest.codePointAt(0)

  if (nextCodePoint === undefined) {
    return `(${DEFAULT_TRAILING_PLACEHOLDER_PATTERN})`
  }

  return `([^${escapeRegexClass(String.fromCodePoint(nextCodePoint))}]+?)`
}

/**
 * Builds the Unicode-mode RegExp that finds a markup template in a value. Each placeholder
 * becomes one capturing group; `idPattern` and `displayPattern` replace the default group
 * and must be a single capturing group themselves.
 */
const markupToRegex = (
  markup: string,
  {
    idPattern,
    displayPattern,
  }: {
    idPattern?: string
    displayPattern?: string
  } = {}
): RegExp => {
  const escapedMarkup = escapeRegex(markup)

  return createInternalRegExp(
    escapedMarkup
      .replace(
        PLACEHOLDERS.display,
        () => displayPattern ?? getPlaceholderGroup(markup, PLACEHOLDERS.display)
      )
      .replace(PLACEHOLDERS.id, () => idPattern ?? getPlaceholderGroup(markup, PLACEHOLDERS.id)),
    'u'
  )
}

export default markupToRegex

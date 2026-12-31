import createInternalRegExp from './createInternalRegExp'
import escapeRegex, { escapeRegexClass } from './escapeRegex'
import PLACEHOLDERS from './placeholders'

// A character that continues a word in any script: letters, combining marks (so `é` written
// as `e` + U+0301, or the vowel signs of Devanagari, stay in the word), Unicode numbers (`7`,
// `²`, `½`), connector punctuation such as `_`, and the zero-width non-joiner and joiner.
export const WORD_CHARACTER_CLASS = String.raw`[\p{L}\p{M}\p{N}\p{Pc}\p{Join_Control}]`

// A placeholder that ends the markup has no closing character to stop at, so it takes a
// whole word.
export const DEFAULT_TRAILING_PLACEHOLDER_PATTERN = `${WORD_CHARACTER_CLASS}+`

const PLACEHOLDER_PATTERN = /__(?:display|id)__/g

// Between `[` and `](`, as the display in `@[__display__](__id__)`, a text can hold brackets in
// pairs, one level deep: `Price [USD]` and `items[0]` are displays. A text with no `]` is read
// up to it, and first, so what was read before reads the same. A text with pairs takes in no
// mention that is stored as `[display](`: no pair is followed by `(`, and no `[` stays open, as
// that mention's own would.
const PLAIN = String.raw`[^\[\]]`
const PAIR = String.raw`\[${PLAIN}*\](?!\()`
const PAIRED_PLACEHOLDER_GROUP = String.raw`([^\]]+?|${PLAIN}*${PAIR}(?:${PLAIN}|${PAIR})*)`

const getPlaceholderGroup = (markup: string, placeholder: string): string => {
  const start = markup.indexOf(placeholder)
  const rest = markup.slice(start + placeholder.length)
  const close = /^[\s\S]/u.exec(rest)?.[0]

  if (close === undefined) {
    return `(${DEFAULT_TRAILING_PLACEHOLDER_PATTERN})`
  }

  const other = placeholder === PLACEHOLDERS.display ? PLACEHOLDERS.id : PLACEHOLDERS.display
  if (markup[start - 1] === '[' && rest.startsWith('](') && markup.indexOf(other) > start) {
    return PAIRED_PLACEHOLDER_GROUP
  }

  // Everything up to the character that follows the placeholder.
  return `([^${escapeRegexClass(close)}]+?)`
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
  const groups: Record<string, string | null | undefined> = {
    [PLACEHOLDERS.display]: displayPattern,
    [PLACEHOLDERS.id]: idPattern,
  }

  // One pass over the template, so a pattern that contains a placeholder's text is not
  // itself replaced. Only the first of each placeholder becomes a group.
  const source = escapeRegex(markup).replaceAll(PLACEHOLDER_PATTERN, (placeholder) => {
    const group = groups[placeholder]
    if (group === null) {
      return placeholder
    }
    groups[placeholder] = null
    return group ?? getPlaceholderGroup(markup, placeholder)
  })

  return createInternalRegExp(source, 'u')
}

export default markupToRegex

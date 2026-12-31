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

const getPlaceholderGroup = (markup: string, placeholder: string): string => {
  const start = markup.indexOf(placeholder)
  const end = start + placeholder.length
  const close = /^[\s\S]/u.exec(markup.slice(end))?.[0]

  if (close === undefined) {
    return `(${DEFAULT_TRAILING_PLACEHOLDER_PATTERN})`
  }

  // Everything up to the character that follows the placeholder.
  const upToClose = `[^${escapeRegexClass(close)}]+?`
  // Its last code point, not the second half of an emoji.
  const open = /[\s\S]$/u.exec(markup.slice(0, start))?.[0]
  const other = placeholder === PLACEHOLDERS.display ? PLACEHOLDERS.id : PLACEHOLDERS.display
  // The text before the other placeholder, or none when that one doesn't follow.
  const separator = markup.slice(end, Math.max(markup.indexOf(other), 0))

  if (open === undefined || open === close || separator.length <= close.length) {
    return `(${upToClose})`
  }

  // What follows `close` in the separator, skipping repeated `close` characters (so doubled
  // delimiters like `]]` in `[[__display__]](__id__)` don't forbid a pair at the end of the
  // text) and keeping leading spaces before the next character (so `] (` forbids `] (` rather
  // than any `] `). It is empty where only closing characters end the text, as in
  // `[[__display__]]__id__`: a pair can then stand before anything.
  const escapedClose = escapeRegex(close)
  const next = separator.replace(
    createInternalRegExp(String.raw`^${escapedClose}+(\s*\S?)[\s\S]*`, 'u'),
    '$1'
  )

  // Between an opening text and the other placeholder, as the display in
  // `@[__display__](__id__)`, the text can hold its opening and closing characters in pairs,
  // one level deep: `Price [USD]` and `items[0]` are displays. A text with pairs takes in no
  // mention, of this template or of another that ends its text the same way, as `](user:` and
  // `](email:` do: no pair is followed by `next`, and no opening character stays open, as that
  // mention's own would. Texts without a closing character read as above.
  const plain = `[^${escapeRegexClass(open + close)}]`
  const pair = `${escapeRegex(open)}${plain}*${escapedClose}${next && `(?!${escapeRegex(next)})`}`

  // Pairs come first for `[[Price [USD]]]price!`: read up to its first `]`, the name would end
  // at `USD` and the id start with a `]`. Where `next` is not empty, only one of the two fits.
  return `(${plain}*${pair}(?:${plain}|${pair})*|${upToClose})`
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

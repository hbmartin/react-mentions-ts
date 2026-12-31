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
  const rest = markup.slice(start + placeholder.length)
  const nextCodePoint = rest.codePointAt(0)

  if (nextCodePoint === undefined) {
    return `(${DEFAULT_TRAILING_PLACEHOLDER_PATTERN})`
  }

  // Everything up to the character that follows the placeholder.
  const close = String.fromCodePoint(nextCodePoint)
  const upToClose = `[^${escapeRegexClass(close)}]`
  const opener = markup.slice(0, start)
  // Its last code point, not the second half of an emoji.
  const open = /[\s\S]$/u.exec(opener)?.[0]
  const other = placeholder === PLACEHOLDERS.display ? PLACEHOLDERS.id : PLACEHOLDERS.display
  const otherStart = rest.indexOf(other)
  // What ends the placeholder after `close`, up to the other placeholder: the `(` of `](`.
  const tail = rest.slice(close.length, Math.max(otherStart, 0))

  if (open === undefined || open === close || tail === '' || opener.includes(other)) {
    return `(${upToClose}+?)`
  }

  // Between an opening text and the other placeholder, as the display in
  // `@[__display__](__id__)`, the closing character can be part of the text when the rest
  // of what ends the placeholder doesn't follow it: `Price [USD]` and `a] b` are displays.
  // Up to its first closing character the text is read as above, so a text that was read
  // before reads the same. From there on it holds no opening text (`@[`), and an opening
  // character (`[`) is closed before the next one: the mentions after a stray `@[x]` or
  // `#[x]` stay mentions, and a failed read stops at the next opening text.
  const closing = `${escapeRegex(close)}(?!${escapeRegex(tail)})`
  const plain = `[^${escapeRegexClass(open)}${escapeRegexClass(close)}]`
  const more = `(?!${escapeRegex(opener)})(?:${plain}|(?:${escapeRegex(open)}${plain}*)?${closing})`

  return `((?!${escapeRegex(close + tail)})${upToClose}*?(?:${closing}(?:${more})*)?)`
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
  const groups: Record<string, string | undefined> = {
    [PLACEHOLDERS.display]: displayPattern ?? getPlaceholderGroup(markup, PLACEHOLDERS.display),
    [PLACEHOLDERS.id]: idPattern ?? getPlaceholderGroup(markup, PLACEHOLDERS.id),
  }

  // One pass over the template, so a pattern that contains a placeholder's text is not
  // itself replaced. Only the first of each placeholder becomes a group.
  const source = escapeRegex(markup).replaceAll(PLACEHOLDER_PATTERN, (placeholder) => {
    const group = groups[placeholder]
    groups[placeholder] = undefined
    return group ?? placeholder
  })

  return createInternalRegExp(source, 'u')
}

export default markupToRegex

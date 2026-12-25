// Escapes the characters that have a meaning in a RegExp pattern outside a character class.
// Only syntax characters are escaped, so the result is valid with or without the `u` flag
// (where escaping anything else, such as a space, `#` or `,`, is a syntax error).
// eslint-disable-next-line code-complete/enforce-meaningful-names
const escapeRegex = (str: string): string => str.replaceAll(/[$()*+./?[\\\]^{|}]/g, '\\$&')

// Escapes the characters that have a meaning inside a character class, so `[${...}]` lists
// exactly the given characters, with or without the `u` flag.
export const escapeRegexClass = (characters: string): string =>
  characters.replaceAll(/[-[\\\]^]/g, '\\$&')

export default escapeRegex

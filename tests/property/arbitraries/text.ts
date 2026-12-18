import * as fc from 'fast-check'

/** Every printable ASCII punctuation character. */
export const ASCII_PUNCTUATION = [...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~']

/** `String.prototype.replace` replacement patterns. */
export const REPLACEMENT_PATTERNS = ['$&', '$`', "$'", '$$', '$1', '$<name>']

/** The placeholder literals markup templates use. */
export const PLACEHOLDER_LITERALS = ['__id__', '__display__']

/**
 * Text fragments that stress string handling: several scripts, combining marks,
 * astral symbols and ZWJ sequences, white space of every kind, and line breaks.
 */
export const TRICKY_FRAGMENTS = [
  'a',
  'Z',
  '0',
  '7',
  ' ',
  '\t',
  '\u00a0',
  '\u2003',
  '\n',
  '\r\n',
  '\r',
  'é',
  'e\u0301',
  'ß',
  'İ',
  'ﬃ',
  'Å',
  'ñ',
  'Ω',
  'ж',
  'ع',
  '中',
  '日本',
  '😀',
  '👍🏽',
  '👨‍👩‍👧',
  '🇫🇷',
  '\u200b',
  '\u200d',
]

const fragmentString = (
  fragments: ReadonlyArray<string>,
  constraints: { minLength?: number; maxLength?: number } = {}
): fc.Arbitrary<string> =>
  fc
    .array(fc.constantFrom(...fragments), {
      minLength: constraints.minLength ?? 0,
      maxLength: constraints.maxLength ?? 8,
    })
    .map((parts) => parts.join(''))

/**
 * Any string at all: UTF-16 code units (lone surrogates included), graphemes,
 * and strings built from punctuation, replacement patterns and placeholders.
 */
export const anyString = (maxLength = 24): fc.Arbitrary<string> =>
  fc.oneof(
    fc.string({ maxLength }),
    fc.string({ unit: 'grapheme', maxLength }),
    fc.string({ unit: 'binary', maxLength }),
    fragmentString(
      [...TRICKY_FRAGMENTS, ...ASCII_PUNCTUATION, ...REPLACEMENT_PATTERNS, ...PLACEHOLDER_LITERALS],
      { maxLength }
    )
  )

/**
 * A string drawn only from fragments that contain none of `excluded`. Use it for
 * text that must not form markup, or ids and displays that must not contain the
 * character that ends their placeholder.
 */
export const stringAvoiding = (
  excluded: ReadonlySet<string>,
  constraints: { minLength?: number; maxLength?: number } = {}
): fc.Arbitrary<string> => {
  const pool = [...TRICKY_FRAGMENTS, ...ASCII_PUNCTUATION, ...REPLACEMENT_PATTERNS].filter(
    (fragment) => ![...fragment].some((char) => excluded.has(char))
  )
  const grapheme = fc
    .string({ unit: 'grapheme', minLength: 1, maxLength: 1 })
    .filter((char) => ![...char].some((part) => excluded.has(part)))

  return fc
    .array(fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...pool) }, grapheme), {
      minLength: constraints.minLength ?? 0,
      maxLength: constraints.maxLength ?? 8,
    })
    .map((parts) => parts.join(''))
}

/** Converts every line break to `\n`, the way the library normalizes input. */
export const normalizeNewlines = (text: string): string => text.replaceAll(/\r\n?/g, '\n')

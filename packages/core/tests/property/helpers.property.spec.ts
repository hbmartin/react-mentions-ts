import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import getSubstringIndex from '../../src/utils/getSubstringIndex'
import omit from '../../src/utils/omit'
import { TRICKY_FRAGMENTS } from './arbitraries/text'
import { KNOWN_BUGS, avoids, knownBug } from './knownBugs'

// getSubstringIndex (public): where `needle` first appears in `haystack`, as a
// UTF-16 index into `haystack`; case-insensitive unless told otherwise, and
// with `ignoreAccents` it also ignores combining marks.

const SEARCH_FRAGMENTS = [
  ...TRICKY_FRAGMENTS,
  'A',
  'b',
  'C',
  'É',
  'Ö',
  'ö',
  'o\u0308',
  'K',
  '\u212a',
]

const searchText = fc
  .array(fc.constantFrom(...SEARCH_FRAGMENTS), { maxLength: 8 })
  .map((parts) => parts.join(''))

const searchCase = searchText.chain((haystack) =>
  fc.record({
    haystack: fc.constant(haystack),
    needle: fc.oneof(
      searchText,
      // A slice of whole code points: a typed query never holds half a surrogate pair.
      fc
        .tuple(fc.nat({ max: [...haystack].length }), fc.nat({ max: [...haystack].length }))
        .map(([from, to]) => [...haystack].slice(Math.min(from, to), Math.max(from, to)).join(''))
    ),
    ignoreAccents: fc.boolean(),
    caseInsensitive: fc.option(fc.boolean(), { nil: undefined }),
  })
)

const fold = (
  text: string,
  ignoreAccents: boolean,
  caseInsensitive: boolean | undefined
): string => {
  // getSubstringIndex folds case in the runtime's locale, then strips accents, as this does.
  const cased = caseInsensitive === false ? text : text.toLocaleLowerCase()
  return ignoreAccents ? cased.normalize('NFD').replaceAll(/\p{M}/gu, '') : cased
}

// Whether the runtime's locale lowercases `İ` to two code units (`i` and a combining
// dot), the length change PBT-024 needs. A Turkish locale lowercases it to one, `i`.
const DOTTED_I_FOLD_EXPANDS = 'İ'.toLocaleLowerCase().length === 2

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff
const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff

interface SearchCase {
  readonly haystack: string
  readonly needle: string
  readonly ignoreAccents: boolean
  readonly caseInsensitive: boolean | undefined
}

describe('getSubstringIndex properties', () => {
  const findsNeedle = ({ haystack, needle, ignoreAccents, caseInsensitive }: SearchCase): void => {
    const index = getSubstringIndex(haystack, needle, ignoreAccents, caseInsensitive)
    const foldedNeedle = fold(needle, ignoreAccents, caseInsensitive)

    expect(typeof index).toBe('number')

    if (index === -1) {
      expect(fold(haystack, ignoreAccents, caseInsensitive).includes(foldedNeedle)).toBe(false)
      return
    }
    expect(index).toBeGreaterThanOrEqual(0)
    expect(index).toBeLessThanOrEqual(haystack.length)
    expect(
      isLowSurrogate(haystack.charCodeAt(index)) && isHighSurrogate(haystack.charCodeAt(index - 1))
    ).toBe(false)
    expect(
      fold(haystack.slice(index), ignoreAccents, caseInsensitive).startsWith(foldedNeedle)
    ).toBe(true)
  }

  // PBT-010 and PBT-011 are fixed in v7. What is left of PBT-011 (PBT-024) needs a case
  // fold that changes length and a needle that starts with a combining mark.
  const markNeedleAfterLengthChangingFold = ({
    haystack,
    needle,
    ignoreAccents,
    caseInsensitive,
  }: SearchCase): boolean =>
    !ignoreAccents &&
    caseInsensitive !== false &&
    /^\p{M}/u.test(needle) &&
    [...haystack].some((char) => char.toLocaleLowerCase().length !== char.length)

  test.prop([
    searchCase.filter(
      (searchCase) =>
        !(
          avoids(KNOWN_BUGS.markNeedleAfterCaseFold) &&
          markNeedleAfterLengthChangingFold(searchCase)
        )
    ),
  ])(
    'finds the needle where it is, never inside a surrogate pair, and -1 only when it is absent',
    findsNeedle
  )

  // The pin needs `İ` to fold to two code units: under a Turkish locale there is no
  // expansion to misreport, so it would pass and turn its expected failure red.
  describe.skipIf(!DOTTED_I_FOLD_EXPANDS)(
    'in a locale where İ lowercases to two code units',
    () => {
      knownBug(
        KNOWN_BUGS.markNeedleAfterCaseFold,
        'a combining-mark query after İ is reported at the base letter',
        () => {
          // 'İ' lowercases to two code units. The mark is at 2; it is reported at 1, the 'e'.
          findsNeedle({
            haystack: 'İe\u0301',
            needle: '\u0301',
            ignoreAccents: false,
            caseInsensitive: undefined,
          })
        }
      )
    }
  )
})

// omit: the internal helper that filters the input's passthrough props.

const KEY = fc.oneof(
  { weight: 4, arbitrary: fc.string({ maxLength: 4 }) },
  fc.constantFrom('__proto__', 'constructor', 'prototype', 'toString', 'valueOf')
)

const plainRecord = fc.letrec((tie) => ({
  record: fc.array(fc.tuple(KEY, tie('value')), { maxLength: 4 }).map((entries) => {
    const record: Record<string, unknown> = {}
    for (const [key, value] of entries) {
      Object.defineProperty(record, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }
    return record
  }),
  value: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.oneof(
      fc.string({ maxLength: 3 }),
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.constant(undefined)
    ),
    fc.array(fc.integer(), { maxLength: 2 }),
    tie('record')
  ),
})).record

const withOwnProto = (value: unknown): Record<string, unknown> => {
  const record: Record<string, unknown> = {}
  Object.defineProperty(record, '__proto__', {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
  return record
}

// PBT-009, fixed: omit defines each kept key, so an own __proto__ stays an own key.
it('omit keeps an own __proto__ key', () => {
  const result = omit(withOwnProto(false))
  expect(Object.keys(result)).toEqual(['__proto__'])
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
})

describe('omit properties', () => {
  test.prop([plainRecord, fc.array(KEY, { maxLength: 3 })])(
    'drops the named keys and undefined values, and keeps every other own key',
    (record, keys) => {
      const result = omit(record, keys)
      const expected = Object.keys(record).filter(
        (key) => !keys.includes(key) && record[key] !== undefined
      )

      expect(Object.keys(result).toSorted()).toEqual(expected.toSorted())
      for (const key of expected) {
        expect(result[key]).toBe(record[key])
      }
    }
  )
})

import { fc, test } from '@fast-check/vitest'
import { createElement, Fragment } from 'react'
import { describe, expect } from 'vitest'
import type { SuggestionsMap } from '../../src/types'
import countSuggestions from '../../src/utils/countSuggestions'
import flattenSuggestions from '../../src/utils/flattenSuggestions'
import getSubstringIndex from '../../src/utils/getSubstringIndex'
import { mergeDeep } from '../../src/utils/mergeDeep'
import omit from '../../src/utils/omit'
import spliceString from '../../src/utils/spliceString'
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
  const stripped = ignoreAccents ? text.normalize('NFD').replaceAll(/\p{M}/gu, '') : text
  return caseInsensitive === false ? stripped : stripped.toLowerCase()
}

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff
const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff

interface SearchCase {
  readonly haystack: string
  readonly needle: string
  readonly ignoreAccents: boolean
  readonly caseInsensitive: boolean | undefined
}

const foldsToEmpty = ({ haystack, needle, ignoreAccents, caseInsensitive }: SearchCase): boolean =>
  ignoreAccents &&
  fold(haystack, ignoreAccents, caseInsensitive) === '' &&
  fold(needle, ignoreAccents, caseInsensitive) === ''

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

  const lowercaseChangesLength = ({
    haystack,
    ignoreAccents,
    caseInsensitive,
  }: SearchCase): boolean =>
    !ignoreAccents &&
    caseInsensitive !== false &&
    [...haystack].some((char) => char.toLowerCase().length !== char.length)

  test.prop([
    searchCase
      .filter(
        (searchCase) => !(avoids(KNOWN_BUGS.undefinedSubstringIndex) && foldsToEmpty(searchCase))
      )
      .filter(
        (searchCase) => !(avoids(KNOWN_BUGS.lowercaseLength) && lowercaseChangesLength(searchCase))
      ),
  ])(
    'finds the needle where it is, never inside a surrogate pair, and -1 only when it is absent',
    findsNeedle
  )

  knownBug(KNOWN_BUGS.lowercaseLength, 'a query after İ in the display', () => {
    findsNeedle({
      haystack: 'İlker Ayşe',
      needle: 'ay',
      ignoreAccents: false,
      caseInsensitive: undefined,
    })
  })

  knownBug(KNOWN_BUGS.undefinedSubstringIndex, 'an empty query in an empty display', () => {
    findsNeedle({ haystack: '', needle: '', ignoreAccents: true, caseInsensitive: undefined })
  })

  knownBug(
    KNOWN_BUGS.undefinedSubstringIndex,
    'an empty query in a display of combining marks',
    () => {
      findsNeedle({
        haystack: '\u0301',
        needle: '',
        ignoreAccents: true,
        caseInsensitive: undefined,
      })
    }
  )
})

// mergeDeep / omit: internal helpers for class names and styles.

const KEY = fc
  .oneof(
    { weight: 4, arbitrary: fc.string({ maxLength: 4 }) },
    fc.constantFrom('__proto__', 'constructor', 'prototype', 'toString', 'valueOf')
  )
  .filter((key) => !(avoids(KNOWN_BUGS.protoKey) && key === '__proto__'))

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

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)

const referenceMerge = (
  target: Record<string, unknown>,
  source: Record<string, unknown>
): Record<string, unknown> => {
  const output: Record<string, unknown> = {}
  const assign = (key: string, value: unknown): void => {
    Object.defineProperty(output, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  for (const key of Object.keys(target)) {
    assign(key, target[key])
  }
  for (const key of Object.keys(source)) {
    const sourceValue = source[key]
    const targetValue = Object.hasOwn(target, key) ? target[key] : undefined
    assign(
      key,
      isPlainRecord(sourceValue)
        ? referenceMerge(isPlainRecord(targetValue) ? targetValue : {}, sourceValue)
        : sourceValue
    )
  }
  return output
}

const ownEntries = (value: unknown): unknown =>
  isPlainRecord(value)
    ? Object.keys(value)
        .toSorted()
        .map((key) => [key, ownEntries(value[key])])
    : value

describe('mergeDeep properties', () => {
  test.prop([plainRecord, plainRecord])(
    'merges like a plain recursive merge where the source wins, keeping every key as an own key',
    (target, source) => {
      expect(ownEntries(mergeDeep(target, source))).toEqual(
        ownEntries(referenceMerge(target, source))
      )
    }
  )

  test.prop([plainRecord, plainRecord])('does not change its inputs', (target, source) => {
    const targetBefore = structuredClone(ownEntries(target))
    const sourceBefore = structuredClone(ownEntries(source))
    mergeDeep(target, source)

    expect(ownEntries(target)).toEqual(targetBefore)
    expect(ownEntries(source)).toEqual(sourceBefore)
  })
})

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

knownBug(KNOWN_BUGS.protoKey, 'mergeDeep keeps an own __proto__ key from the source', () => {
  expect(Object.keys(mergeDeep({}, withOwnProto({ color: 'red' })))).toEqual(['__proto__'])
})

knownBug(KNOWN_BUGS.protoKey, 'omit keeps an own __proto__ key', () => {
  expect(Object.keys(omit(withOwnProto(false)))).toEqual(['__proto__'])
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

describe('spliceString properties', () => {
  test.prop([
    fc.string({ maxLength: 12 }),
    fc.integer({ min: -3, max: 15 }),
    fc.integer({ min: -3, max: 15 }),
    fc.string({ maxLength: 4 }),
  ])(
    'keeps what is before start and after end, and puts the insert between',
    (text, start, end, insert) => {
      const from = Math.min(Math.max(0, start), text.length)
      const to = Math.max(from, Math.min(Math.max(0, end), text.length))
      fc.pre(start <= end)

      expect(spliceString(text, start, end, insert)).toBe(
        text.slice(0, from) + insert + text.slice(to)
      )
    }
  )
})

describe('flattenSuggestions properties', () => {
  const suggestionsCase = fc
    .array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 4 })
    .chain((counts) =>
      fc.record({
        counts: fc.constant(counts),
        present: fc.array(fc.boolean(), { minLength: counts.length, maxLength: counts.length }),
        extraKey: fc.option(fc.integer({ min: counts.length, max: counts.length + 3 }), {
          nil: undefined,
        }),
      })
    )

  test.prop([suggestionsCase])(
    'lists suggestions by child, then leftover keys in ascending order, and counts them all',
    ({ counts, present, extraKey }) => {
      const queryInfo = { childIndex: 0, query: '', querySequenceStart: 0, querySequenceEnd: 0 }
      const suggestions: SuggestionsMap = {}
      for (const [childIndex, count] of counts.entries()) {
        if (present[childIndex]) {
          suggestions[childIndex] = {
            queryInfo,
            results: Array.from({ length: count }, (_, index) => ({
              id: `${childIndex}-${index}`,
            })),
          }
        }
      }
      if (extraKey !== undefined) {
        suggestions[extraKey] = { queryInfo, results: [{ id: `extra-${extraKey}` }] }
      }
      const children = createElement(
        Fragment,
        null,
        counts.map((_, index) => createElement('span', { key: index }))
      ).props.children

      const flattened = flattenSuggestions(children, suggestions)
      const expected = Object.keys(suggestions)
        .map(Number)
        .toSorted((left, right) => left - right)
        .flatMap((key) => suggestions[key].results.map(({ id }) => id))

      expect(flattened.map(({ result }) => result.id)).toEqual(expected)
      expect(countSuggestions(suggestions)).toBe(flattened.length)
    }
  )
})

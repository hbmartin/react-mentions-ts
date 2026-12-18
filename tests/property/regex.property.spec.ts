import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import createInternalRegExp from '../../src/utils/createInternalRegExp'
import escapeRegex from '../../src/utils/escapeRegex'
import { makeTriggerRegex } from '../../src/utils/makeTriggerRegex'
import { stripStatefulRegexFlags } from '../../src/utils/regexFlags'
import { ASCII_PUNCTUATION, TRICKY_FRAGMENTS, anyString } from './arbitraries/text'
import { INVALID_UNICODE_ESCAPES, KNOWN_BUGS, avoids, knownBug } from './knownBugs'

// Contract (README "Mention props", makeTriggerRegex JSDoc): a string trigger
// opens a query when it starts the text or follows white space, and the query
// runs to the caret. The first group is the trigger with its query, the second
// the query alone. `allowSpaceInQuery` lets the query hold spaces, and
// `ignoreAccents` makes the regex Unicode-aware. `makeTriggerRegex` is public.

const WHITESPACE = /\s/u

/** A trigger: one to three non-white-space characters of any script. */
const trigger = fc.oneof(
  fc.constantFrom(...ASCII_PUNCTUATION),
  fc
    .string({ unit: 'grapheme', minLength: 1, maxLength: 3 })
    .filter((text) => !WHITESPACE.test(text))
)

const options = fc.record(
  { allowSpaceInQuery: fc.boolean(), ignoreAccents: fc.boolean() },
  { requiredKeys: [] }
)

interface TriggerOptions {
  allowSpaceInQuery?: boolean
  ignoreAccents?: boolean
}

const hitsUnicodeEscapeBug = (text: string, opts: TriggerOptions): boolean =>
  avoids(KNOWN_BUGS.unicodeEscapes) &&
  opts.ignoreAccents === true &&
  INVALID_UNICODE_ESCAPES.test(text)

const triggerAndOptions = fc
  .tuple(trigger, options)
  .filter(([text, opts]) => !hitsUnicodeEscapeBug(text, opts))

const codeUnits = (text: string): string[] => text.split('')

/** A query that holds neither white space (unless allowed) nor a character of the trigger. */
const queryFor = (triggerText: string, opts: TriggerOptions): fc.Arbitrary<string> => {
  const allowSpace = opts.allowSpaceInQuery === true
  const triggerChars = new Set(triggerText)
  const triggerUnits = new Set(codeUnits(triggerText))
  const sharesSurrogate = (char: string): boolean =>
    avoids(KNOWN_BUGS.astralTrigger) &&
    opts.ignoreAccents !== true &&
    codeUnits(char).some((unit) => triggerUnits.has(unit))
  return fc
    .array(fc.constantFrom(...TRICKY_FRAGMENTS, ...ASCII_PUNCTUATION, ' '), { maxLength: 6 })
    .map((parts) => parts.join(''))
    .map((query) =>
      [...query]
        .filter((char) => !triggerChars.has(char) && !sharesSurrogate(char))
        .filter((char) =>
          allowSpace ? char === ' ' || !WHITESPACE.test(char) : !WHITESPACE.test(char)
        )
        .join('')
    )
}

const triggerCase = triggerAndOptions.chain(([triggerText, triggerOptions]) =>
  fc.record({
    trigger: fc.constant(triggerText),
    options: fc.constant(triggerOptions),
    query: queryFor(triggerText, triggerOptions),
    lead: fc.constantFrom('', ' ', 'text ', 'line\n', '\t'),
  })
)

describe('makeTriggerRegex properties', () => {
  const buildsRegex = (text: string, opts: TriggerOptions): void => {
    expect(makeTriggerRegex(text, opts)).toBeInstanceOf(RegExp)
  }

  test.prop([triggerAndOptions])('builds a regex for any trigger and options', ([text, opts]) =>
    buildsRegex(text, opts)
  )

  for (const text of ['#', '-', ',']) {
    knownBug(KNOWN_BUGS.unicodeEscapes, `makeTriggerRegex('${text}', { ignoreAccents })`, () =>
      buildsRegex(text, { ignoreAccents: true })
    )
  }

  interface TriggerCase {
    readonly trigger: string
    readonly options: TriggerOptions
    readonly query: string
    readonly lead: string
  }

  const capturesQuery = ({ trigger: text, options: opts, query, lead }: TriggerCase): void => {
    const match = makeTriggerRegex(text, opts).exec(`${lead}${text}${query}`)

    expect(match?.[1]).toBe(`${text}${query}`)
    expect(match?.[2]).toBe(query)
  }

  test.prop([triggerCase])(
    'captures the trigger and query when the trigger starts the text or follows white space',
    capturesQuery
  )

  knownBug(KNOWN_BUGS.astralTrigger, 'an emoji trigger with an emoji query', () =>
    capturesQuery({ trigger: '🐀', options: {}, query: '😀', lead: '' })
  )

  test.prop([triggerCase, fc.constantFrom('a', 'Z', '9', 'é', '😀', '.')])(
    'does not open a query when the trigger follows another character',
    ({ trigger: text, options: opts, query }, before) => {
      fc.pre(!new Set(text).has(before))

      expect(makeTriggerRegex(text, opts).exec(`${before}${text}${query}`)).toBeNull()
    }
  )

  test.prop([fc.constantFrom(/@(\w*)$/, /#(\S*)$/gu, /[a-z]/y)])(
    'returns a RegExp trigger as it is',
    (regex) => {
      expect(makeTriggerRegex(regex)).toBe(regex)
    }
  )
})

describe('escapeRegex properties', () => {
  const matchesLiterally = (text: string, flags: string): void => {
    // eslint-disable-next-line security/detect-non-literal-regexp -- the test builds the regex under test
    const regex = new RegExp(`^${escapeRegex(text)}$`, flags)

    expect(regex.test(text)).toBe(true)
    expect(regex.test(`${text}x`)).toBe(false)
  }

  test.prop([
    fc
      .tuple(anyString(), fc.constantFrom('', 'u'))
      .filter(
        ([text, flags]) =>
          !(
            avoids(KNOWN_BUGS.unicodeEscapes) &&
            flags === 'u' &&
            INVALID_UNICODE_ESCAPES.test(text)
          )
      ),
  ])('an escaped string matches itself, and only itself, literally', ([text, flags]) =>
    matchesLiterally(text, flags)
  )

  knownBug(KNOWN_BUGS.unicodeEscapes, 'an escaped carriage return under the u flag', () =>
    matchesLiterally('\r', 'u')
  )
})

describe('createInternalRegExp properties', () => {
  const validFlags = fc
    .subarray([...'dgimsuy'])
    .chain((flags) => fc.shuffledSubarray(flags, { minLength: flags.length }))
    .map((flags) => flags.join(''))

  test.prop([fc.constantFrom('a', 'ab+', '[x-z]', '^\\d$', '(?:a|b)*'), validFlags])(
    'accepts every combination of valid flags',
    (source, flags) => {
      const regex = createInternalRegExp(source, flags)

      expect([...regex.flags].toSorted()).toEqual([...flags].toSorted())
    }
  )

  test.prop([
    fc.string({ minLength: 1, maxLength: 4 }).filter((flags) => /[^dgimsuvy]/.test(flags)),
  ])('rejects flags outside dgimsuvy', (flags) => {
    expect(() => createInternalRegExp('a', flags)).toThrow(/Invalid RegExp flags/)
  })
})

describe('stripStatefulRegexFlags properties', () => {
  test.prop([fc.string({ maxLength: 10 })])(
    'removes g and y, keeps everything else in order, and is idempotent',
    (flags) => {
      const stripped = stripStatefulRegexFlags(flags)

      expect(stripped).toBe([...flags].filter((flag) => flag !== 'g' && flag !== 'y').join(''))
      expect(stripStatefulRegexFlags(stripped)).toBe(stripped)
    }
  )
})

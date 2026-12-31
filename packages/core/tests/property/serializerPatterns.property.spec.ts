import { fc, test } from '@fast-check/vitest'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import Mention from '../../src/Mention'
import { parse, project } from '../../src/engine/document'
import { edit, selection } from '../../src/engine/edits'
import type { MentionComponentProps, MentionSerializer } from '../../src/types'
import createMarkupSerializer from '../../src/utils/createMarkupSerializer'
import createPlainTextSerializer from '../../src/utils/createPlainTextSerializer'
import readConfigFromChildren from '../../src/utils/readConfigFromChildren'
import { TRIGGERS } from './arbitraries/config'
import { anyString, stringAvoiding, wordAvoiding, WORD_CHARACTER } from './arbitraries/text'

// Contract (README "createMarkupSerializer", "createPlainTextSerializer", "Mentions stored as
// shown"):
// - `idPattern` and `displayPattern` say what a placeholder may hold, so an id or display that
//   matches its pattern round-trips, even when it holds the template's terminator. A pattern
//   with a capturing group, one that matches an empty string, or one with the i, m, s or v flag
//   throws when the serializer is built.
// - The plain-text serializer stores `${trigger}${id}`. A mention starts at the start of the
//   text, after white space, or after an opening bracket or quote, and its id is a word unless
//   `idPattern` says otherwise. `insert` throws a TypeError for an id that doesn't read back as
//   the same mention, rather than store one that reads back as another.
// - A mention stored as shown is edited as ordinary text: a native edit stores exactly what the
//   input shows, and removes no atomic mention.

/** Characters a mention can start after, besides the start of the text. */
const MENTION_START_CHARACTER = /^[\s\p{Ps}\p{Pi}"']$/u
const LEADS = [' ', '\t', '\n', '(', '[', '{', '“', '«', '"', "'"]

const letters = (alphabet: string, maxLength = 5): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(...alphabet), { minLength: 1, maxLength }).map((chars) => chars.join(''))

interface PatternCase {
  readonly name: string
  readonly markup: string
  readonly options: { idPattern?: RegExp; displayPattern?: RegExp }
  readonly id: fc.Arbitrary<string>
  readonly display: fc.Arbitrary<string>
  /** Text that can stand next to a mention without joining it. */
  readonly text: fc.Arbitrary<string>
}

const LOWER = 'abcdefghij'
const SAFE_TEXT = letters('XYZ .,;', 6)

/** README's pattern for names that may hold an unpaired `[`, for a template that doubles `[`. */
const UNPAIRED_DISPLAY_PATTERN = /(?:[^[\]]|\[[^[\]]*\](?!\())+|[^[\]]+\[[^[\]]*/

const unpairedDisplay = fc
  .tuple(letters('()@# ab\n'), fc.oneof(fc.constant(''), letters('()@# ab\n')))
  .map((parts) => parts.join('['))

/** Patterns from README and ones that let an id or display hold its template's terminator. */
const PATTERN_CASES: ReadonlyArray<PatternCase> = [
  {
    name: 'README emoji ids',
    markup: ':__id__',
    options: { idPattern: /[a-z0-9+-]+/ },
    id: letters(`${LOWER}0123456789+-`),
    display: fc.constant('x'),
    text: SAFE_TEXT,
  },
  {
    name: 'ids holding ) and ]',
    markup: '@[__display__](__id__)',
    options: { idPattern: /[a-z]+(?:[)\]][a-z]+)*/ },
    id: fc.array(letters(LOWER, 3), { minLength: 1, maxLength: 3 }).chain((parts) =>
      fc
        .array(fc.constantFrom(')', ']'), {
          minLength: parts.length - 1,
          maxLength: parts.length - 1,
        })
        .map((joins) => parts.map((part, index) => `${part}${joins[index] ?? ''}`).join(''))
    ),
    display: letters('Abc d'),
    text: SAFE_TEXT,
  },
  {
    name: 'displays holding ]',
    markup: '@[__display__](__id__)',
    options: { displayPattern: /[A-Za-z ]+(?:\][A-Za-z ]+)*/ },
    id: letters(LOWER),
    display: fc
      .array(letters('Abc ', 3), { minLength: 1, maxLength: 3 })
      .map((parts) => parts.join(']')),
    text: SAFE_TEXT,
  },
  {
    name: 'README displays with an unpaired [',
    markup: '[[__display__]](__id__)',
    options: { displayPattern: UNPAIRED_DISPLAY_PATTERN },
    id: letters(LOWER),
    display: unpairedDisplay,
    text: SAFE_TEXT,
  },
  {
    name: 'README capitalised displays',
    markup: '@__display__',
    options: { displayPattern: /[A-Z][a-z]+/ },
    id: letters(LOWER),
    display: fc
      .tuple(fc.constantFrom(...'ABC'), letters(LOWER))
      .map(([first, rest]) => `${first}${rest}`),
    text: letters('0123 .,', 6),
  },
]

const named = (which: PatternCase) => ({
  ...which,
  [fc.toStringMethod]: () => `PatternCase(${which.name})`,
})

const patternCase = fc.constantFrom(...PATTERN_CASES.map(named)).chain((which) =>
  fc.record({
    which: fc.constant(which),
    id: which.id,
    display: which.display,
    before: which.text,
    after: which.text,
  })
)

describe('createMarkupSerializer with a pattern', () => {
  test.prop([patternCase])(
    'an id or display that matches its pattern round-trips, between text that cannot join it',
    ({ which, id, display, before, after }) => {
      const serializer = createMarkupSerializer(which.markup, which.options)
      const { markup, expectedId } = serializer.insert({ id, display })
      const hasDisplay = which.markup.includes('__display__')

      // A template without __id__ reads its display back as the id (README "Upgrading to v7").
      expect(expectedId).toBe(which.markup.includes('__id__') ? id : display)
      expect(serializer.findAll(`${before} ${markup} ${after}`)).toEqual([
        { markup, index: before.length + 1, id: expectedId, display: hasDisplay ? display : null },
      ])
    }
  )

  const INVALID_PATTERNS = [
    /(a)/u,
    /a*/u,
    /(?:)/u,
    /a/i,
    /a/m,
    /a/s,
    new RegExp('a', 'v'),
    /(?<name>a)/u,
  ]

  test.prop([fc.constantFrom(...INVALID_PATTERNS), fc.constantFrom('idPattern', 'displayPattern')])(
    'a pattern that captures, matches an empty string or uses i, m, s or v throws when built',
    (pattern, option) => {
      expect(() =>
        createMarkupSerializer('@[__display__](__id__)', { [option]: pattern })
      ).toThrow()
      expect(() => createPlainTextSerializer('@', { idPattern: pattern })).toThrow()
    }
  )
})

// Contract (README "createMarkupSerializer"): without a pattern, a placeholder between `[`
// and `](` before the other placeholder, as in `@[__display__](__id__)`, holds no `]`, as it
// always did, or holds `[` and `]` in pairs, one level deep, with no `(` right after a pair.
const WITHOUT_CLOSE = '[()@# ab\n'
const WITHOUT_BRACKETS = '()@# ab\n'
const PAIR = fc.oneof(
  letters(WITHOUT_BRACKETS, 3).map((inner) => `[${inner}]`),
  fc.constant('[]')
)

/** A display with pairs that the default format reads back, as an app's free-text names can be. */
const pairedDisplay = fc
  .tuple(
    fc.oneof(fc.constant(''), letters(WITHOUT_BRACKETS)),
    PAIR,
    fc.array(fc.oneof(letters(WITHOUT_BRACKETS, 3), PAIR), { maxLength: 4 })
  )
  .map(([head, pair, rest]) => head + pair + rest.join(''))
  .filter((display) => !display.includes(']('))

/** Two templates that an input can hold side by side, with the same brackets. */
const SAME_BRACKETS = [
  ['@[__display__](__id__)', '#[__display__](__id__)'],
  ['@[__display__](user:__id__)', '[__display__](email:__id__)'],
]

const PAIRED_TEMPLATES = ['@[__display__](__id__)', '[__display__](email:__id__)']

/** Templates that read no pairs, each with the pattern it had before any template read them. */
const TEMPLATES_WITHOUT_PAIRS: ReadonlyArray<readonly [markup: string, former: RegExp]> = [
  ['[[__display__]](__id__)', /\[\[([^\]]+?)\]\]\(([^)]+?)\)/gu],
  ['[[__display__]]__id__!', /\[\[([^\]]+?)\]\]([^!]+?)!/gu],
  ['@[__display__] (__id__)', /@\[([^\]]+?)\] \(([^)]+?)\)/gu],
  ['[__display__] -> __id__!', /\[([^\]]+?)\] -> ([^!]+?)!/gu],
]

/** Text with brackets, opening texts and line breaks of its own, in which no `](` stands. */
const strayText = letters('[]()@# ab\n', 8).map((text) => text.replaceAll('](', '] ('))

/** What the default format's pattern was before a display could hold `]`. */
const formerDefaultPattern = (opening: string): RegExp =>
  new RegExp(String.raw`${opening}\[([^\]]+?)\]\(([^)]+?)\)`, 'gu')

/**
 * A value in which every `](` ends the display of a mention the former pattern reads: mentions
 * of two kinds among text that holds brackets, opening texts and line breaks of its own.
 */
const valueOfFormerMentions = fc
  .array(
    fc.oneof(
      strayText,
      fc
        .tuple(
          fc.constantFrom('@', '#'),
          letters(WITHOUT_CLOSE),
          letters('([@# ab1]', 4).map((id) => id.replaceAll('](', '] ('))
        )
        .map(([opening, display, id]) => `${opening}[${display}](${id})`)
    ),
    { maxLength: 8 }
  )
  .map((parts) =>
    parts.reduce(
      (value, part) =>
        value.endsWith(']') && part.startsWith('(') ? `${value} ${part}` : value + part,
      ''
    )
  )

const createUserEmailConfig = (emailMarkup: string) =>
  readConfigFromChildren([
    createElement(Mention, {
      key: 'user',
      trigger: '@',
      data: [],
      definition: {
        kind: 'user',
        serializer: createMarkupSerializer('@[__display__](user:__id__)'),
      },
    }) as ReactElement<MentionComponentProps>,
    createElement(Mention, {
      key: 'email',
      trigger: /[a-z]+/,
      data: [],
      definition: {
        kind: 'email',
        serializer: createMarkupSerializer(emailMarkup),
      },
    }) as ReactElement<MentionComponentProps>,
  ])

const multipleTriggersConfig = createUserEmailConfig('[__display__](email:__id__)')
const mixedSpacingConfig = createUserEmailConfig('[__display__] (email:__id__)')

describe('createMarkupSerializer with the README pattern for an unpaired [', () => {
  test.prop([
    fc.constantFrom('[[__display__]](__id__)', '@[__display__](__id__)'),
    fc.oneof(
      strayText,
      letters(WITHOUT_BRACKETS).map((text) => `[[${text}`)
    ),
    fc.oneof(letters(WITHOUT_BRACKETS), unpairedDisplay, pairedDisplay),
    letters(LOWER),
    fc.constantFrom('', ')', ']](1)', '](1)'),
  ])(
    'takes in no mention stored as [[name]]( or [name]( after any text without ](',
    (template, before, display, id, after) => {
      const doubled = createMarkupSerializer('[[__display__]](__id__)', {
        displayPattern: UNPAIRED_DISPLAY_PATTERN,
      })
      const isOwn = template.startsWith('[[')
      const { markup } = (isOwn ? doubled : createMarkupSerializer(template)).insert({
        id,
        display,
      })

      const start = before.length
      const matches = doubled.findAll(before + markup + after)

      expect(
        matches.filter((match) => match.index < start && match.index + match.markup.length > start)
      ).toEqual([])
      if (isOwn) {
        expect(matches).toContainEqual({ markup, index: start, id, display })
      }
    }
  )
})

describe('createMarkupSerializer without a pattern', () => {
  test.prop([
    fc.constantFrom(...PAIRED_TEMPLATES),
    pairedDisplay,
    letters('([@# ab1]', 4),
    SAFE_TEXT,
    SAFE_TEXT,
  ])(
    'a display that holds [ and ] in pairs round-trips',
    (template, display, id, before, after) => {
      const serializer = createMarkupSerializer(template)
      const { markup } = serializer.insert({ id, display })

      expect(serializer.findAll(`${before} ${markup} ${after}`)).toEqual([
        { markup, index: before.length + 1, id, display },
      ])
    }
  )

  test.prop([
    fc.constantFrom(...SAME_BRACKETS),
    fc.boolean(),
    strayText,
    pairedDisplay,
    // No `[`, which would open an email mention of its own before the `](email:1)` below.
    letters('(@# ab1]', 4),
    fc.constantFrom('', '](1)', '](user:1)', '](email:1)'),
  ])(
    'a mention whose display holds pairs is read as itself after any text without ](',
    (templates, isFirst, before, display, id, after) => {
      const [own, other] = (isFirst ? templates : templates.toReversed()).map((markup) =>
        createMarkupSerializer(markup)
      )
      const { markup } = own.insert({ id, display })
      const value = before + markup + after

      // Whatever stray `@[x]` or `#[x` the text holds, and whatever ends a display after it,
      // neither template takes the mention in.
      expect(own.findAll(value)).toEqual([{ markup, index: before.length, id, display }])
      expect(other.findAll(value)).toEqual([])
    }
  )

  test.prop([
    fc.boolean(),
    strayText,
    fc.oneof(letters(WITHOUT_CLOSE), pairedDisplay),
    letters('([@# ab1]', 4),
    strayText,
    fc.constantFrom('', '](user:1)', '](email:1)'),
  ])(
    'parse keeps a mention from being taken in by another template ending its display the same way',
    (isPerson, before, display, id, middle, after) => {
      const childIndex = isPerson ? 0 : 1
      const ownKind = isPerson ? 'user' : 'email'
      const otherKind = isPerson ? 'email' : 'user'
      const { markup } = multipleTriggersConfig[childIndex].serializer.insert({ id, display })
      const start = before.length
      const end = start + markup.length
      const { occurrences } = parse(before + markup + middle + after, multipleTriggersConfig)

      // The sibling template never produces a mention overlapping `markup`, even with `[` or `]`
      // in `id` and arbitrary stray text between `markup` and a trailing `](email:1)` / `](user:1)`.
      expect(
        occurrences.filter(
          (item) => item.kind === otherKind && item.stored.start < end && item.stored.end > start
        )
      ).toEqual([])

      if (display.includes(']')) {
        // When `display` holds pairs, `own` itself reads back at the exact range too.
        expect(occurrences).toContainEqual(
          expect.objectContaining({
            kind: ownKind,
            id,
            display,
            stored: { start, end },
          })
        )
      }
    }
  )

  test.prop([
    fc.constantFrom(...TEMPLATES_WITHOUT_PAIRS),
    fc.array(fc.oneof(strayText, fc.constantFrom('[[', ']](1)', ']]1!', '] (1)', '] -> 1!')), {
      maxLength: 8,
    }),
  ])(
    'a template without ]( after its name reads every value as it did before a display could hold ]',
    ([markup, former], parts) => {
      const value = parts.join('')

      expect(createMarkupSerializer(markup).findAll(value)).toEqual(
        Array.from(value.matchAll(former), (match) => ({
          markup: match[0],
          index: match.index,
          id: match[2],
          display: match[1],
        }))
      )
    }
  )

  test.prop([
    strayText,
    fc.oneof(letters(WITHOUT_CLOSE), pairedDisplay),
    letters('([@# ab1]', 4),
    strayText,
    fc.constantFrom('', '] (email:1)'),
  ])(
    'a spaced email template takes in no unspaced user mention',
    (before, display, id, middle, after) => {
      // Avoid `] (` in stray prefixes, which is itself the spaced email template's closer.
      const cleanBefore = before.replaceAll('] (', ']  (')
      const { markup } = mixedSpacingConfig[0].serializer.insert({ id, display })
      const start = cleanBefore.length
      const end = start + markup.length
      const { occurrences } = parse(cleanBefore + markup + middle + after, mixedSpacingConfig)

      expect(
        occurrences.filter(
          (item) => item.kind === 'email' && item.stored.start < end && item.stored.end > start
        )
      ).toEqual([])
    }
  )

  test.prop([valueOfFormerMentions, fc.constantFrom('@', '#')])(
    'a value whose every ]( ends a mention reads as it did before a display could hold ]',
    (value, opening) => {
      const serializer = createMarkupSerializer(`${opening}[__display__](__id__)`)

      expect(serializer.findAll(value)).toEqual(
        Array.from(value.matchAll(formerDefaultPattern(opening)), (match) => ({
          markup: match[0],
          index: match.index,
          id: match[2],
          display: match[1],
        }))
      )
    }
  )
})

const trigger = fc.constantFrom(...TRIGGERS)

const readsBackWhole = (serializer: MentionSerializer, markup: string, id: string): boolean => {
  const matches = serializer.findAll(markup)
  return (
    matches.length === 1 &&
    matches[0].index === 0 &&
    matches[0].markup === markup &&
    matches[0].id === id
  )
}

describe('createPlainTextSerializer', () => {
  test.prop([trigger, fc.oneof(anyString(8), fc.nat({ max: 99_999 }))])(
    'insert stores the trigger and id and reads them back, or throws a TypeError when they would not',
    (triggerText, id) => {
      const serializer = createPlainTextSerializer(triggerText)
      const markup = `${triggerText}${String(id)}`
      let insertion: ReturnType<MentionSerializer['insert']> | undefined
      let error: unknown
      try {
        insertion = serializer.insert({ id, display: 'shown' })
      } catch (thrown) {
        error = thrown
      }

      if (insertion === undefined) {
        expect(error).toBeInstanceOf(TypeError)
        expect(readsBackWhole(serializer, markup, String(id))).toBe(false)
        return
      }
      expect(insertion).toEqual({
        markup,
        mention: { start: 0, end: markup.length },
        expectedId: String(id),
      })
      expect(serializer.findAll(markup)).toEqual([
        { markup, index: 0, id: String(id), display: markup },
      ])
      expect(serializer.preview?.({ id, display: 'shown' })).toBe(markup)
    }
  )

  test.prop([trigger, wordAvoiding(new Set(), { maxLength: 6 })])(
    'without idPattern, any word is an id that insert accepts',
    (triggerText, id) => {
      expect(() => createPlainTextSerializer(triggerText).insert({ id, display: id })).not.toThrow()
    }
  )

  const mentionsValue = trigger.chain((triggerText) =>
    fc.record({
      triggerText: fc.constant(triggerText),
      mentions: fc.array(
        fc.record({
          id: wordAvoiding(new Set(), { maxLength: 5 }),
          lead: fc.constantFrom('', ...LEADS),
          text: stringAvoiding(new Set(triggerText), { maxLength: 6 }),
        }),
        { maxLength: 4 }
      ),
      tail: stringAvoiding(new Set(triggerText), { maxLength: 6 }),
    })
  )

  test.prop([mentionsValue])(
    'findAll finds every mention that starts where a mention can, and nothing else',
    ({ triggerText, mentions, tail }) => {
      let value = ''
      const expected = []
      for (const { id, lead, text } of mentions) {
        // A mention after another needs white space, an opening bracket or a quote before it.
        value += value === '' ? lead : ` ${text}${lead === '' ? ' ' : lead}`
        const markup = `${triggerText}${id}`
        expected.push({ markup, index: value.length, id, display: markup })
        value += markup
      }
      value += value === '' ? tail : ` ${tail}`

      expect(createPlainTextSerializer(triggerText).findAll(value)).toEqual(expected)
    }
  )

  test.prop([
    trigger,
    wordAvoiding(new Set(), { maxLength: 4 }),
    fc.oneof(
      wordAvoiding(new Set(), { maxLength: 3 }),
      fc.constantFrom('+', '.', '-', '/', ')', '!')
    ),
  ])('a trigger right after a word or other text is not a mention', (triggerText, id, before) => {
    fc.pre(![...before].some((char) => triggerText.includes(char)))

    expect(createPlainTextSerializer(triggerText).findAll(`${before}${triggerText}${id}`)).toEqual(
      []
    )
  })

  test.prop([
    anyString(12).chain((value) =>
      fc.tuple(fc.constant(value), fc.nat({ max: [...value].length }))
    ),
  ])(
    'canStart holds exactly at the start of the text, after white space, an opening bracket or a quote',
    ([value, codePoints]) => {
      const before = [...value].slice(0, codePoints)
      const index = before.join('').length
      const previous = before.at(-1)

      expect(createPlainTextSerializer('@').canStart?.(value, index)).toBe(
        previous === undefined || MENTION_START_CHARACTER.test(previous)
      )
    }
  )

  it('throws for an empty trigger', () => {
    expect(() => createPlainTextSerializer('')).toThrow()
  })
})

describe('editing mentions stored as shown', () => {
  const config = readConfigFromChildren([
    createElement(Mention, {
      key: 0,
      trigger: '@',
      data: [],
      definition: { kind: 'user', serializer: createPlainTextSerializer('@') },
    }) as ReactElement<MentionComponentProps>,
  ])

  const TEXT = [...'ab @x.y', ' ', 'é', '😀']
  const typed = fc.array(fc.constantFrom(...TEXT), { maxLength: 4 }).map((chars) => chars.join(''))

  const valueAndEdit = fc
    .array(
      fc.oneof(
        typed,
        wordAvoiding(new Set(), { maxLength: 4 }).map((id) => ` @${id}`)
      ),
      {
        maxLength: 5,
      }
    )
    .map((parts) => parts.join(''))
    .chain((value) =>
      fc.record({
        value: fc.constant(value),
        range: fc
          .tuple(fc.nat({ max: value.length }), fc.nat({ max: value.length }))
          .map(([first, second]) => [Math.min(first, second), Math.max(first, second)] as const)
          // A native edit never splits a surrogate pair.
          .filter(
            ([start, end]) => !/[\uDC00-\uDFFF]/u.test(value.charAt(start) + value.charAt(end))
          ),
        inserted: typed,
      })
    )

  test.prop([valueAndEdit])(
    'a native edit stores exactly what the input shows, and removes no atomic mention',
    ({ value, range: [start, end], inserted }) => {
      const view = project(parse(value, config), false)
      // With no markup and no CR, the input shows the value itself.
      expect(view.text).toBe(value)
      const textAfter = value.slice(0, start) + inserted + value.slice(end)
      const result = edit(
        { view, config, selection: selection(start, end) },
        {
          type: 'input',
          textAfter,
          selectionAfter: selection(start + inserted.length),
          composing: false,
        }
      )

      if (textAfter === value) {
        expect(result.type).toBe('unchanged')
        return
      }
      expect(result.type).toBe('changed')
      if (result.type !== 'changed') {
        return
      }
      expect(result.doc.value).toBe(textAfter)
      expect(result.removedAtomic).toEqual([])
      expect(result.cause).toEqual({ type: 'input' })
      expect(result.doc.occurrences.every((item) => item.editing === 'text')).toBe(true)
    }
  )
})

// Keep the word class in step with the serializer's (src/utils/markupToRegex.ts).
it('the word class matches what a trailing placeholder reads', () => {
  const serializer = createMarkupSerializer(':__id__')
  for (const char of ['a', 'é', '\u0301', '中', '7', '_', '\u200d']) {
    expect(WORD_CHARACTER.test(char)).toBe(true)
    expect(serializer.findAll(`:x${char}`).at(0)?.id).toBe(`x${char}`)
  }
})

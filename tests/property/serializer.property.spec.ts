import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import type { MentionIdentifier } from '../../src/types'
import createMarkupSerializer from '../../src/utils/createMarkupSerializer'
import { anyTemplate, describeTemplate } from './arbitraries/markup'
import type { MarkupTemplate } from './arbitraries/markup'
import { anyString, stringAvoiding } from './arbitraries/text'
import { fillTemplate, terminatorsOf } from './arbitraries/value'
import {
  KNOWN_BUGS,
  REPLACEMENT_PATTERN_CHARS,
  avoids,
  containsPlaceholder,
  endsWithPlaceholder,
  knownBug,
} from './knownBugs'

// Contract (README, types.ts): a serializer turns `{ id, display }` into markup
// with `insert`, and `findAll` reads every mention in a value back as
// `{ markup, index, id, display }`. A template reads an id or display up to the
// character that follows its placeholder.

const avoidedChars = (): Set<string> =>
  new Set(avoids(KNOWN_BUGS.replacementPatterns) ? REPLACEMENT_PATTERN_CHARS : [])

const templates = anyTemplate.filter(
  ({ markup }) => !(avoids(KNOWN_BUGS.trailingPlaceholder) && endsWithPlaceholder(markup))
)

const idOrDisplayFor = (template: MarkupTemplate): fc.Arbitrary<string> =>
  stringAvoiding(new Set([...terminatorsOf(template), ...avoidedChars()]), {
    minLength: 1,
    maxLength: 6,
  })

interface TemplateWithContent {
  readonly template: MarkupTemplate
  readonly id: MentionIdentifier
  readonly display: string
}

const templateWithContent: fc.Arbitrary<TemplateWithContent> = templates.chain((template) =>
  fc.record({
    template: fc.constant(template),
    id: fc.oneof(idOrDisplayFor(template), fc.nat({ max: 99_999 })),
    display: idOrDisplayFor(template),
  })
)

const roundTrips = ({ template, id, display }: TemplateWithContent): void => {
  const serializer = createMarkupSerializer(template.markup)
  const markup = serializer.insert({ id, display })

  expect(serializer.findAll(markup)).toEqual([
    { markup, index: 0, id: String(id), display: template.hasDisplay ? display : null },
  ])
}

const insertsVerbatim = (template: MarkupTemplate, id: string, display: string): void => {
  const serializer = createMarkupSerializer(template.markup)

  expect(serializer.insert({ id, display })).toBe(fillTemplate(template.markup, id, display))
}

const withoutAvoided = (text: string): boolean =>
  ![...text].some((char) => avoidedChars().has(char))

describe('createMarkupSerializer properties', () => {
  test.prop([templateWithContent])('findAll reads back exactly what insert wrote', roundTrips)

  const idForInsert = anyString()
    .filter(withoutAvoided)
    .filter((id) => !(avoids(KNOWN_BUGS.placeholderInId) && containsPlaceholder(id)))

  test.prop([anyTemplate, idForInsert, anyString().filter(withoutAvoided)])(
    'insert places the id and display verbatim',
    insertsVerbatim
  )

  test.prop([
    templateWithContent.filter(({ template }) => !endsWithPlaceholder(template.markup)),
    stringAvoiding(new Set(), { maxLength: 6 }),
    stringAvoiding(new Set(), { maxLength: 6 }),
  ])(
    'findAll finds a mention between text that contains no template characters',
    ({ template, id, display }, rawBefore, rawAfter) => {
      const literal = new Set(template.markup.replaceAll(/__(id|display)__/g, ''))
      const strip = (text: string): string =>
        [...text].filter((char) => !literal.has(char)).join('')
      const before = strip(rawBefore)
      const after = strip(rawAfter)
      const serializer = createMarkupSerializer(template.markup)
      const markup = serializer.insert({ id, display })

      expect(serializer.findAll(`${before}${markup}${after}`)).toEqual([
        {
          markup,
          index: before.length,
          id: String(id),
          display: template.hasDisplay ? display : null,
        },
      ])
    }
  )

  test.prop([anyTemplate, anyString(40)])(
    'findAll never throws and reports sorted matches that are slices of the value',
    (template, value) => {
      const matches = createMarkupSerializer(template.markup).findAll(value)

      for (const [position, match] of matches.entries()) {
        expect(value.slice(match.index, match.index + match.markup.length)).toBe(match.markup)
        expect(match.id.length).toBeGreaterThan(0)
        if (position > 0) {
          expect(match.index).toBeGreaterThanOrEqual(matches[position - 1].index)
        }
      }
    }
  )

  test.prop([
    fc.constantFrom('@', '#', ':', '+', '!', '$', '&'),
    fc.integer({ min: 0, max: 9 }),
    stringAvoiding(new Set([')', ']', ...avoidedChars()]), { minLength: 1, maxLength: 6 }),
    stringAvoiding(new Set([')', ']', '|', ...avoidedChars()]), { minLength: 1, maxLength: 6 }),
  ])(
    'a duplicate-trigger serializer also reads the legacy `(id|N)` form',
    (trigger, occurrence, display, id) => {
      const serializer = createMarkupSerializer(`${trigger}[__display__](__id__)|${occurrence}`)
      const legacy = `${trigger}[${display}](${id}|${occurrence})`

      expect(serializer.findAll(legacy)).toEqual([{ markup: legacy, index: 0, id, display }])
    }
  )

  knownBug(KNOWN_BUGS.trailingPlaceholder, 'a trailing __id__ reads one code unit', () => {
    roundTrips({ template: describeTemplate('!__display__!__id__'), id: 10, display: 'a' })
  })

  knownBug(KNOWN_BUGS.trailingPlaceholder, 'a trailing __id__ splits an emoji', () => {
    roundTrips({ template: describeTemplate(':__id__'), id: '😀', display: '😀' })
  })

  knownBug(KNOWN_BUGS.replacementPatterns, "a display of $' is read as a pattern", () => {
    insertsVerbatim(describeTemplate('!__display__!__id__'), "$'", '')
  })

  knownBug(KNOWN_BUGS.placeholderInId, 'an id containing __display__ keeps it', () => {
    insertsVerbatim(describeTemplate('!__id__!__display__'), '__display__', '')
  })

  knownBug(KNOWN_BUGS.replacementPatterns, 'a display of $& round-trips', () => {
    roundTrips({ template: describeTemplate('@[__display__](__id__)'), id: 'x', display: '$&' })
  })
})

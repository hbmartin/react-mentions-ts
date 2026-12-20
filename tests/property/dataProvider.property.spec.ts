import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import { getDataProvider } from '../../src/MentionsInputSelectors'
import type { MentionDataItem } from '../../src/types'
import getSubstringIndex from '../../src/utils/getSubstringIndex'

// Contract (README "Data", "Highlighting"): with an array as `data`, the
// suggestions are the items whose display (or id) contains the query,
// case-insensitively and, with `ignoreAccents`, ignoring accents. They keep
// the array's order, at most `maxSuggestions` of them, and each highlight
// covers the part of the display that matched the query.

const NAME_FRAGMENTS = [
  'a',
  'n',
  'R',
  'e',
  'é',
  'e\u0301',
  'ö',
  'o\u0308',
  'Ö',
  ' ',
  'z',
  'Zo',
  'ç',
  'c\u0327',
]

const name = fc
  .array(fc.constantFrom(...NAME_FRAGMENTS), { minLength: 1, maxLength: 6 })
  .map((parts) => parts.join(''))

const fold = (text: string, ignoreAccents: boolean): string =>
  (ignoreAccents ? text.normalize('NFD').replaceAll(/\p{M}/gu, '') : text).toLowerCase()

const providerCase = fc
  .record({
    displays: fc.array(name, { minLength: 1, maxLength: 6 }),
    ignoreAccents: fc.boolean(),
    maxSuggestions: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
  })
  .chain((base) =>
    fc.record({
      ...Object.fromEntries(Object.entries(base).map(([key, value]) => [key, fc.constant(value)])),
      query: fc.oneof(
        name,
        fc
          .tuple(fc.nat({ max: base.displays.length - 1 }), fc.nat(), fc.nat())
          .map(([which, from, to]) => {
            const chars = [...base.displays[which]]
            const start = from % chars.length
            return chars.slice(start, start + 1 + (to % (chars.length - start))).join('')
          })
      ),
    })
  )
  .map(
    (value) =>
      value as {
        displays: string[]
        ignoreAccents: boolean
        maxSuggestions: number | undefined
        query: string
      }
  )

describe('array data provider properties', () => {
  test.prop([providerCase])(
    'returns the matching items in order, up to maxSuggestions',
    async ({ displays, ignoreAccents, maxSuggestions, query }) => {
      const items: MentionDataItem[] = displays.map((display, index) => ({ id: index, display }))
      const provide = getDataProvider(items, {
        ignoreAccents,
        maxSuggestions,
        signal: new AbortController().signal,
        getSubstringIndex,
      })
      const page = await provide(query)
      const matching = items.filter(({ display }) =>
        fold(display ?? '', ignoreAccents).includes(fold(query, ignoreAccents))
      )

      expect(page.items.map(({ id }) => id)).toEqual(
        matching.slice(0, maxSuggestions ?? matching.length).map(({ id }) => id)
      )
    }
  )

  interface ProviderCase {
    readonly displays: string[]
    readonly ignoreAccents: boolean
    readonly maxSuggestions: number | undefined
    readonly query: string
  }

  const highlightsMatch = async ({
    displays,
    ignoreAccents,
    maxSuggestions,
    query,
  }: ProviderCase): Promise<void> => {
    const items: MentionDataItem[] = displays.map((display, index) => ({ id: index, display }))
    const page = await getDataProvider(items, {
      ignoreAccents,
      maxSuggestions,
      signal: new AbortController().signal,
      getSubstringIndex,
    })(query)

    for (const item of page.items) {
      for (const { start, end } of (item.highlights ?? []) as Array<{
        start: number
        end: number
      }>) {
        expect(fold((item.display ?? '').slice(start, end), ignoreAccents)).toBe(
          fold(query, ignoreAccents)
        )
      }
    }
  }

  // PBT-011 and PBT-012 are fixed in v7: every display and query is in the domain again.
  test.prop([providerCase])(
    'each highlight covers the part of the display that matched',
    highlightsMatch
  )

  // Formerly the PBT-012 pin; kept as a regular example of the fixed behaviour.
  it('a decomposed ç in the display, a composed one in the query', () =>
    highlightsMatch({
      displays: ['Franc\u0327ois'],
      ignoreAccents: true,
      maxSuggestions: undefined,
      query: 'ço',
    }))
})

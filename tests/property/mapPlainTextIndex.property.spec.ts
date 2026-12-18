import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import type { InMarkupCorrection } from '../../src/utils/mapPlainTextIndex'
import mapPlainTextIndex, { mapPlainTextIndices } from '../../src/utils/mapPlainTextIndex'
import { domainValueModel } from './arbitraries/domain'
import type { ValueModel } from './arbitraries/value'

// Contract (mapPlainTextIndex.ts): maps a caret index in the plain text to the
// index in the markup. Text maps one to one. An index strictly inside a mention
// maps to the start of its markup (START), the end (END) or null (NULL). An
// index past the end maps to the end of the value.

const CORRECTIONS: InMarkupCorrection[] = ['START', 'END', 'NULL']

const expectedMarkupIndex = (
  model: ValueModel,
  index: number,
  correction: InMarkupCorrection
): number | null => {
  let plainOffset = 0
  let markupOffset = 0
  for (const segment of model.segments) {
    if (segment.kind === 'text') {
      if (index <= plainOffset + segment.text.length) {
        return markupOffset + (index - plainOffset)
      }
      plainOffset += segment.text.length
      markupOffset += segment.text.length
      continue
    }
    if (index === plainOffset) {
      return markupOffset
    }
    if (index < plainOffset + segment.shown.length) {
      if (correction === 'NULL') {
        return null
      }
      return correction === 'END' ? markupOffset + segment.markup.length : markupOffset
    }
    plainOffset += segment.shown.length
    markupOffset += segment.markup.length
  }
  return model.value.length
}

const indexIn = (model: ValueModel): fc.Arbitrary<number> =>
  fc.integer({ min: 0, max: model.plain.length + 2 })

const modelWithIndices = domainValueModel().chain((model) =>
  fc.record({
    model: fc.constant(model),
    requests: fc.array(
      fc.record({
        indexInPlainText: fc.oneof(
          { weight: 6, arbitrary: indexIn(model) },
          fc.constant(null),
          fc.constant(undefined)
        ),
        inMarkupCorrection: fc.constantFrom(...CORRECTIONS),
      }),
      { maxLength: 8 }
    ),
  })
)

describe('mapPlainTextIndex properties', () => {
  test.prop([domainValueModel(), fc.constantFrom(...CORRECTIONS)])(
    'maps every plain-text index the way the model does',
    (model, correction) => {
      for (let index = 0; index <= model.plain.length + 1; index += 1) {
        expect(mapPlainTextIndex(model.value, model.configCase.config, index, correction)).toBe(
          expectedMarkupIndex(model, index, correction)
        )
      }
    }
  )

  test.prop([domainValueModel(), fc.constantFrom<InMarkupCorrection>('START', 'END')])(
    'START and END never move backwards as the index grows',
    (model, correction) => {
      let previous = -1
      for (let index = 0; index <= model.plain.length; index += 1) {
        const mapped = mapPlainTextIndex(model.value, model.configCase.config, index, correction)
        expect(mapped).toBeGreaterThanOrEqual(previous)
        previous = mapped ?? previous
      }
    }
  )

  test.prop([modelWithIndices])(
    'a batch maps each request as a single call would, in request order',
    ({ model, requests }) => {
      expect(mapPlainTextIndices(model.value, model.configCase.config, requests)).toEqual(
        requests.map(({ indexInPlainText, inMarkupCorrection }) =>
          mapPlainTextIndex(
            model.value,
            model.configCase.config,
            indexInPlainText,
            inMarkupCorrection
          )
        )
      )
    }
  )
})

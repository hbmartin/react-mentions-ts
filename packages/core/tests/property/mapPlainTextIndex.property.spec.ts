import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import { parse, toPlain, toStored } from '../../src/engine/document'
import type { Plain, Stored } from '../../src/engine/document'
import { domainValueModel } from './arbitraries/domain'
import type { Segment, ValueModel } from './arbitraries/value'
import { propertyTimeout } from './fcConfig'

// Contract (src/engine/document.ts; it replaces 6.0's mapPlainTextIndex): `toStored` maps an
// index in the plain text to the index in the markup, and `toPlain` maps back. Text maps one
// to one. An index strictly inside an atomic mention maps to the start of the other side's
// range with bias 'start' (6.0's START) and to its end with bias 'end' (END). A mention whose
// markup is exactly what it shows is edited as text and maps one to one. An index past the end
// maps to the end. 6.0's NULL correction and the batch API have no v7 counterpart.

type Bias = 'start' | 'end'
const BIASES: Bias[] = ['start', 'end']

const isAtomic = (segment: Extract<Segment, { kind: 'mention' }>): boolean =>
  segment.markup !== segment.shown

const expectedIndex = (model: ValueModel, index: number, bias: Bias, from: 'plain' | 'stored') => {
  let plainOffset = 0
  let storedOffset = 0
  const lengths = (segment: Segment) =>
    segment.kind === 'text'
      ? { plain: segment.text.length, stored: segment.text.length }
      : { plain: segment.shown.length, stored: segment.markup.length }
  for (const segment of model.segments) {
    const { plain, stored } = lengths(segment)
    const [offset, length] = from === 'plain' ? [plainOffset, plain] : [storedOffset, stored]
    const other = from === 'plain' ? storedOffset : plainOffset
    const otherLength = from === 'plain' ? stored : plain
    if (index === offset) {
      return other
    }
    if (index < offset + length) {
      if (segment.kind === 'text' || !isAtomic(segment)) {
        return other + (index - offset)
      }
      return bias === 'end' ? other + otherLength : other
    }
    plainOffset += plain
    storedOffset += stored
  }
  return from === 'plain' ? model.value.length : model.plain.length
}

const docOf = (model: ValueModel) => parse(model.value, model.configCase.config)

// Each run walks every index of a value, so a large FC_NUM_RUNS needs more than Vitest's 5 s.
describe('toStored and toPlain properties', () => {
  test.prop([domainValueModel(), fc.constantFrom(...BIASES)])(
    'toStored maps every plain-text index the way the model does',
    (model, bias) => {
      const doc = docOf(model)
      for (let index = 0; index <= model.plain.length + 1; index += 1) {
        expect(toStored(doc, index as Plain, bias)).toBe(expectedIndex(model, index, bias, 'plain'))
      }
    },
    propertyTimeout(2)
  )

  test.prop([domainValueModel(), fc.constantFrom(...BIASES)])(
    'toPlain maps every markup index the way the model does',
    (model, bias) => {
      const doc = docOf(model)
      for (let index = 0; index <= model.value.length + 1; index += 1) {
        expect(toPlain(doc, index as Stored, bias)).toBe(
          expectedIndex(model, index, bias, 'stored')
        )
      }
    },
    propertyTimeout(2)
  )

  test.prop([domainValueModel(), fc.constantFrom(...BIASES)])(
    'neither mapping moves backwards as the index grows',
    (model, bias) => {
      const doc = docOf(model)
      let previous = -1
      for (let index = 0; index <= model.plain.length; index += 1) {
        const mapped = toStored(doc, index as Plain, bias)
        expect(mapped).toBeGreaterThanOrEqual(previous)
        previous = mapped
      }
      previous = -1
      for (let index = 0; index <= model.value.length; index += 1) {
        const mapped = toPlain(doc, index as Stored, bias)
        expect(mapped).toBeGreaterThanOrEqual(previous)
        previous = mapped
      }
    },
    propertyTimeout(2)
  )

  test.prop([domainValueModel(), fc.constantFrom(...BIASES)])(
    'a plain-text index outside every atomic mention survives the round trip',
    (model, bias) => {
      const doc = docOf(model)
      for (let index = 0; index <= model.plain.length; index += 1) {
        const inside = doc.occurrences.some(
          (item) => item.editing === 'atomic' && item.plain.start < index && index < item.plain.end
        )
        if (!inside) {
          expect(toPlain(doc, toStored(doc, index as Plain, bias), bias)).toBe(index)
        }
      }
    },
    propertyTimeout(2)
  )
})

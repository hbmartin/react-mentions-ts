import { test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import type { Occurrence } from '../../src/engine/document'
import getMentionsAndPlainText from '../../src/utils/getMentionsAndPlainText'
import getPlainText from '../../src/utils/getPlainText'
import iterateMentionsMarkup, { kindOf } from '../../src/utils/iterateMentionsMarkup'
import { domainConfig, domainValueModel } from './arbitraries/domain'
import { anyString } from './arbitraries/text'
import type { ValueModel } from './arbitraries/value'

// Contract (README "Controlled value", types.ts MentionOccurrence): the value is
// text with mention markup in it. The input shows the plain text, where each
// mention reads as `displayTransform(id, display)`. Each mention occurrence
// reports its id, its display as shown, its kind, and its range in the markup
// (`stored`) and in the plain text (`plain`).
//
// v7: `getMentionsAndPlainText` is the engine's `parse` and returns a Document
// (`plainText`, `idValue`, `spans`, `occurrences`). getMentions, getEndOfLastMention and
// findStartOfMentionInPlainText are gone; their properties read `occurrences` and `spans`.
// A mention whose markup is exactly what it shows is edited as text, any other atomically.

const expectedOccurrences = (model: ValueModel): Occurrence[] => {
  let stored = 0
  let plain = 0
  const occurrences: Occurrence[] = []
  for (const segment of model.segments) {
    if (segment.kind === 'text') {
      stored += segment.text.length
      plain += segment.text.length
      continue
    }
    occurrences.push({
      type: 'mention',
      kind: kindOf(model.configCase.config[segment.childIndex]),
      id: segment.id,
      display: segment.shown,
      editing: segment.markup === segment.shown ? 'text' : 'atomic',
      stored: { start: stored, end: stored + segment.markup.length },
      plain: { start: plain, end: plain + segment.shown.length },
    } as Occurrence)
    stored += segment.markup.length
    plain += segment.shown.length
  }
  return occurrences
}

const parse = (model: ValueModel) => getMentionsAndPlainText(model.value, model.configCase.config)

describe('plain text and mention properties', () => {
  test.prop([domainValueModel()])('getPlainText shows each mention as its display', (model) => {
    expect(getPlainText(model.value, model.configCase.config)).toBe(model.plain)
  })

  test.prop([domainValueModel()])('parse reports every mention in order', (model) => {
    expect(parse(model).occurrences).toEqual(expectedOccurrences(model))
  })

  test.prop([domainValueModel()])(
    'parse agrees with the model, and its idValue shows ids',
    (model) => {
      const idValue = model.segments
        .map((segment) => (segment.kind === 'text' ? segment.text : segment.id))
        .join('')
      const doc = parse(model)

      expect({ value: doc.value, plainText: doc.plainText, idValue: doc.idValue }).toEqual({
        value: model.value,
        plainText: model.plain,
        idValue,
      })
    }
  )

  test.prop([domainValueModel()])(
    'each mention reads as its display in the plain text',
    (model) => {
      const doc = parse(model)

      for (const { plain, display } of doc.occurrences) {
        expect(doc.plainText.slice(plain.start, plain.end)).toBe(display)
      }
    }
  )

  test.prop([domainValueModel()])(
    'spans tile the value and the plain text in order, and text spans are verbatim',
    (model) => {
      const doc = parse(model)
      let stored = 0
      let plain = 0
      for (const span of doc.spans) {
        expect(span.stored.start).toBe(stored)
        expect(span.plain.start).toBe(plain)
        if (span.type === 'text') {
          expect(doc.value.slice(span.stored.start, span.stored.end)).toBe(
            doc.plainText.slice(span.plain.start, span.plain.end)
          )
        }
        stored = span.stored.end
        plain = span.plain.end
      }
      expect(stored).toBe(doc.value.length)
      expect(plain).toBe(doc.plainText.length)
      expect(doc.spans.filter((span) => span.type === 'mention')).toEqual(doc.occurrences)
    }
  )

  test.prop([domainValueModel()])(
    'iterateMentionsMarkup visits text and markup that rebuild the value',
    (model) => {
      const parts: Array<{ index: number; text: string }> = []
      iterateMentionsMarkup(
        model.value,
        model.configCase.config,
        (markup, index) => parts.push({ index, text: markup }),
        (text, index) => parts.push({ index, text })
      )

      let offset = 0
      for (const part of parts) {
        expect(part.index).toBe(offset)
        offset += part.text.length
      }
      expect(parts.map(({ text }) => text).join('')).toBe(model.value)
    }
  )

  test.prop([domainConfig, anyString(40)])(
    'any string parses without throwing, and a value without mentions is its own plain text',
    (configCase, value) => {
      const { occurrences, plainText } = getMentionsAndPlainText(value, configCase.config)

      expect(getPlainText(value, configCase.config)).toBe(plainText)
      if (occurrences.length === 0) {
        expect(plainText).toBe(value)
      }
    }
  )

  test.prop([domainConfig])('an empty value has no mentions and no plain text', (configCase) => {
    expect(getMentionsAndPlainText('', configCase.config)).toEqual({
      value: '',
      plainText: '',
      idValue: '',
      spans: [],
      occurrences: [],
    })
  })
})

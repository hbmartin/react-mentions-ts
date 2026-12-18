import { test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import findStartOfMentionInPlainText from '../../src/utils/findStartOfMentionInPlainText'
import getEndOfLastMention from '../../src/utils/getEndOfLastMention'
import getMentions from '../../src/utils/getMentions'
import getMentionsAndPlainText from '../../src/utils/getMentionsAndPlainText'
import getPlainText from '../../src/utils/getPlainText'
import iterateMentionsMarkup from '../../src/utils/iterateMentionsMarkup'
import { domainConfig, domainValueModel } from './arbitraries/domain'
import { anyString } from './arbitraries/text'

// Contract (README "Controlled value", types.ts MentionOccurrence): the value is
// text with mention markup in it. The input shows the plain text, where each
// mention reads as `displayTransform(id, display)`. Each mention occurrence
// reports its id, its display as shown, its child, its index in the markup and
// its index in the plain text.

describe('plain text and mention properties', () => {
  test.prop([domainValueModel()])('getPlainText shows each mention as its display', (model) => {
    expect(getPlainText(model.value, model.configCase.config)).toBe(model.plain)
  })

  test.prop([domainValueModel()])('getMentions reports every mention in order', (model) => {
    expect(getMentions(model.value, model.configCase.config)).toEqual(model.mentions)
  })

  test.prop([domainValueModel()])(
    'getMentionsAndPlainText agrees with the model, and its idValue shows ids',
    (model) => {
      const idValue = model.segments
        .map((segment) => (segment.kind === 'text' ? segment.text : segment.id))
        .join('')

      expect(getMentionsAndPlainText(model.value, model.configCase.config)).toEqual({
        mentions: model.mentions,
        plainText: model.plain,
        idValue,
      })
    }
  )

  test.prop([domainValueModel()])(
    'each mention reads as its display in the plain text',
    (model) => {
      const plain = getPlainText(model.value, model.configCase.config)

      for (const mention of getMentions(model.value, model.configCase.config)) {
        expect(
          plain.slice(mention.plainTextIndex, mention.plainTextIndex + mention.display.length)
        ).toBe(mention.display)
      }
    }
  )

  test.prop([domainValueModel()])(
    'getEndOfLastMention is where the last mention ends, or 0',
    (model) => {
      const last = model.mentions.at(-1)

      expect(getEndOfLastMention(model.value, model.configCase.config)).toBe(
        last === undefined ? 0 : last.plainTextIndex + last.display.length
      )
    }
  )

  test.prop([domainValueModel()])(
    'findStartOfMentionInPlainText finds the mention an index falls in',
    (model) => {
      for (let index = 0; index <= model.plain.length; index += 1) {
        const containing = model.mentions.find(
          ({ plainTextIndex, display }) =>
            plainTextIndex <= index && index < plainTextIndex + display.length
        )

        expect(findStartOfMentionInPlainText(model.value, model.configCase.config, index)).toBe(
          containing?.plainTextIndex
        )
      }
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
      const { mentions, plainText } = getMentionsAndPlainText(value, configCase.config)

      expect(getPlainText(value, configCase.config)).toBe(plainText)
      if (mentions.length === 0) {
        expect(plainText).toBe(value)
      }
    }
  )

  test.prop([domainConfig])('an empty value has no mentions and no plain text', (configCase) => {
    expect(getMentionsAndPlainText('', configCase.config)).toEqual({
      mentions: [],
      plainText: '',
      idValue: '',
    })
  })
})

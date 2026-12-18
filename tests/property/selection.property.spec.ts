import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import { computeMentionSelectionDetails } from '../../src/MentionsInputSelection'
import { domainValueModel } from './arbitraries/domain'
import type { ValueModel } from './arbitraries/value'
import { mentionSelectionState as referenceState } from './arbitraries/selection'

// Contract (README "Mention selection", types.ts MentionSelectionState): for a
// collapsed caret a mention is `inside` when the caret is strictly within it and
// `boundary` at either edge. For a range it is `full` when the range covers it
// and `partial` when they overlap otherwise. Mentions the selection does not
// reach are left out. The order of start and end does not matter.

const modelAndSelection = domainValueModel().chain((model: ValueModel) =>
  fc.record({
    model: fc.constant(model),
    anchor: fc.nat({ max: model.plain.length }),
    focus: fc.nat({ max: model.plain.length }),
  })
)

describe('computeMentionSelectionDetails properties', () => {
  test.prop([modelAndSelection])(
    'classifies every mention the way the contract says',
    ({ model, anchor, focus }) => {
      const start = Math.min(anchor, focus)
      const end = Math.max(anchor, focus)
      const { selections, selectionMap } = computeMentionSelectionDetails(
        model.mentions,
        model.configCase.config,
        anchor,
        focus
      )
      const expected = model.mentions.flatMap((mention) => {
        const state = referenceState(mention, start, end)
        return state === null ? [] : [{ mention, state }]
      })

      expect(
        selections.map(({ id, plainTextIndex, selection, plainTextStart, plainTextEnd }) => ({
          id,
          plainTextIndex,
          selection,
          plainTextStart,
          plainTextEnd,
        }))
      ).toEqual(
        expected.map(({ mention, state }) => ({
          id: mention.id,
          plainTextIndex: mention.plainTextIndex,
          selection: state,
          plainTextStart: mention.plainTextIndex,
          plainTextEnd: mention.plainTextIndex + mention.display.length,
        }))
      )
      expect(Object.keys(selectionMap)).toHaveLength(selections.length)
      for (const selection of selections) {
        expect(selection.serializerId).toBe(
          model.configCase.config[selection.childIndex].serializer.id
        )
      }
    }
  )

  test.prop([modelAndSelection])(
    'swapping start and end gives the same result',
    ({ model, anchor, focus }) => {
      const { config } = model.configCase

      expect(computeMentionSelectionDetails(model.mentions, config, focus, anchor)).toEqual(
        computeMentionSelectionDetails(model.mentions, config, anchor, focus)
      )
    }
  )

  test.prop([
    domainValueModel(),
    fc.constantFrom<[number | null, number | null]>([null, 0], [0, null], [null, null]),
  ])('a missing selection selects nothing', (model, [start, end]) => {
    expect(
      computeMentionSelectionDetails(model.mentions, model.configCase.config, start, end)
    ).toEqual({
      selections: [],
      selectionMap: {},
    })
  })
})

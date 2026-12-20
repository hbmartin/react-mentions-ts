import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import { computeMentionSelectionDetails } from '../../src/MentionsInputSelection'
import { mentionFor } from '../../src/engine/adapter'
import { parse } from '../../src/engine/document'
import { domainValueModel } from './arbitraries/domain'
import type { ValueModel } from './arbitraries/value'
import { mentionSelectionState as referenceState } from './arbitraries/selection'

// Contract (README "Mention selection", types.ts MentionSelectionState): for a
// collapsed caret a mention is `inside` when the caret is strictly within it and
// `boundary` at either edge. For a range it is `full` when the range covers it
// and `partial` when they overlap otherwise. Mentions the selection does not
// reach are left out. The order of start and end does not matter.
//
// v7: the function takes the engine's occurrences and reports each selected mention as a
// MentionOccurrence (kind, stored and plain ranges) plus its state. The selection map is keyed
// by where the mention starts in the markup. Serializer ids are gone.

const occurrencesOf = (model: ValueModel) => parse(model.value, model.configCase.config).occurrences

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
      const occurrences = occurrencesOf(model)
      const { selections, selectionMap } = computeMentionSelectionDetails(
        occurrences,
        anchor,
        focus
      )
      const expected = model.mentions.flatMap((mention, index) => {
        const state = referenceState(mention, start, end)
        return state === null ? [] : [{ ...mentionFor(occurrences[index]), selection: state }]
      })

      expect(occurrences.map(({ id, plain }) => ({ id, start: plain.start }))).toEqual(
        model.mentions.map(({ id, plainTextIndex }) => ({ id, start: plainTextIndex }))
      )
      expect(selections).toEqual(expected)
      expect(selectionMap).toEqual(
        Object.fromEntries(expected.map(({ stored, selection }) => [stored.start, selection]))
      )
    }
  )

  test.prop([modelAndSelection])(
    'swapping start and end gives the same result',
    ({ model, anchor, focus }) => {
      const occurrences = occurrencesOf(model)

      expect(computeMentionSelectionDetails(occurrences, focus, anchor)).toEqual(
        computeMentionSelectionDetails(occurrences, anchor, focus)
      )
    }
  )

  test.prop([
    domainValueModel(),
    fc.constantFrom<[number | null, number | null]>([null, 0], [0, null], [null, null]),
  ])('a missing selection selects nothing', (model, [start, end]) => {
    expect(computeMentionSelectionDetails(occurrencesOf(model), start, end)).toEqual({
      selections: [],
      selectionMap: {},
    })
  })
})

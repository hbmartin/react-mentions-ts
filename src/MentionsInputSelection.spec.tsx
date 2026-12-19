import { parse } from './engine/document'
import React from 'react'
import { Mention } from './index'
import { computeMentionSelectionDetails, getMentionSelectionKey } from './MentionsInputSelection'
import readConfigFromChildren from './utils/readConfigFromChildren'

const config = readConfigFromChildren([<Mention key="mention" trigger="@" data={[]} />])
const mentions = parse('Hello @[Walter White](walter)', config).occurrences

describe('MentionsInputSelection', () => {
  it('classifies collapsed caret positions as inside or boundary', () => {
    const inside = computeMentionSelectionDetails(mentions, 9, 9)
    const boundary = computeMentionSelectionDetails(mentions, 6, 6)

    expect(inside.selections[0]?.selection).toBe('inside')
    expect(boundary.selections[0]?.selection).toBe('boundary')
    expect(inside.selectionMap[getMentionSelectionKey(0, 6)]).toBe('inside')
  })

  it('classifies range selections as partial or full', () => {
    const partial = computeMentionSelectionDetails(mentions, 3, 10)
    const full = computeMentionSelectionDetails(mentions, 6, 18)

    expect(partial.selections[0]?.selection).toBe('partial')
    expect(full.selections[0]?.selection).toBe('full')
  })

  it('returns an empty selection when the caret bounds are missing', () => {
    expect(computeMentionSelectionDetails(mentions, null, 2)).toEqual({
      selections: [],
      selectionMap: {},
    })
  })

  it('does not select unrelated text', () => {
    expect(computeMentionSelectionDetails(mentions, 30, 40).selectionMap).toEqual({})
  })
})

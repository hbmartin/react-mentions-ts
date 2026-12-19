import React from 'react'
import { Mention, createMarkupSerializer } from './index'
import { readInsertedMention } from './MentionsInputDerived'
import readConfigFromChildren from './utils/readConfigFromChildren'

describe('MentionsInputDerived', () => {
  it('reads what a pick inserted, and the caret after it, in one pass over the value', () => {
    const base = createMarkupSerializer('@[__display__](__id__)')
    const findAll = vi.fn(base.findAll)
    const config = readConfigFromChildren([
      <Mention key="mention" trigger="@" data={[]} markup={{ ...base, findAll }} />,
    ])
    const value = 'hi @[Ada](ada) '

    expect(
      readInsertedMention(value, config, 0, 'hi '.length, 'hi @[Ada](ada)'.length, value.length)
    ).toEqual({ id: 'ada', caret: 'hi Ada '.length })
    expect(findAll).toHaveBeenCalledTimes(1)
  })
})

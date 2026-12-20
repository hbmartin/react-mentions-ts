import React from 'react'
import { Mention, createMarkupSerializer } from './index'
import { parse, project } from './engine/document'
import { accept, selection } from './engine/edits'
import readConfigFromChildren from './utils/readConfigFromChildren'

describe('MentionsInputDerived', () => {
  it('reads what a pick inserted, and the caret after it, in one pass over the value', () => {
    const base = createMarkupSerializer('@[__display__](__id__)')
    const findAll = vi.fn(base.findAll)
    const config = readConfigFromChildren([
      <Mention
        key="mention"
        trigger="@"
        data={[]}
        appendSpaceOnAdd
        markup={{ ...base, findAll }}
      />,
    ])
    const value = 'hi @[Ada](ada) '

    const view = project(parse('hi @a', config), false)
    findAll.mockClear()
    expect(
      accept(
        { view, config, selection: selection(5) },
        0,
        { start: 3, end: 5 },
        { id: 'ada', display: 'Ada' }
      )
    ).toMatchObject({
      type: 'changed',
      doc: { value },
      selection: { start: 7, end: 7 },
      cause: { type: 'pick', mention: { id: 'ada' } },
    })
    expect(findAll).toHaveBeenCalledTimes(1)
  })
})

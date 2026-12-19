import { Mention, createMarkupSerializer } from './index'
import { parse, project, type Stored } from './engine/document'
import { accept, selection } from './engine/edits'
import readConfigFromChildren from './utils/readConfigFromChildren'

describe('MentionsInputDerived', () => {
  it('reads what a pick inserted, and the caret after it, in one pass over the value', () => {
    const base = createMarkupSerializer('@[__display__](__id__)')
    const findAll = vi.fn(base.findAll)
    const config = readConfigFromChildren([
      <Mention
        definition={{ kind: '@', serializer: { ...base, findAll } }}
        key="mention"
        trigger="@"
        data={[]}
        appendSpaceOnAdd
      />,
    ])
    const value = 'hi @[Ada](ada) '

    const view = project(parse('hi @a', config), false)
    findAll.mockClear()
    expect(
      accept(
        { view, config, selection: selection(5) },
        0,
        { start: 3 as Stored, end: 5 as Stored },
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

import { contextAt, transition } from './engine/suggestions'
import { Mention, createMarkupSerializer } from './index'
import { parse, project } from './engine/document'
import { accept } from './engine/edits'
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
    const context = contextAt(view, config, 5, false)
    const launch = transition(null, { type: 'observe', context, reason: 'edit' })
    const { request } = launch.effects[0]
    const result = { id: 'ada', display: 'Ada' }
    const session = transition(launch.next, {
      type: 'resolved',
      request,
      page: { items: [result], hasMore: false, nextCursor: null, paginated: false },
    })
    findAll.mockClear()
    expect(accept(context, session.next, { queryInfo: request.query, result })).toMatchObject({
      type: 'changed',
      doc: { value },
      selection: { start: 7, end: 7 },
      cause: { type: 'pick', mention: { id: 'ada' } },
    })
    expect(findAll).toHaveBeenCalledTimes(1)
  })
})

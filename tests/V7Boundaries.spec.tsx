import { parse, project } from '../src/engine/document'
import { edit, selection } from '../src/engine/edits'

it('rejects an out-of-bounds selection supplied with a native edit', () => {
  const view = project(parse('ab', []), false)
  const result = edit(
    { view, selection: selection(2), config: [] },
    {
      type: 'input',
      inputType: 'insertText',
      data: 'c',
      textAfter: 'abc',
      selectionAfter: selection(4),
      composing: false,
    }
  )
  expect(result).toMatchObject({ type: 'rejected', reason: 'invalid-range' })
})

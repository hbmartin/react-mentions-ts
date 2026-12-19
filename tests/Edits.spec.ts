import { expect, it } from 'vitest'
import { edit, selection, copy } from '../src/engine/edits'
import { parse, project } from '../src/engine/document'
import { DEFAULT_MENTION_PROPS } from '../src/MentionDefaultProps'
import createMarkupSerializer from '../src/utils/createMarkupSerializer'
const serializer = createMarkupSerializer(DEFAULT_MENTION_PROPS.markup)
const person = {
  ...DEFAULT_MENTION_PROPS,
  definition: { kind: 'person', serializer },
  serializer,
  data: [],
}
function frame(value: string, start: number, end = start, config = [person]) {
  return { view: project(parse(value, config), false), selection: selection(start, end), config }
}
it('copies displayed selection, cuts an entire duplicate and identifies which was removed', () => {
  const before = frame('@[Ada](7)!@[Ada](7)', 1, 2)
  expect(copy(before)).toEqual({ text: 'd', markup: '@[Ada](7)' })
  expect(edit(before, { type: 'cut' })).toMatchObject({
    type: 'changed',
    cause: { type: 'cut' },
    doc: { value: '!@[Ada](7)' },
    selection: { start: 0, end: 0 },
    removedAtomic: [{ stored: { start: 0, end: 9 } }],
  })
})
it('treats a collapsed copy or cut within an atom as a no-op', () => {
  const before = frame('@[Ada](7)', 1)
  expect(copy(before)).toBeNull()
  expect(edit(before, { type: 'cut' })).toEqual({ type: 'unchanged' })
})
it('keeps literal replacement tokens and placeholders in writer arguments', () => {
  expect(serializer.insert({ id: '__display__', display: '$&' }).markup).toBe('@[$&](__display__)')
})
it('does not reinsert a removed atom’s CR and separates a surviving free CR from an LF', () => {
  expect(edit(frame('A\r@[Bob](7)\nC', 3, 4), { type: 'cut' })).toMatchObject({
    doc: { value: 'A\r\n\nC' },
    selection: { start: 2 },
  })
  expect(edit(frame('a@[B\rC](1)d', 3), { type: 'insert-text', text: '\n' })).toMatchObject({
    doc: { value: 'a\nd' },
  })
})

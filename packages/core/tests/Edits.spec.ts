import { describe, expect, it } from 'vitest'
import { edit, selection, copy, smallestChange } from '../src/engine/edits'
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
  expect(copy(before)).toEqual({
    text: 'd',
    markup: '@[Ada](7)',
    shown: { start: 0, end: 9 },
    offset: 1,
  })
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

it.each(['cut', 'paste', 'insert-text'] as const)(
  'carries hidden duplicates across a folded break during %s',
  (type) => {
    const hidden = '@[A](7)@[A](7)'
    const config = [{ ...person, displayTransform: () => '' }]
    const before = frame('x\r' + hidden + '\nZ', 1, 2, config)
    expect(copy(before)?.markup).toBe('\r')
    const text = type === 'cut' ? '' : 'y'
    const result = edit(before, type === 'cut' ? { type } : { type, text })
    expect(result).toMatchObject({
      type: 'changed',
      removedAtomic: [],
      doc: { value: 'x' + hidden + text + 'Z' },
      selection: selection(1 + text.length),
      splice: {
        replaced: { start: 1, end: 3 + hidden.length },
        inserted: { start: 1, end: 1 + text.length + hidden.length },
      },
    })
  }
)

it('does not guard a CR and transformed LF already folded before an invisible insertion', () => {
  const config = [
    { ...person, displayTransform: (id: string | number) => (id === '7' ? '\nAda' : '') },
  ]
  const before = frame('x\r@[Ada](7)', 2, 2, config)
  expect(edit(before, { type: 'insert-text', text: '@[H](9)' })).toMatchObject({
    type: 'changed',
    doc: { value: 'x\r@[H](9)@[Ada](7)' },
    view: { text: 'x\nAda' },
    selection: selection(2),
    removedAtomic: [],
  })
})

it('preserves an unspaced user mention when cutting text next to a spaced email template', () => {
  const userSerializer = createMarkupSerializer('@[__display__](user:__id__)')
  const spacedEmailSerializer = createMarkupSerializer('[__display__] (email:__id__)')
  const config = [
    {
      ...person,
      definition: { kind: 'user', serializer: userSerializer },
      serializer: userSerializer,
    },
    {
      ...person,
      definition: { kind: 'email', serializer: spacedEmailSerializer },
      serializer: spacedEmailSerializer,
    },
  ]
  const value = 'Note: [Draft [USD] @[John Doe](user:johndoe)] (email:joe@smoe.com)'
  // Plain text is `Note: [Draft [USD] John Doe] (email:joe@smoe.com)`; indices 7..8 select `D`.
  const before = frame(value, 7, 8, config)
  expect(before.view.text).toBe('Note: [Draft [USD] John Doe] (email:joe@smoe.com)')
  expect(edit(before, { type: 'cut' })).toMatchObject({
    type: 'changed',
    cause: { type: 'cut' },
    removedAtomic: [],
    doc: { value: 'Note: [raft [USD] @[John Doe](user:johndoe)] (email:joe@smoe.com)' },
    view: { text: 'Note: [raft [USD] John Doe] (email:joe@smoe.com)' },
  })
})

describe('smallestChange, for text whose caret is not known', () => {
  const change = (value: string, next: string) => {
    const found = smallestChange(frame(value, 0).view, next)
    return found && [found.selection.start, found.selection.end, found.selectionAfter.end]
  }

  it('finds an insertion, a deletion and a replacement', () => {
    expect(change('one two', 'one and two')).toEqual([4, 4, 8])
    expect(change('one and two', 'one two')).toEqual([4, 8, 4])
    expect(change('one two', 'one 2')).toEqual([4, 7, 5])
    expect(change('', 'new')).toEqual([0, 0, 3])
    expect(change('old', '')).toEqual([0, 3, 0])
    expect(change('same', 'same')).toBeNull()
  })

  it('puts a letter typed beside the same letter of a mention outside the mention', () => {
    // `A` before `Ada`: after the first `A` it would be inside the mention.
    expect(change('Hi @[Ada](7)', 'Hi AAda')).toEqual([3, 3, 4])
    expect(change('Hi @[Ada](7)', 'Hi Adaa')).toEqual([6, 6, 7])
    expect(change('@[Ada](7) and @[Ada](7)', 'Ada and Ada Ada')).toEqual([11, 11, 15])
  })

  it('takes a deleted letter from the text before a mention that starts with it', () => {
    expect(change('xA@[Ada](7)', 'xAda')).toEqual([1, 2, 1])
  })

  it('takes a whole mention before part of one with the text beside it', () => {
    // `Ab` and the `a` after it, with the mention deleted: `a` is left.
    expect(change('@[ab](7)a', 'a')).toEqual([0, 2, 0])
  })

  it('goes by what a change does to the mentions, not by how much is stored', () => {
    const short = createMarkupSerializer('<__display__|__id__>')
    const view = project(
      parse('aaaaa<aaaaaaaaaa|1>', [
        { ...person, definition: { kind: 'person', serializer: short }, serializer: short },
      ]),
      false
    )
    // Five of the fifteen deleted. The mention is stored in fewer characters than that.
    expect(smallestChange(view, 'a'.repeat(10))).toEqual({
      selection: { start: 0, end: 5 },
      selectionAfter: { start: 0, end: 0 },
    })
  })

  it('grows a change that ends inside an atomic mention to the mention bounds', () => {
    expect(change('Hi @[Ada](7)', 'Hi Adda')).toEqual([3, 6, 7])
    expect(change('Hi @[Ada](7)', 'Hi Aa')).toEqual([3, 6, 5])
    expect(change('Hi @[Ada](7)', 'Hi Alex')).toEqual([3, 6, 7])
    expect(change('Hi @[Ada](7)', 'Hi Anna')).toEqual([3, 6, 7])
    expect(change('Hi @[Ada](7)', 'Hi a')).toEqual([3, 6, 4])
    expect(change('Hi @[Ada](7)', 'Hi da')).toEqual([3, 6, 5])
    expect(change('Hi @[Ada](7)', 'Hi AAda!')).toEqual([3, 6, 8])
  })

  it('looks no further than the first place that replaces only text', () => {
    const run = 'a'.repeat(200_000)
    const started = performance.now()

    expect(change(run, `${run}a`)).toEqual([200_000, 200_000, 200_001])
    // After the mention is as good a place as before it.
    expect(change(`@[${run}](7)`, `a${run}`)).toEqual([200_000, 200_000, 200_001])
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('leaves a long mention by its start in time that grows with its length', () => {
    const run = 'a'.repeat(200_000)
    const started = performance.now()

    // The `a` reads as typed before the `b`, 200,000 places from where it replaces nothing.
    expect(change(`@[${run}b](7)`, `${run}ab`)).toEqual([0, 0, 1])
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

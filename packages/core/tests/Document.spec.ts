import { describe, expect, it } from 'vitest'
import {
  parse,
  project,
  toControl,
  positions,
  resolveRange,
  toPlain,
  toStored,
  type Plain,
  type Stored,
  type Control,
} from '../src/engine/document'
import { DEFAULT_MENTION_PROPS } from '../src/MentionDefaultProps'
import createMarkupSerializer from '../src/utils/createMarkupSerializer'

const serializer = createMarkupSerializer(DEFAULT_MENTION_PROPS.markup)
const person = {
  ...DEFAULT_MENTION_PROPS,
  definition: { kind: 'person', serializer },
  serializer,
  data: [],
}
const control = (start: number, end = start) => ({ start: start as Control, end: end as Control })

describe('document coordinates', () => {
  it.each([false, true])(
    'matches every prefix and preimage of the native projection (singleLine=%s)',
    (singleLine) => {
      const pieces = ['', '\r', '\n', '\r\n', 'x', '🙂']
      for (const a of pieces)
        for (const b of pieces)
          for (const c of pieces) {
            const text = a + b + c
            const doc = parse(text, [])
            const projection = project(doc, singleLine)
            const slow = (prefix: string) =>
              singleLine ? prefix.replace(/[\r\n]/g, '') : prefix.replace(/\r\n?/g, '\n')
            expect(projection.text).toBe(slow(text))
            const offsets = Array.from(
              { length: text.length + 1 },
              (_, i) => slow(text.slice(0, i)).length
            )
            for (const [i, offset] of offsets.entries()) {
              expect(toControl(projection, i as Plain)).toBe(offset)
              expect(positions(projection, offset as Control)).toEqual({
                first: offsets.indexOf(offset),
                last: offsets.lastIndexOf(offset),
              })
            }
          }
    }
  )
  it('widens atomic edits, keeps selection coverage and refuses query crossings', () => {
    const view = project(parse('@[Ada](7) @a\n\nZ', [person]), true)
    expect(resolveRange(view, control(1, 2), 'selection')).toEqual({
      stored: { start: 0, end: 9 },
      plain: { start: 1, end: 2 },
    })
    expect(resolveRange(view, control(1), 'edit')?.plain).toEqual({ start: 0, end: 3 })
    expect(resolveRange(view, control(0, 3), 'query')).toBeNull()
    expect(resolveRange(view, control(4, 6), 'query')?.stored).toEqual({ start: 10, end: 12 })
    expect(resolveRange(view, control(6), 'edit')?.stored.start).toBe(14)
    expect(resolveRange(view, control(7, 6), 'edit')).toBeNull()
    expect(toPlain(view.doc, 5 as Stored, 'end')).toBe(3)
    expect(toStored(view.doc, 1 as Plain, 'start')).toBe(0)
  })
  it('keeps invisible atoms on the earlier side of a caret', () => {
    const doc = parse('a@[Ada](7)b', [{ ...person, displayTransform: () => '' }])
    const view = project(doc, true)
    expect(resolveRange(view, control(1), 'edit')?.stored).toEqual({ start: 10, end: 10 })
    expect(resolveRange(view, control(0, 1), 'edit')?.stored.end).toBe(1)
    expect(resolveRange(view, control(0, 2), 'query')).toBeNull()
  })
  it('uses kind as a stable final tiebreaker and rejects invalid serializer matches', () => {
    const other = { ...person, definition: { kind: 'author', serializer } }
    for (const config of [
      [person, other],
      [other, person],
    ])
      expect(parse('@[Ada](7)', config).occurrences[0].kind).toBe('author')
    expect(() =>
      parse('abc', [
        {
          ...person,
          serializer: {
            ...serializer,
            findAll: () => [{ index: 1, markup: 'abc', id: '7', display: 'a' }],
          },
        },
      ])
    ).toThrow(/invalid mention/)
  })
})

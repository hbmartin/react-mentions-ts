import { createMarkupSerializer } from '../src'
import { DEFAULT_MENTION_PROPS } from '../src/MentionDefaultProps'
import { parse, project, resolveRange } from '../src/engine/document'
import { edit, selection } from '../src/engine/edits'

// Independent model. A token is one free code unit or an indivisible mention.
// Enumerating valid cuts in the token array avoids using any offset conversion
// or edit inference from the library to compute expected results.
const labels = ['Ada', '\nAda', 'A\r', '', '\n', 'B\r\nC']
const serializer = createMarkupSerializer('@[__display__](__id__)')
const config = [
  {
    ...DEFAULT_MENTION_PROPS,
    data: [],
    serializer,
    definition: { kind: 'person', serializer },
    displayTransform: (id: string | number) => labels[Number(id)],
  },
]
const atom = (id: number) => ({ raw: '@[x](' + String(id) + ')', shown: labels[id] })
const text = (c: string) => ({ raw: c, shown: c })
type Token = ReturnType<typeof text>
const raw = (parts: Token[]) => parts.map((p) => p.raw).join('')
function visible(parts: Token[], single: boolean) {
  const plain = parts.map((p) => p.shown).join('')
  return single ? plain.replace(/[\r\n]/g, '') : plain.replace(/\r\n?/g, '\n')
}

function cuts(parts: Token[], single: boolean) {
  return Array.from(
    { length: parts.length + 1 },
    (_, i) => visible(parts.slice(0, i), single).length
  )
}
function target(
  parts: Token[],
  edges: number[],
  start: number,
  end: number,
  single: boolean,
  purpose: 'edit' | 'delete' | 'selection' | 'query' = 'edit'
) {
  // Latest start, earliest end. If inside a token take the surrounding edges.
  const left = edges.filter((at) => at <= start).length - 1
  let right = edges.findIndex((at) => at >= end)
  if (start === end) right = Math.max(left, right)
  // A textarea owns both code units of a folded free-text break.
  if (
    !single &&
    edges[right] === end &&
    parts[right]?.raw === '\n' &&
    edges[right] === edges[right + 1]
  )
    right++
  // A single-line deletion that leaves nothing visible takes every hidden token too.
  if (
    single &&
    purpose === 'delete' &&
    start < end &&
    visible(parts.slice(0, left), single) === '' &&
    visible(parts.slice(right), single) === ''
  ) {
    return [0, parts.length]
  }
  return [left, right]
}

function verifyRanges(parts: Token[], single: boolean) {
  const edges = cuts(parts, single)
  const view = project(parse(raw(parts), config), single)
  expect(view.text).toBe(visible(parts, single))
  for (let start = 0; start <= view.text.length; start++) {
    for (let end = start; end <= view.text.length; end++) {
      const range = selection(start, end)
      for (const purpose of ['edit', 'delete', 'selection', 'query'] as const) {
        const [left, right] = target(parts, edges, start, end, single, purpose)
        const stored = {
          start: raw(parts.slice(0, left)).length,
          end: raw(parts.slice(0, right)).length,
        }
        const crosses = parts.slice(left, right).some((p) => p.raw !== p.shown)
        expect(
          resolveRange(view, range, purpose)?.stored,
          JSON.stringify({ parts, single, start, end, purpose })
        ).toEqual(purpose === 'query' && crosses ? undefined : stored)
      }
    }
  }
}

it('checks all range purposes on either side of transformed and hidden atoms', () => {
  for (const single of [true, false]) {
    for (const id of [0, 2, 3, 4, 5]) {
      for (const prefix of ['x', '\n']) {
        verifyRanges([text(prefix), atom(id), text('\n'), atom(0)], single)
      }
    }
  }
})
it('prefers an atomic edge at a CRLF spanning two tokens', () => {
  for (const id of [1, 4]) verifyRanges([text('x'), text('\r'), atom(id), text('!')], false)
})

it('agrees after every step of seeded mixed insert, paste, selection and owner replacement traces', () => {
  for (const single of [true, false]) {
    let seed = 271828
    const pick = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((n * seed) / 2 ** 32)
    }
    const initial = () => [text('a'), atom(pick(labels.length)), text('\n'), atom(0), text('b')]
    let parts = initial()
    let view = project(parse(raw(parts), config), single)
    for (let step = 0; step < 120; step++) {
      if (step % 8 === 0) {
        parts = initial()
        view = project(parse(raw(parts), config), single)
      }
      const edges = cuts(parts, single)
      const start = pick(view.text.length + 1)
      const end = start + pick(view.text.length - start + 1)
      const [left, right] = target(parts, edges, start, end, single)
      const inserted = pick(3) === 0 ? atom(pick(labels.length)) : text(pick(2) ? 'z' : '\n')
      const before = raw(parts)
      const removed = parts.splice(left, right - left, inserted)
      const result = edit(
        { view, config, selection: selection(start, end) },
        { type: step % 2 ? 'paste' : 'insert-text', text: inserted.raw }
      )
      if (before === raw(parts)) {
        expect(result.type).toBe('unchanged')
        continue
      }
      if (result.type !== 'changed') throw new Error('Missing edit at ' + String(step))
      view = result.view
      expect(view.doc.value).toBe(raw(parts))
      expect(view.text).toBe(visible(parts, single))
      expect(result.selection.end).toBe(visible(parts.slice(0, left + 1), single).length)
      expect(result.removedAtomic.map((o) => o.display)).toEqual(
        removed.filter((p) => p.shown !== p.raw).map((p) => p.shown)
      )
    }
  }
})

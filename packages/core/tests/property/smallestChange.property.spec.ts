import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import { parse, project } from '../../src/engine/document'
import type { Projection } from '../../src/engine/document'
import { edit, smallestChange } from '../../src/engine/edits'
import { DEFAULT_MENTION_PROPS } from '../../src/MentionDefaultProps'
import createMarkupSerializer from '../../src/utils/createMarkupSerializer'

// Contract (README "SSR and Next.js"): text typed before hydration is reported as one edit,
// with no caret to say where it went. `smallestChange` names that edit: the smallest change
// to the text, in the place where it does the least to the mentions.

// A mention stored in fewer characters than it shows, so that what is stored is no measure
// of what is shown.
const serializer = createMarkupSerializer('<__display__|__id__>')
const config = [
  { ...DEFAULT_MENTION_PROPS, definition: { kind: 'person', serializer }, serializer, data: [] },
]

// Few letters, so that a change often stands beside the letters it is made of.
const letters = fc.string({ unit: fc.constantFrom('a', 'b', ' '), maxLength: 5 })
const value = fc
  .array(
    fc.oneof(
      letters,
      letters.filter((display) => display !== '').map((display) => `<${display}|1>`)
    ),
    { maxLength: 5 }
  )
  .map((parts) => parts.join(''))

// The text after a change of the text shown: some of it replaced by other letters.
const changed = fc
  .tuple(value, fc.nat(), fc.nat(), letters)
  .map(([stored, from, length, text]) => {
    const view = project(parse(stored, config), false)
    const start = from % (view.text.length + 1)
    const end = Math.min(view.text.length, start + (length % 4))
    return { view, next: view.text.slice(0, start) + text + view.text.slice(end) }
  })
  .filter(({ view, next }) => next !== view.text)

const named = (view: Projection, next: string) => {
  const change = smallestChange(view, next)
  if (!change) {
    throw new Error('No change was found')
  }
  return change
}

// What a change in one place does to the mentions: 0 when it touches none, 1 when it takes
// whole ones, 2 when it ends inside one, which then goes with it. These texts have no line
// breaks, so a place in the text shown is the same place in the plain text.
const cost = (view: Projection, start: number, end: number): number => {
  const mentions = view.doc.occurrences.map((mention) => mention.plain)
  const cut = (at: number) => mentions.some((mention) => mention.start < at && at < mention.end)
  if (start === end) {
    return cut(start) ? 2 : 0
  }
  if (!mentions.some((mention) => mention.start < end && start < mention.end)) {
    return 0
  }
  return cut(start) || cut(end) ? 2 : 1
}

// Every place the same change could stand in: from the longest start that the two texts
// share, one to the left for as long as the text there allows.
const places = (old: string, next: string) => {
  let start = 0
  while (start < old.length && start < next.length && old[start] === next[start]) {
    start += 1
  }
  let end = old.length
  let caret = next.length
  while (end > start && caret > start && old[end - 1] === next[caret - 1]) {
    end -= 1
    caret -= 1
  }
  const found = [{ start, end, caret }]
  while (start > 0 && old[end - 1] === next[caret - 1]) {
    start -= 1
    end -= 1
    caret -= 1
    found.push({ start, end, caret })
  }
  return found
}

describe('smallestChange', () => {
  test.prop([changed])('names a change that gives the new text', ({ view, next }) => {
    const { selection: before, selectionAfter } = named(view, next)

    expect(
      view.text.slice(0, before.start) +
        next.slice(before.start, selectionAfter.end) +
        view.text.slice(before.end)
    ).toBe(next)
  })

  test.prop([changed])(
    'names the smallest one, in the first place that does the least to the mentions, grown to atomic bounds',
    ({ view, next }) => {
      const found = places(view.text, next)
      const costs = found.map((place) => cost(view, place.start, place.end))
      const least = Math.min(...costs)
      const picked = found[costs.indexOf(least)]
      const { selection: before, selectionAfter } = named(view, next)

      if (least < 2) {
        expect({ start: before.start, end: before.end, caret: selectionAfter.end }).toEqual(picked)
      } else {
        const mentions = view.doc.occurrences.map((mention) => mention.plain)
        const startMention = mentions.find(
          (mention) => mention.start < picked.start && picked.start < mention.end
        )
        const endMention = mentions.find(
          (mention) => mention.start < picked.end && picked.end < mention.end
        )
        const expectedStart = startMention ? startMention.start : picked.start
        const expectedEnd = endMention ? endMention.end : picked.end
        expect({ start: before.start, end: before.end, caret: selectionAfter.end }).toEqual({
          start: expectedStart,
          end: expectedEnd,
          caret: picked.caret + expectedEnd - picked.end,
        })
        expect(cost(view, before.start, before.end)).toBeLessThan(2)
      }
    }
  )

  test.prop([changed])(
    'always gives the exact new text through `edit`, preserving untouched mentions',
    ({ view, next }) => {
      const least = Math.min(
        ...places(view.text, next).map((place) => cost(view, place.start, place.end))
      )
      const change = named(view, next)
      const result = edit(
        { view, config, selection: change.selection },
        { type: 'input', textAfter: next, selectionAfter: change.selectionAfter, composing: false }
      )

      if (result.type !== 'changed') {
        throw new Error(`The edit was ${result.type}`)
      }
      expect(project(result.doc, false).text).toBe(next)
      if (least === 0) {
        expect(result.removedAtomic).toEqual([])
        expect(result.doc.occurrences).toHaveLength(view.doc.occurrences.length)
      }
    }
  )
})

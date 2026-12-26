import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import { carryCaret } from '../../src/engine/adapter'
import type { Control } from '../../src/engine/document'
import { TRICKY_FRAGMENTS } from './arbitraries/text'

// carryCaret: where a caret in one text belongs in the text an app put in its place.

const text = fc
  .array(fc.constantFrom(...TRICKY_FRAGMENTS, 'a', 'A', 'b', ' ', 'İ', 'i\u0307', 'ß', 'SS'), {
    maxLength: 6,
  })
  .map((parts) => parts.join(''))
const place = (before: string) => before.length as Control
const fold = (value: string) => value.toLowerCase()

describe('carryCaret', () => {
  test.prop([text, text])('leaves a caret where it is in an unchanged text', (before, after) => {
    expect(carryCaret(before + after, place(before), before + after)).toBe(before.length)
  })

  test.prop([text, text, text])('follows the text after it', (before, after, other) => {
    expect(carryCaret(before + after, place(before), other + after)).toBe(other.length)
  })

  it('is nowhere when the other case of a letter has another length and neither side is left', () => {
    expect(carryCaret('aİ', place('a'), 'i\u0307')).toBeNull()
  })

  test.prop([text, text, text])(
    'is in the new text beside what it was beside, or nowhere',
    (before, after, next) => {
      const at = carryCaret(before + after, place(before), next)
      if (at === null) {
        // A letter whose cases differ in length, as İ and i̇ do, can't be placed by its length.
        const end = next.slice(Math.max(0, next.length - after.length))
        expect(end.length === after.length && fold(end) === fold(after)).toBe(false)
        expect(fold(next.slice(0, before.length))).not.toBe(fold(before))
        return
      }
      expect(at).toBeGreaterThanOrEqual(0)
      expect(at).toBeLessThanOrEqual(next.length)
      expect([
        fold(next.slice(at)) === fold(after),
        fold(next.slice(0, at)) === fold(before),
      ]).toContain(true)
    }
  )
})

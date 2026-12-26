import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import { carryCaret } from '../../src/engine/adapter'
import type { Control } from '../../src/engine/document'
import { TRICKY_FRAGMENTS } from './arbitraries/text'

// carryCaret: where a caret in one text belongs in the text an app put in its place.

// Letters whose case depends on their place (Σ) or changes their length (İ, ß).
const LETTERS = ['a', 'A', 'b', ' ', 'σ', 'ς', 'Σ', 'İ', 'i\u0307', 'ı', 'ß', 'ẞ', 'SS']
const text = fc
  .array(fc.constantFrom(...TRICKY_FRAGMENTS, ...LETTERS), { maxLength: 6 })
  .map((parts) => parts.join(''))
const place = (before: string) => before.length as Control
const fold = (value: string) => value.toLowerCase().toUpperCase()

describe('carryCaret', () => {
  test.prop([text, text])('leaves a caret where it is in an unchanged text', (before, after) => {
    expect(carryCaret(before + after, place(before), before + after)).toBe(before.length)
  })

  test.prop([text, text, text])('follows the text after it', (before, after, other) => {
    expect(carryCaret(before + after, place(before), other + after)).toBe(other.length)
  })

  test.prop([text, text, fc.constantFrom('toUpperCase' as const, 'toLowerCase' as const)])(
    'stays between the same letters in another case',
    (before, after, change) => {
      const [start, end] = [before[change]().length, after[change]().length]
      fc.pre(start === before.length || end === after.length)
      expect(carryCaret(before + after, place(before), (before + after)[change]())).toBe(start)
    }
  )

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

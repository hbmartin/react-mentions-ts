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
const endsInSpace = (value: string) => /[^\S\n]$/.test(value)

describe('carryCaret', () => {
  test.prop([text, text])('leaves a caret where it is in an unchanged text', (before, after) => {
    expect(carryCaret(before + after, place(before), before + after)).toBe(before.length)
  })

  test.prop([text, text, text])('follows non-empty text after it', (before, after, other) => {
    fc.pre(after.length > 0)
    expect(carryCaret(before + after, place(before), other + after)).toBe(other.length)
  })

  test.prop([text, text])('stays before text appended at the end', (before, appended) => {
    fc.pre(before.length > 0 && !endsInSpace(appended))
    expect(carryCaret(before, place(before), before + appended)).toBe(before.length)
  })

  test.prop([text, text, fc.constantFrom(' ', '\t', '\u00a0')])(
    'goes after text appended at the end that ends in a space',
    (before, appended, space) => {
      const next = before + appended + space
      expect(carryCaret(before, place(before), next)).toBe(next.length)
    }
  )

  test.prop([text, text, text])(
    'stays at the start when what followed it loses its start or its end',
    (start, kept, end) => {
      expect(carryCaret(start + kept + end, place(''), kept)).toBe(0)
    }
  )

  test.prop([text, text, text])(
    'has a place at the start when what followed it still starts alike',
    (start, after, other) => {
      fc.pre(start.length > 0)
      expect(carryCaret(start + after, place(''), start + other)).not.toBeNull()
    }
  )

  test.prop([text, text, text])(
    'follows non-empty text before it when what followed it is gone',
    (before, after, other) => {
      fc.pre(before.length > 0 && after.length > 0)
      const tail = (before + other).slice(Math.max(0, before.length + other.length - after.length))
      fc.pre(!(tail.length === after.length && fold(tail) === fold(after)))
      expect(carryCaret(before + after, place(before), before + other)).toBe(before.length)
    }
  )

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

  it('is nowhere at the start when what followed it is gone', () => {
    expect(carryCaret('b', place(''), '(b)')).toBeNull()
    expect(carryCaret('bc', place(''), 'XYZ')).toBeNull()
  })

  it('stays before text appended at the end of a string', () => {
    expect(carryCaret('abx', place('abx'), 'abx!')).toBe(3)
    expect(carryCaret('5', place('5'), '5%')).toBe(1)
    expect(carryCaret('ab', place('ab'), 'ab\n')).toBe(2)
  })

  it('goes after text appended at the end that ends in a space', () => {
    expect(carryCaret('a,', place('a,'), 'a, ')).toBe(3)
    expect(carryCaret('- a\n', place('- a\n'), '- a\n- ')).toBe(6)
  })

  it('stays at the start when the text after it is trimmed or changed further on', () => {
    expect(carryCaret(',234', place(''), '234')).toBe(0)
    expect(carryCaret(' bc', place(''), 'BC')).toBe(0)
    expect(carryCaret('bc (3)', place(''), 'bc (2)')).toBe(0)
    expect(carryCaret('ß', place(''), 'SS')).toBe(0)
    expect(carryCaret('bc', place(''), '')).toBe(0)
  })

  test.prop([text, text, text])(
    'is in the new text beside what it was beside, or nowhere',
    (before, after, next) => {
      const at = carryCaret(before + after, place(before), next)
      if (at === null) {
        expect(after.length).toBeGreaterThan(0)
        // A letter whose cases differ in length, as İ and i̇ do, can't be placed by its length.
        const end = next.slice(Math.max(0, next.length - after.length))
        expect(end.length === after.length && fold(end) === fold(after)).toBe(false)
        if (before.length > 0) {
          expect(fold(next.slice(0, before.length))).not.toBe(fold(before))
        }
        return
      }
      expect(at).toBeGreaterThanOrEqual(0)
      expect(at).toBeLessThanOrEqual(next.length)
      expect([
        after.length > 0 && fold(next.slice(at)) === fold(after),
        before.length > 0 && fold(next.slice(0, at)) === fold(before),
        after.length === 0 && at === next.length,
        at === 0 && fold(next).codePointAt(0) === fold(after).codePointAt(0),
        at === 0 && fold(after).includes(fold(next)),
      ]).toContain(true)
    }
  )
})

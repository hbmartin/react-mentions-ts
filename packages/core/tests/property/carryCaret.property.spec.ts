import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import { carryCaret, reconcile } from '../../src/engine/adapter'
import { parse, project, type Control } from '../../src/engine/document'
import { selection } from '../../src/engine/edits'
import { TRICKY_FRAGMENTS } from './arbitraries/text'

// carryCaret: where a caret in one text belongs in the text an app put in its place.

// Letters whose case depends on their place (Σ) or changes their length (İ, ß).
const LETTERS = ['a', 'A', 'b', ' ', 'σ', 'ς', 'Σ', 'İ', 'i\u0307', 'ı', 'ß', 'ẞ', 'SS']
const text = fc
  .array(fc.constantFrom(...TRICKY_FRAGMENTS, ...LETTERS), { maxLength: 6 })
  .map((parts) => parts.join(''))
const place = (before: string) => before.length as Control
const fold = (value: string) => value.toLowerCase().toUpperCase()
const bare = (value: string) => value.replaceAll(/[\p{P}\s]/gu, '')
const endsInHorizontalSpace = (value: string) => /[\t\p{Zs}]$/u.test(value)

describe('carryCaret', () => {
  test.prop([text, text])('leaves a caret where it is in an unchanged text', (before, after) => {
    expect(carryCaret(before + after, place(before), before + after)).toBe(before.length)
  })

  test.prop([text, text, text])('follows non-empty text after it', (before, after, other) => {
    fc.pre(after.length > 0)
    expect(carryCaret(before + after, place(before), other + after)).toBe(other.length)
  })

  test.prop([text, text])('stays before text appended at the end', (before, appended) => {
    fc.pre(before.length > 0 && !endsInHorizontalSpace(appended))
    expect(carryCaret(before, place(before), before + appended)).toBe(before.length)
  })

  test.prop([text, text, fc.constantFrom(' ', '\t', '\u00a0', '\u2003')])(
    'goes after text appended at the end that ends in a horizontal space',
    (before, appended, space) => {
      const next = before + appended + space
      expect(carryCaret(before, place(before), next)).toBe(next.length)
    }
  )

  test.prop([text, text, text])(
    'stays at the start when what followed it is trimmed from either end',
    (start, kept, end) => {
      expect(carryCaret(start + kept + end, place(''), kept)).toBe(0)
    }
  )

  test.prop([text, text, text])(
    'stays at the start when text is put in or cut from what followed it, past its first letter',
    (start, middle, end) => {
      const [long, short] = [start + middle + end, start + end]
      fc.pre(middle.length > 0 && bare(start.slice(0, 1)) !== '')
      fc.pre(Array.from(bare(fold(short))).length > 2)
      expect(carryCaret(long, place(''), short)).toBe(0)
      // Text put in that repeats what is there can also be read as put before it.
      fc.pre(fold(long.slice(-short.length)) !== fold(short))
      expect(carryCaret(short, place(''), long)).toBe(0)
    }
  )

  test.prop([
    fc.stringMatching(/^\d{2,16}$/),
    fc.integer({ min: 1, max: 5 }),
    fc.integer({ min: 1, max: 5 }),
    fc.constantFrom(' ', '-', '.', '/', '\u00a0'),
  ])('stays at the start when a number is grouped anew', (digits, from, to, separator) => {
    const grouped = (size: number) =>
      digits.replaceAll(new RegExp(`\\d{${size}}(?=\\d)`, 'g'), `$&${separator}`)
    expect(carryCaret(grouped(from), place(''), grouped(to))).toBe(0)
  })

  test.prop([fc.stringMatching(/^[-*>.( ]{1,4}[a-z\d]$/), text, text])(
    'stays at the start when text that starts with punctuation is changed after its first letter',
    (start, before, after) => {
      fc.pre(!fold(start + after).endsWith(fold(start + before)))
      expect(carryCaret(start + before, place(''), start + after)).toBe(0)
    }
  )

  test.prop([fc.stringMatching(/^[a-z\d]{1,6}$/), fc.integer({ min: 1, max: 3 })])(
    'is nowhere at the start of text in brackets that a mask wraps again',
    (inner, depth) => {
      const wrapped = `${'('.repeat(depth)}${inner}${')'.repeat(depth)}`
      expect(carryCaret(wrapped, place(''), `(${wrapped})`)).toBeNull()
      expect(carryCaret(wrapped, place(''), `(${[...wrapped].join('-')})`)).toBeNull()
    }
  )

  test.prop([text, text])(
    'stays at the start when text is appended after what followed it',
    (after, appended) => {
      fc.pre(after.length > 0 && appended.length > 0)
      const next = after + appended
      const tail = next.slice(next.length - after.length)
      fc.pre(fold(tail) !== fold(after))
      expect(carryCaret(after, place(''), next)).toBe(0)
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

  it('is nowhere at the start when what followed it is replaced or wrapped', () => {
    expect(carryCaret('b', place(''), '(b)')).toBeNull()
    expect(carryCaret('(b)', place(''), '((b))')).toBeNull()
    expect(carryCaret('(b)', place(''), '((-b-))')).toBeNull()
    expect(carryCaret('bc', place(''), 'XYZ')).toBeNull()
    expect(carryCaret('bc', place(''), 'banana')).toBeNull()
    expect(carryCaret(' bc', place(''), ' XYZ')).toBeNull()
    expect(carryCaret('İx', place(''), 'IYZ')).toBeNull()
    expect(carryCaret('e\u0301x', place(''), 'eXYZ')).toBeNull()
    // The two emoji start with the same half of a surrogate pair.
    expect(carryCaret('😀bc', place(''), '😁bc')).toBeNull()
    expect(carryCaret('a😀 draft', place(''), 'a😁 done')).toBeNull()
    expect(carryCaret('(x))', place(''), '((-x-)-))')).toBeNull()
    expect(carryCaret('()', place(''), '((-))')).toBeNull()
    // One letter is left, by chance.
    expect(carryCaret('b.', place(''), 'banana')).toBeNull()
  })

  it('stays before non-space text, line breaks, and BOM appended at the end of a string', () => {
    expect(carryCaret('abx', place('abx'), 'abx!')).toBe(3)
    expect(carryCaret('5', place('5'), '5%')).toBe(1)
    expect(carryCaret('ab', place('ab'), 'ab\n')).toBe(2)
    expect(carryCaret('ab', place('ab'), 'ab\r')).toBe(2)
    expect(carryCaret('ab', place('ab'), 'ab\u2028')).toBe(2)
    expect(carryCaret('ab', place('ab'), 'ab\u2029')).toBe(2)
    expect(carryCaret('ab', place('ab'), 'ab\f')).toBe(2)
    expect(carryCaret('ab', place('ab'), 'ab\v')).toBe(2)
    expect(carryCaret('ab', place('ab'), 'ab\ufeff')).toBe(2)
  })

  it('goes after text appended at the end that ends in a horizontal space', () => {
    expect(carryCaret('a,', place('a,'), 'a, ')).toBe(3)
    expect(carryCaret('- a\n', place('- a\n'), '- a\n- ')).toBe(6)
    expect(carryCaret('a,', place('a,'), 'a,\u2003')).toBe(3)
  })

  it('stays at the start when the text after it is trimmed or changed further on', () => {
    expect(carryCaret(',234', place(''), '234')).toBe(0)
    expect(carryCaret(' bc', place(''), 'BC')).toBe(0)
    expect(carryCaret(' bc ', place(''), 'bc')).toBe(0)
    expect(carryCaret('bc', place(''), 'bc!')).toBe(0)
    expect(carryCaret('bc (3)', place(''), 'bc (2)')).toBe(0)
    expect(carryCaret('teh cat', place(''), 'the cat')).toBe(0)
    expect(carryCaret('a😀 draft', place(''), 'a😀 done')).toBe(0)
    expect(carryCaret('xyz', place(''), 'x-yz')).toBe(0)
    expect(carryCaret('bc', place(''), 'b-c')).toBe(0)
    expect(carryCaret('teh cat...', place(''), 'the cat...')).toBe(0)
    expect(carryCaret('i ma', place(''), 'i am')).toBe(0)
    expect(carryCaret('- call  Sam...', place(''), '- call Sam...')).toBe(0)
    expect(carryCaret('- hte cat...', place(''), '- the cat...')).toBe(0)
    expect(carryCaret(':) helo', place(''), ':) hello')).toBe(0)
    expect(carryCaret('😀😀 x', place(''), '😀😀 y')).toBe(0)
    expect(carryCaret('i there :)', place(''), 'i there 🙂')).toBe(0)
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
        } else {
          expect(fold(next).startsWith(fold(after))).toBe(false)
          expect(fold(after).includes(fold(next))).toBe(false)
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

  test.prop([text, text, text, text])(
    'keeps any non-empty selection in place when the owner keeps the text and appends more',
    (prefix, selected, suffix, appended) => {
      fc.pre(selected.length > 0 && appended.length > 0)
      // Normalize \r like a textarea control so projected control offsets match string offsets.
      const clean = (s: string) => s.replaceAll(/\r\n?/g, '\n')
      const proposed = clean(prefix + selected + suffix)
      const added = clean(appended)
      fc.pre(added.length > 0)
      const start = clean(prefix).length
      const end = start + clean(selected).length
      fc.pre(start < end)
      const baseDoc = parse(`${proposed}__base`, [])
      const baseView = project(baseDoc, false)
      const propDoc = parse(proposed, [])
      const propView = project(propDoc, false)
      const nextDoc = parse(proposed + added, [])
      const range = selection(start, end)
      const result = reconcile(
        { view: baseView, selection: range },
        {
          base: baseView,
          change: {
            type: 'changed',
            doc: propDoc,
            view: propView,
            selection: range,
            restoreSelection: false,
            queries: 'refresh',
            cause: { type: 'input' },
            removedAtomic: [],
            splice: {
              replaced: { start: 0 as never, end: 0 as never },
              inserted: { start: 0 as never, end: 0 as never },
            },
          },
          target: {},
        },
        nextDoc,
        false,
        range
      )
      expect(result.restore).toEqual(range)
      expect(result.dropped).toBe(false)
    }
  )
})

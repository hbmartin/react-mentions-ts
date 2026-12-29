import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import { reconcile } from '../../src/engine/adapter'
import { carryCaret } from '../../src/engine/carryCaret'
import { parse, project, type Control } from '../../src/engine/document'
import { selection } from '../../src/engine/edits'
import { TRICKY_FRAGMENTS } from './arbitraries/text'

// carryCaret: where a caret in one text belongs in the text an app put in its place.

// Letters whose case depends on their place (Σ) or changes their length (İ, ß),
// plus punctuation/symbols, quotes, emoji selectors, and astral pairs sharing high/low surrogates.
const LETTERS = [
  'a',
  'A',
  'b',
  ' ',
  '-',
  '.',
  '(',
  ')',
  '[',
  ']',
  '#',
  '>',
  '+',
  ':',
  '\\',
  '~',
  '*',
  '_',
  '`',
  'x',
  '1',
  '2',
  '9',
  '𝟙',
  '𝟚',
  '$',
  '€',
  "'",
  '"',
  '“',
  '”',
  'σ',
  'ς',
  'Σ',
  'İ',
  'i\u0307',
  'ı',
  'ß',
  'ẞ',
  'SS',
  '😁',
  '🚀',
  '🪀',
  '\uFE0E',
  '\uFE0F',
  '\u20E3',
  '\u{10100}',
  '\u{10101}',
  '\u{1F3FB}',
  '\u{1F3FF}',
]
const text = fc
  .array(fc.constantFrom(...TRICKY_FRAGMENTS, ...LETTERS), { maxLength: 6 })
  .map((parts) => parts.join(''))
const place = (before: string) => before.length as Control
const fold = (value: string) => value.toLowerCase().toUpperCase()
// The letters and digits of a text, and the text up to the space after its first word.
const lettersOf = (value: string) => fold(value).match(/[\p{L}\p{N}]/gu) ?? []
const squash = (value: string) =>
  fold(value)
    .replaceAll(/[\uFE0E\uFE0F\u20E3]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(/['\p{Pi}\p{Pf}\u201A\u201E]/gu, '"')
const untick = (value: string) => value.replace(/^([> ]*(?:[-*+] )?)\[X\](?= |$)/u, '$1[ ]')
const openingOf = (value: string) =>
  /^[^\p{L}\p{N}]*[\p{L}\p{N}]\S* /u.exec(untick(squash(value)))?.[0]
const leadText = (value: string) =>
  /^[\p{P}\p{Sm}\p{Sc}\p{Sk}\p{Cf}\p{M}\s]*/u.exec(value)?.[0] ?? ''
const withoutLead = (value: string) => value.slice(leadText(value).length)
const firstCode = (value: string) => value.codePointAt(0)
const sharedContentCount = (left: string, right: string) => {
  const counts = new Map<string, number>()
  for (const ch of left.match(/[\p{L}\p{N}\p{So}]/gu) ?? []) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let sharedCount = 0
  for (const ch of right.match(/[\p{L}\p{N}\p{So}]/gu) ?? []) {
    const remaining = counts.get(ch) ?? 0
    if (remaining > 0) {
      counts.set(ch, remaining - 1)
      sharedCount += 1
    }
  }
  return sharedCount
}
// Characters that become one with the one before them, or with the one after them.
const JOINS_BEFORE = /^[\p{M}\p{Regional_Indicator}\u200D\u{1F3FB}-\u{1F3FF}]/u
const JOINS_AFTER = /[\p{Regional_Indicator}\u200D]$/u
const fuse = (left: string, right: string) => JOINS_AFTER.test(left) || JOINS_BEFORE.test(right)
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
      fc.pre(middle.length > 0 && lettersOf(start).length > 0 && lettersOf(short).length > 2)
      // What is put in or cut stands on its own: it is no part of the characters beside it.
      fc.pre(!fuse(start, middle) && !fuse(middle, end) && !fuse(start, end))
      expect(carryCaret(long, place(''), short)).toBe(0)
      // Text put in that repeats what is there can also be read as put before it.
      fc.pre(fold(long.slice(-short.length)) !== fold(short))
      expect(carryCaret(short, place(''), long)).toBe(0)
    }
  )

  test.prop([
    fc.stringMatching(/^\d{3,16}$/),
    fc.integer({ min: 1, max: 5 }),
    fc.integer({ min: 1, max: 5 }),
    fc.constantFrom(' ', '-', '.', '/', '\u00a0'),
    fc.constantFrom('', '- ', '((', '+', '$'),
  ])(
    'stays at the start when a number is grouped anew, including after deleting its first digit',
    (digits, from, to, separator, prefix) => {
      fc.pre(from !== to)
      const grouped = (raw: string, size: number) =>
        prefix + raw.replaceAll(new RegExp(`\\d{${size}}(?=\\d)`, 'g'), `$&${separator}`)
      expect(carryCaret(grouped(digits, from), place(''), grouped(digits, to))).toBe(0)
      // Deleting the leading digit leaves a short first group before the owner regroups.
      const afterDelete =
        prefix +
        digits
          .replaceAll(new RegExp(`\\d{${from}}(?=\\d)`, 'g'), `$&${separator}`)
          .slice(1)
          .replace(new RegExp(`^\\${separator}`), '')
      expect(carryCaret(afterDelete, place(''), grouped(digits.slice(1), from))).toBe(0)
    }
  )

  test.prop([fc.stringMatching(/^[-*>.(+$ ]{1,4}(?:[a-z\d]{2}|[a-z\d] )$/), text, text])(
    'stays at the start when text that starts with punctuation or symbols keeps its opening word',
    (start, before, after) => {
      fc.pre(!fold(start + after).endsWith(fold(start + before)))
      // Ensure `before`/`after` don't fuse into the last character of `start` via combining marks.
      fc.pre(
        !/^[\p{M}\u{1F3FB}-\u{1F3FF}]/u.test(before) && !/^[\p{M}\u{1F3FB}-\u{1F3FF}]/u.test(after)
      )
      expect(carryCaret(start + before, place(''), start + after)).toBe(0)
    }
  )

  test.prop([
    fc.stringMatching(/^[-*>.(+$ ]{0,3}[a-z\d]$/),
    fc.stringMatching(/^[a-z]{1,4}$/),
    fc.stringMatching(/^[a-z]{1,4}$/),
    fc.stringMatching(/^[a-z\d]{2,4}[.!?)\s]{1,4}$/),
  ])(
    'stays at the start when text ending in punctuation changes only in the middle',
    (lead, middleBefore, middleAfter, tail) => {
      fc.pre(middleBefore !== middleAfter)
      // Text put in that repeats the original text can also be read as prepended before it.
      fc.pre(!fold(lead + middleAfter + tail).endsWith(fold(lead + middleBefore + tail)))
      expect(carryCaret(lead + middleBefore + tail, place(''), lead + middleAfter + tail)).toBe(0)
    }
  )

  test.prop([
    fc.stringMatching(/^[-*>.(# ]{1,3}$/),
    fc.stringMatching(/^[a-z]{1,3}$/),
    fc.stringMatching(/^[a-z\d]{2,6}[.!) ]{0,3}$/),
  ])(
    'stays at the start when text is put in or cut right after the punctuation or spaces there',
    (lead, middle, rest) => {
      const [long, short] = [lead + middle + rest, lead + rest]
      expect(carryCaret(long, place(''), short)).toBe(0)
      expect(carryCaret(short, place(''), long)).toBe(0)
    }
  )

  const CLEANUPS: ReadonlyArray<
    readonly [string, readonly string[], readonly string[], (value: string) => string]
  > = [
    [
      'white space is collapsed',
      ['', '-', '- ', '-\t', '-\n\n', '  '],
      ['  ', '\t', '\u00a0 '],
      (value) => value.replaceAll(/\s+/g, ' '),
    ],
    [
      'quotation marks are curled',
      ['', '- '],
      [' "', '" ', " '"],
      (value) => value.replaceAll(/"([^"]*)"/g, '\u201C$1\u201D').replaceAll("'", '\u2019'),
    ],
    [
      'quotation marks are low and high',
      ['', '- '],
      [' "', '" '],
      (value) => value.replaceAll(/"([^"]*)"/g, '\u201E$1\u201C'),
    ],
    [
      'a space follows a list or heading mark',
      ['-', '*', '>', '#'],
      [' ', '  '],
      (value) => value.replace(/^([-*>#])(?=\S)/, '$1 '),
    ],
    [
      'a box is ticked',
      ['- [ ] ', '* [ ] ', '+ [ ] ', '[ ] '],
      [' '],
      (value) => value.replace('[ ]', '[x]'),
    ],
    [
      'a box is cleared',
      ['- [x] ', '* [x] ', '+ [x] ', '[x] '],
      [' '],
      (value) => value.replace('[x]', '[ ]'),
    ],
    [
      'characters are escaped',
      ['', '- '],
      ['&', '<', '>', ' & ', ' < '],
      (value) =>
        value
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
          .replaceAll('"', '&quot;'),
    ],
    [
      'an emoji gets its color',
      ['\u2764 ', '- \u2764 '],
      [' ', ' \u2764 '],
      (value) => value.replaceAll('\u2764', '\u2764\uFE0F'),
    ],
  ]
  test.prop([
    fc.constantFrom(...CLEANUPS),
    fc.nat(),
    fc.nat(),
    fc.array(fc.stringMatching(/^[a-z]{1,6}$/), { minLength: 1, maxLength: 4 }),
    fc.constantFrom('', '.', '...', '"', '  '),
  ])(
    'stays at the start of text that is only tidied',
    ([_name, leads, betweens, cleanup], leadIndex, betweenIndex, words, end) => {
      const lead = leads[leadIndex % leads.length]
      const between = betweens[betweenIndex % betweens.length]
      const value = lead + words.join(between) + end
      expect(carryCaret(value, place(''), cleanup(value))).toBe(0)
    }
  )

  test.prop([
    fc.integer({ min: 1, max: 9999 }),
    fc.constantFrom('\u20AC', '\u20BD', '\u00A2', '%', 'kr'),
    fc.constantFrom('', ' ', '\u00a0'),
    fc.constantFrom('.00 ', ',00 ', ',00\u00a0', '.00', ',00', ' '),
  ])(
    'stays at the start of an amount that gets decimals or a space before its unit',
    (amount, unit, space, decimals) => {
      expect(carryCaret(`${amount}${space}${unit}`, place(''), `${amount}${decimals}${unit}`)).toBe(
        0
      )
    }
  )

  test.prop([
    fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 2, maxLength: 3 }),
    fc.constantFrom(':', '/', '.', '-'),
  ])('stays at the start of a time or date whose later parts get a zero', (parts, separator) => {
    const [first, ...rest] = parts
    const short = parts.join(separator)
    const long = [first, ...rest.map((part) => `0${part}`)].join(separator)
    expect(carryCaret(short, place(''), long)).toBe(0)
    expect(carryCaret(long, place(''), short)).toBe(0)
  })

  test.prop([
    fc.integer({ min: 1000, max: 99_999_999 }),
    fc.constantFrom(',', '.', ' ', '\u00a0', '\u2019'),
    fc.constantFrom('', '.00', ',00'),
    fc.constantFrom('', ' ', '\u00a0'),
    fc.constantFrom('USD', 'kr', 'kg', 'AM', '%', '\u20AC', 'm²', 'm2'),
    fc.constantFrom('', '$', '- ', '+'),
  ])(
    'stays at the start of a number that is grouped and gets a unit',
    (amount, separator, decimals, space, unit, lead) => {
      const grouped = String(amount).replaceAll(/\B(?=(?:\d{3})+$)/g, separator)
      const next = lead + grouped + decimals + space + unit
      expect(carryCaret(lead + String(amount), place(''), next)).toBe(0)
    }
  )

  // Digit zeros of ASCII, Arabic, Persian, Devanagari, Bengali, Tibetan, Burmese, Adlam and
  // double-struck, which follow other digits.
  test.prop([
    fc.constantFrom(0x30, 0x6_60, 0x6_f0, 0x9_66, 0x9_e6, 0xf_20, 0x10_40, 0x1_e9_50, 0x1_d7_d8),
    fc.integer({ min: 1, max: 9 }),
    fc.integer({ min: 1, max: 9 }),
    fc.constantFrom('.', ',', '\u066B'),
    fc.constantFrom('/', ':', '-'),
  ])(
    'stays at the start when zeros of any script are put in or taken out',
    (zero, first, second, point, separator) => {
      const [none, one, two] = [0, first, second].map((digit) => String.fromCodePoint(zero + digit))
      for (const [short, long] of [
        [`${one} \u20AC`, `${one}${point}${none}${none} \u20AC`],
        [`${one}${separator}${two}`, `${one}${separator}${none}${two}`],
        [`A-${two}`, `A-${none}${none}${two}`],
        [`${one}${two}${one}${two}`, `${one}\u066C${two}${one}${two}${point}${none}${none}`],
      ]) {
        expect(carryCaret(short, place(''), long)).toBe(0)
        expect(carryCaret(long, place(''), short)).toBe(0)
      }
    }
  )

  test.prop([
    fc.constantFrom('', '- ', '* ', '+ ', '> - '),
    fc.constantFrom(...' x-/~>*!?'),
    fc.constantFrom(...' x-/~>*!?'),
    fc.stringMatching(/^[a-z]{1,6}(?: [a-z]{1,6}){0,2}$/),
    fc.constantFrom('', 'TODO: ', '(urgent) ', '✅ ', '**Now** '),
    fc.constantFrom('', '~~', '**', '__', '*', '_', '`', '***', '~~**', '~~***'),
    fc.constantFrom('', '!', ' (done)'),
  ])(
    'stays at the start of a task whose box, label, look or end changes',
    (lead, was, now, task, label, look, end) => {
      // One letter behind a label can be there by chance.
      fc.pre(label === '' || task.length > 1)
      const close = [...look].toReversed().join('')
      const before = `${lead}[${was}] ${task}`
      const after = `${lead}[${now}] ${label}${look}${task}${close}${end}`
      expect(carryCaret(before, place(''), after)).toBe(0)
      expect(carryCaret(after, place(''), before)).toBe(0)
    }
  )

  test.prop([
    fc.stringMatching(/^[1-9]\d{6,19}$/),
    fc.integer({ min: 2, max: 5 }),
    fc.integer({ min: 4, max: 16 }),
    fc.constantFrom(' ', '-', '.'),
    fc.constantFrom('', '- ', '+'),
  ])(
    'stays at the start when a number is grouped anew and cut or filled up to a length',
    (digits, size, length, separator, lead) => {
      const grouped = (raw: string) =>
        lead + raw.replaceAll(new RegExp(`\\d{${size}}(?=\\d)`, 'g'), `$&${separator}`)
      // The groups stand as they did before the first digit was deleted.
      const left = lead + grouped(`0${digits}`).slice(lead.length + 1)
      const next = grouped(digits.slice(0, length).padEnd(length, '0'))
      expect(carryCaret(left, place(''), next)).toBe(0)
    }
  )

  test.prop([
    fc.stringMatching(/^[a-z\d]{1,6}$/),
    fc.integer({ min: 1, max: 3 }),
    fc.constantFrom(
      ['(', ')'],
      ['[', ']'],
      ['<', '>'],
      ['|', '|'],
      ['`', '`'],
      ['~', '~'],
      ['$', '$'],
      ['+', '+'],
      ['=', '=']
    ),
  ])(
    'is nowhere at the start of text in brackets or symbols that a mask wraps again',
    (inner, depth, [open, close]) => {
      const wrapped = `${open.repeat(depth)}${inner}${close.repeat(depth)}`
      expect(carryCaret(wrapped, place(''), `${open}${wrapped}${close}`)).toBeNull()
      expect(carryCaret(wrapped, place(''), `${open}${[...wrapped].join('-')}${close}`)).toBeNull()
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

  it.each([
    ['#title here', '## title here'],
    ['  # title here', '  ## title here'],
    ['>quote here', '>> quote here'],
    ['  > quote here', '  >> quote here'],
    ['> quote here', '> > quote here!'],
    ['> - [ ] buy milk', '> > - [ ] buy milk!'],
    ['> - [ ] buy milk', '> > - [x] buy milk'],
    ['- item one', '- [ ] item one'],
    ['  - item one', '  - [ ] item one'],
    ['-item one', '- [x] item one'],
    ['- [ ] item one', '- item one'],
    ['##Title here', '## Title here'],
    ['##Title here', '### Title here'],
    ['>>quote here', '>> quote here'],
    ['- [ ]item one', '- [ ] item one'],
    ['- [x]item one', '- [x] item one'],
    ['- [x]item one', '- [ ] item one'],
    ['- [x]a', '- [-] a'],
    ['  - [ ] buy milk', '- [ ] ~~buy milk~~'],
    ['  - [x] buy milk', '- [-] ~~buy milk~~'],
    ['##5', '##$5'],
    ['- [ ] **buy milk**', '- [x] ~~**buy milk**~~'],
    ['- [ ] **buy milk**', '- [ ] TODO: **buy milk**'],
    ['- [ ] buy milk', '- [x] ~~TODO: buy milk~~'],
    ['- [ ] buy milk', '- [ ] TODO: ~~buy milk~~, soon'],
    ['- [ ] approve', '- [ ] Disapprove or approve'],
    ['- [ ] 買牛奶', '- [ ] 待辦：買牛奶'],
    ['- [ ] ` C++ `!', '- [x] C++!'],
    ['- [ ] C++!', '- [x] ` C++ `!'],
    ['- [ ] buy milk', '- [ ] TODO: _buy milk_'],
    ['- [ ] buy milk', '- [ ] **TODO:**buy milk'],
    ['- [ ] JS++!', '- [ ] TODO: ` JS++ `!'],
    ['- [ ] **buy** milk', '- [ ] TODO: ~~**buy**~~ milk'],
    ['- [ ] ` C `+', '- [x] C+'],
    ['- [ ] **x**=', '- [x] x='],
    ['- [ ] `` C++ ``!', '- [x] C++!'],
    ['- [ ] **`buy milk`**', '- [x] buy milk'],
    ['- [ ]\n- [ ] ', '- [ ]\n- [x] '],
    // Marks before the text of a task that get a wrapper of their own, or lose it.
    ['- [ ] ! buy milk', '- [ ] **!** buy milk'],
    ['- [ ] **!!** buy milk', '- [x] !! buy milk'],
    ['- [ ] (!) buy milk', '- [ ] ~~(!)~~ buy milk'],
    ['- [ ] -> home', '- [ ] `->` home'],
    // A label in the same emphasis as the text, up to the end of both.
    ['- [ ] buy milk', '- [ ] TODO: _please buy milk_'],
    ['- [ ] buy milk', '- [ ] TODO: __please buy milk__, soon'],
    ['- [ ] buy milk', '- [ ] **P1** _due today: buy milk_'],
    ['- [ ] buy milk', '- [ ] _please buy milk_'],
    // A long label that has a mark, a date or a time at its end.
    ['- [ ] ship it', '- [ ] [ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] [ABC-1](https://example.com/browse/ABC-1) **ship it** now'],
    ['- [ ] ship it', '- [ ] `Waiting on design review` ship it'],
    ['- [ ] buy milk', '- [ ] Waiting on design review: buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on design review:**buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review — buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review | buy milk'],
    ['- [ ] buy milk', '- [ ] 2026-12-27 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review → buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review -> buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review > buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ⏳ buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review 👍🏽 buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review 🇺🇸 buy milk'],
    ['- [ ] buy milk', '- [ ] ==Waiting on design review== buy milk'],
    ['- [ ] ship it', '- [ ] <https://example.com/browse/ABC-1> ship it'],
    // A long label inside a bracket or tag that ends after the text.
    ['- [ ] buy milk', '- [ ] (Due 27 December 2026, 10:00 buy milk)'],
    ['- [ ] buy milk', '- [ ] <Due 27 December 2026, 10:00 buy milk>'],
    ['- [ ] buy milk', '- [ ] (Due 2026-12-27 – 2026-12-28 buy milk)'],
    ['- [ ] ship it', '- [ ] (TODO [ABC-1](https://example.com/browse/ABC-1) ship it)'],
    ['- [ ] ship it', '- [ ] (TODO **waiting on design review** ship it) now'],
    ['- [ ] ship it', '- [ ] <b>[ABC-1](https://example.com/browse/ABC-1) ship it</b>'],
    ['- [ ] ship it', '- [ ] <p><b>🔥 TODO **waiting on design review** ship it</b></p>'],
    ['- [ ] 買牛奶', '- [ ] <Due 27 December 2026, 10:00 買牛奶>吧'],
    ['- [ ] buy milk', '- [ ] <b>@alice (waiting on design review) buy milk</b>'],
    ['- [ ] buy milk', '- [ ] <b>"TODO" (waiting on design review) buy milk</b>'],
    ['- [ ] buy milk', '- [ ] <br/>TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] <br />TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] <b >TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] <my_tag>TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] <o:p>TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] <details open>TODO **waiting on design review** buy milk'],
    [
      '- [ ] buy milk',
      '- [ ] <input checked disabled />TODO **waiting on design review** buy milk',
    ],
    ['- [ ] buy milk', '- [ ] <br/>Due 27 December 2026, 10:00 buy milk'],
    // Every arrow, bullet, check mark and emoji that sets a label off.
    ['- [ ] buy milk', '- [ ] Waiting on design review => buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ~> buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ⟶ buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ► buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ● buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ✓ buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review ★ buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review │ buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review 🇺🇸🇬🇧 buy milk'],
    ['- [ ] buy milk', '- [ ] Waiting on design review 🔥🇺🇸 buy milk'],
    // Several such parts, with no words between them.
    [
      '- [ ] ship it',
      '- [ ] [ABC-1](https://example.com/1) [ABC-2](https://example.com/2) ship it',
    ],
    ['- [ ] ship it', '- [ ] [Design](https://example.com/a) | [Spec](u) ship it'],
    ['- [ ] ship it', '- [ ] [ABC-1](https://example.com/1) (waiting on design) ship it'],
    ['- [ ] ship it', '- [ ] 🔥 **P1** [ABC-1](https://example.com/browse/ABC-1) ship it'],
    // A mark inside a wrapped label that closes nothing, or that opens a wrapper of its own.
    ['- [ ] buy milk', '- [ ] **Rename _id column in users** buy milk'],
    ['- [ ] buy milk', '- [ ] TODO: **Rename _id column in users** buy milk'],
    ['- [ ] buy milk', '- [ ] **Handle *args in the wrapper** buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on the `design review** buy milk'],
    ['- [ ] buy milk', '- [ ] ***Waiting on** design review* buy milk'],
    ['- [ ] ship it', '- [ ] **Waiting* *for legal* before release* ship it'],
    ['- [ ] ship it', '- [ ] **Prices* are without tax yet** ship it'],
    ['- [ ] buy milk', '- [ ] *Waiting on "**final**" design* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on (**final**) design* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on [**ABC-1**](u) review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 2 * 3 grid review* buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on 2 ** 3 result** buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on (foo) * 2 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on [ABC-1](u) * 2 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on step 1: * 2 grid review* buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on design review: ** buy milk'],
    ['- [ ] buy milk', '- [ ] **TODO: ** (waiting on design review) buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on design review: ** **P1** buy milk'],
    ['- [ ] ship it', '- [ ] **TODO: ** [ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] **[ABC-1](https://example.com/browse/ABC-1) ** ship it'],
    ['- [ ] buy milk', '- [ ] **(waiting on design review) ** buy milk'],
    ['- [ ] buy milk', '- [ ] _(waiting on design review) _ buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on 買"**最終**"設計 review** buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on it\'s 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on it\'s 買"**最終**"設計 review** buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on `"` 買"*最終*"設計 review* buy milk'],
    // Quotation marks around a code span count, those that are apostrophes don't.
    ['- [ ] buy milk', '- [ ] *Waiting on "the `x` thing" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on "`x`" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 6\'2" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 5"x7" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on "a"b 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on the 90’s 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on &quot;it&#39;s&quot; 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 𐐀\'s 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 𝟎\'s 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on a\'𠮷" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on \\" `x` 買"*最終*"設計 review* buy milk'],
    // Escaped quotation marks go with each other, and one on its own with none.
    ['- [ ] buy milk', '- [ ] *Waiting on 買\\"*最終*\\"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on \\"the spec\\" 買\\"*最終*\\"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 5\\" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 買\\\\"*最終*\\\\"設計 review* buy milk'],
    // An inch sign opens no quote, escaped or not.
    ['- [ ] 15"モニターを買う', '- [ ] **15"**モニターを買う'],
    ['- [ ] 15"モニターを買う', '- [ ] **15\\"**モニターを買う'],
    ['- [ ] 15"モニターを買う\n- [ ] 27"', '- [ ] *15\\"*モニターを買う\n- [ ] 27\\"'],
    ['- [ ] buy milk', '- [ ] *Waiting on 5" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 5\\" 買\\"*最終*\\"設計 review* buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on 𝟏𝟓\\" 買\\"*最終*\\"設計 review* buy milk'],
    ['- [ ] 15&quot;モニターを買う', '- [ ] **15\\&quot;**モニターを買う'],
    // One after a digit still closes a quote.
    ['- [ ] buy milk', '- [ ] *Waiting on "版5" 買"*最終*"設計 review* buy milk'],
    ['- [ ] buy (1) * 2', '- [ ] TODO: *buy (1) * 2*'],
    ['- [ ] a: * 2', '- [ ] TODO: *a: * 2*'],
    ['- [ ] a] * 2', '- [ ] TODO: *a] * 2*'],
    ['- [ ] a) _ 2', '- [ ] TODO: _a) _ 2_'],
    ['- [ ] ship it', '- [ ] `C:\\Users\\build\\output\\release\\` ship it'],
    ['- [ ] ship it', '- [ ] TODO: `C:\\Users\\build\\output\\release\\` ship it'],
    ['- [ ] ship it', `- [ ] ${'`'.repeat(17)}Waiting on design review${'`'.repeat(17)} ship it`],
    // A bracket that is code or part of a smiley.
    [
      '- [ ] ship it',
      `- [ ] (Fix ${'`'.repeat(17)})${'`'.repeat(17)} in the parser grammar) ship it`,
    ],
    ['- [ ] ship it', '- [ ] (Fix a stray ` in the parser grammar) ship it'],
    ['- [ ] ship it', '- [ ] [Fix `]` in the parser grammar] ship it'],
    ['- [ ] ship it', '- [ ] (Fix `(` in the parser grammar) ship it'],
    ['- [ ] ship it', '- [ ] (Waiting on design review :)) ship it'],
    ['- [ ] ship it', '- [ ] (Waiting :) on design review) ship it'],
    ['- [ ] ship it', '- [ ] (Waiting on design review :) ship it'],
    // After a bullet or a sign that wraps nothing.
    ['- [ ] buy milk', '- [ ] * **Waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] * 2026-12-27 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] ~2026-12-27 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] = 2026-12-27 (Sunday) 10:00 buy milk'],
    // The same after one word, marks or an emoji.
    ['- [ ] ship it', '- [ ] TODO: [ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] TODO:[ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] P1 [ABC-1](https://example.com/browse/ABC-1) **ship it** now'],
    ['- [ ] ship it', '- [ ] 🔥 [ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] TODO: 🔥 [ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] #[ABC-1](https://example.com/browse/ABC-1) ship it'],
    ['- [ ] ship it', '- [ ] TODO: **Waiting on design review** ship it'],
    ['- [ ] ship it', '- [ ] TODO: **Waiting on (design) review** ship it'],
    ['- [ ] ship it', '- [ ] TODO: **Fix `auth` flow** ship it'],
    ['- [ ] ship it', '- [ ] TODO: (🔥 waiting on (design) review) ship it'],
    ['- [ ] ship it', '- [ ] TODO: [ABC-1 (web)](https://example.com/wiki/A_(b)) ship it'],
    ['- [ ] ship it', '- [ ] MY_LABEL: <https://example.com/browse/ABC-1> ship it'],
    ['- [ ] ship it', '- [ ] TODO: **Waiting on design *review*** ship it'],
    ['- [ ] ship it', '- [ ] TODO: *Waiting on **design** review* ship it'],
    ['- [ ] ship it', '- [ ] TODO: `Waiting on ``design`` review` ship it'],
    ['- [ ] ship it', '- [ ] TODO:_Waiting on design review_ ship it'],
    ['- [ ] ship it', '- [ ] TODO: _Waiting on my_design review_ ship it'],
    ['- [ ] ship it', '- [ ] TODO:__Waiting on design review__ ship it'],
    ['- [ ] ship it', '- [ ] TODO: ``Waiting on ```design```review`` ship it'],
    ['- [ ] ship it', '- [ ] TODO: [Document the \\[ syntax](https://example.com) ship it'],
    ['- [ ] ship it', '- [ ] TODO: [Waiting :( on 1) design](https://example.com) ship it'],
    ['- [ ] ship it', '- [ ] TODO: [Waiting on design review][1] ship it'],
    ['- [ ] ship it', '- [ ] TODO: 【Waiting on 「design」 review】 ship it'],
    ['- [ ] buy milk', '- [ ] Due 2026-12-27 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 2026-12-27 10:00 - 11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 2026-12-1 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 10:00 (Sunday morning) 2026/1/3 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 December 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 10:00 on Sunday, 12/27 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27.12. (Sonntag) 10:00–11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] 📅 2026-12-27 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] 📅 Due 2026-12-27 (Wednesday) 10:00 buy milk'],
    // Dates as they are written out, and a range of two whole ones.
    ['- [ ] buy milk', '- [ ] December 27, 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] December 27, 2026 at 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due December 27, 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] December 27 (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] December 27, 2026 – December 28, 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Deadline 27 December 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 December 2026 10:00 AM buy milk'],
    ['- [ ] buy milk', '- [ ] Due 1º diciembre 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27th December 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27th of December, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Fällig 27. Dezember 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Payer 1er août 2026 à 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 de diciembre de 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Promemoria 27 di dicembre 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 December (Sunday) 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] 27 December, Sunday, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 Dec. 2026 at 10:00–11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] 27 Dec 10:00 – 28 Dec 11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] 📅 Due 27 Dec at 10:00–11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] 2026-12-27 (Sun) 10:00 – 2026-12-28 (Mon) 11:30 buy milk'],
    ['- [ ] 買牛奶', '- [ ] 締切 2026年12月27日（日曜日） 10:00 買牛奶'],
    // A word, or a dotted month, before the time, and months that are also words.
    ['- [ ] buy milk', '- [ ] Due 27 December from 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 December Sunday 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] 27. Dezember gegen 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Due 27 décembre vers 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 Dec. at 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Rendez-vous 27 déc. à 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 May from 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 March Sunday 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 March Sunday, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder May 5 at 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Lembrete 27 set 2026, 10:00 buy milk'],
    ...['May', 'March', 'Dec', 'Mar'].map((month) => [
      '- [ ] buy milk',
      `- [ ] Reminder 27 ${month} around 10:00 buy milk`,
    ]),
    ['- [ ] buy milk', '- [ ] Reminder May 27 about 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Promemoria 27 set alle 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Promemoria 27 mag alle 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Lembrete 27 out desde 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Påminnelse 27 des klokka 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 December @ 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder May 5th evening 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder May 5th between 10:00–11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] Deadline May 5th Thurs 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Deadline of December 27, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Deadline of May 5, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Mañana de diciembre 27, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 5 of May 2026 evening 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 5 of May 2026 review 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 5 of March between 10:00–11:30 buy milk'],
    ['- [ ] buy milk', '- [ ] Reunião 5 de set sexta 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder May 5th, evening 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 5 of May 2026, review 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder May 5-6 around 10:00 buy milk'],
    // A comma, a period or a range before a place or any other word that counts nothing.
    ['- [ ] buy milk', '- [ ] Meeting 5 May, London 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting May 5, London 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting May 5, Paris 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting May 5, lunch 12:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting May 5, Thurs 12:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting May 5, Weds 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder May 5 approx. 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 5 May approx. 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting March 5, approx. 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Rendez-vous May 5, vers 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 5 May, 26 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Meeting March 5-6 Berlin 10:00 buy milk'],
    // Nor does an acronym or another short word right after the month count anything.
    ['- [ ] buy milk', '- [ ] Appointment 5 May, NHS 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment 5 May. NHS 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment 5 May NHS 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment 5 March, IRS 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment 5 May, NHS, 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Maintenance 5 May, DNS 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Plantão 5 set, pós 18:00 buy milk'],
    // A period that shortens the month is as none.
    ['- [ ] buy milk', '- [ ] Appointment May. 5 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May. 5 around 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May. 5, London 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment March. 5, Berlin 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May. 5, lunch 12:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May. 5-6 London 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May. 5 and 6 London 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May. 5, London, 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reunião 5 set. sexta 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Reunião 5 out. quinta 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Riunione 5 set. venerdì 10:00 buy milk'],
    // Portuguese and French time words after an ambiguous month or day.
    ['- [ ] buy milk', '- [ ] Compromisso 5 set às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 out às 15:30 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 set. às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 set, às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5–6 set, às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 e 6 set, às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso May 5 às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso May, 5 às 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 set, antes 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 set. após 18:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso May 5 pós 18:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso May 5, pós 18:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso May, 5 pós 18:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso May. 5, pós 18:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Compromisso 5 set, 26 pós 18:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Rendez-vous 5 May, dès 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Rendez-vous May 5 dès 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Rendez-vous May 5, dès 10:00 buy milk'],
    // A comma right after the month, with only a time or time word after the day(s).
    ['- [ ] buy milk', '- [ ] Appointment May, 5 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5th 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment March, 5-6 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5 around 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5-6 around 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5-6 approximately 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5, approximately 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5 roughly 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May 5 approximately 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Appointment May, 5, 10:00 buy milk'],
    // A weekday between the day and month and the year.
    ['- [ ] buy milk', '- [ ] Reminder 27 December (Sunday), 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 December (Sun.) 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder December 27 (Sunday), 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder December 27, Sunday, 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder December 27, Sun., 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 December, Sun., 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Erinnerung 27. Dez., Sonntag, 2026 buy milk'],
    // A range of days.
    ['- [ ] buy milk', '- [ ] Reminder 27-28 December 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27/28 Dez., 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder December 27 – 28 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder December 27–28, 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder December 27 and 28 at about 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] Erinnerung 27. und 28. Dezember 2026 buy milk'],
    ['- [ ] buy milk', '- [ ] Reminder 27 Dec 26 10:00 buy milk'],
    // A date after a label in brackets or marks.
    ['- [ ] buy milk', '- [ ] (urgent) 27 December 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] (urgent) Due 27 December 2026, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] (urgent) 2026-12-27, 10:00 buy milk'],
    ['- [ ] buy milk', '- [ ] [P1] 2026-12-27 – 2026-12-28 buy milk'],
    ['- [ ] buy milk', '- [ ] **P1** 27 December 2026, 10:00 buy milk'],
    // A bold label with its space inside, and bold text with a letter right after it.
    ['- [ ] buy milk', '- [ ] **TODO: **buy milk'],
    ['- [ ] buy milk', '- [ ] `TODO: `buy milk'],
    ['- [ ] buy milk', '- [ ] ==TODO: ==buy milk'],
    ['- [ ] buy milk', '- [ ] ==TODO:==buy milk'],
    ['- [ ] buy milk', '- [ ] ``TODO: `x: ``buy milk'],
    ['- [ ] buy milk', '- [ ] **Waiting on the `design: **buy milk'],
    ['- [ ] buy milk', '- [ ] **P1** *TODO: *buy milk'],
    ['- [ ] buy milk', '- [ ] ~~**TODO:**~~buy milk'],
    // A backtick that never closes hides no mark after it.
    ['- [ ] buy milk', '- [ ] Press the ` key **P1: **buy milk'],
    ['- [ ] buy milk', '- [ ] It`s **P1:**buy milk'],
    ['- [ ] fix ` _key', '- [ ] TODO: fix ` _key_'],
    ['- [ ] fix ` _key', '- [ ] TODO: *fix ` _key_* now'],
    ['- [ ] 買牛奶', '- [ ] **買牛奶**吧'],
    ['- [ ] “買牛奶”', '- [ ] **“買牛奶”**吧'],
    ['- [ ] “買牛奶”', '- [ ] *“買牛奶”*を'],
    ['- [ ] 買牛奶', '- [ ] TODO: **買牛奶**吧'],
    ['- [ ] 買牛奶', '- [ ] 待辦：**買牛奶**吧'],
    ['- [ ] 買牛奶', '- [ ] TODO: ~~買牛奶~~吧'],
    ['- [ ] 買牛奶', '- [ ] TODO: ==買牛奶==吧'],
    ['- [ ] 買牛奶', '- [ ] TODO: ***買牛奶***吧'],
    ['- [ ] 買牛奶', '- [ ] TODO: `買牛奶`吧'],
    // The same where the text has marks of its own at its start.
    ['- [ ] ==hot== milk', '- [ ] TODO: **==hot== milk**吧'],
    ['- [ ] ==hot== milk', '- [ ] TODO: ~~==hot== milk~~吧'],
    ['- [ ] ==hot== milk', '- [ ] ==TODO: ====hot== milk'],
    ['- [ ] *buy* milk', '- [ ] **TODO:***buy* milk'],
    ['- [ ] `npm i` first', '- [ ] `TODO: ``npm i` first'],
    ['- [ ] 牛乳', '- [ ] TODO: **牛乳**を飲む'],
    ['- [ ] 우유', '- [ ] TODO: **우유**를'],
    ['- [ ] コーヒー', '- [ ] TODO: **コーヒー**ー'],
    ['- [ ] ซื้อนม', '- [ ] TODO: **ซื้อนม**ครับ'],
    ['- [ ] ซื้อนม', '- [ ] **ซื้อนม**ครับ'],
    // Text of a script without spaces before the bold label.
    ['- [ ] 買牛奶', '- [ ] 待辦**重要：**買牛奶'],
    ['- [ ] 買牛奶', '- [ ] 今日**必做：**買牛奶'],
    ['- [ ] buy milk', '- [ ] **Rename _id: **buy milk'],
    ['- [ ] buy milk', '- [ ] *Fix (**P1**): *buy milk'],
    ['- [ ] buy milk', '- [ ] ***TODO:* now: **buy milk'],
    // Emphasis around text that has its own, up to the same end or further on.
    ['- [ ] buy *milk*', '- [ ] **buy *milk***'],
    ['- [ ] buy milk* (organic)', '- [ ] **buy milk* (organic)**'],
    ['- [ ] buy **milk**', '- [ ] *buy **milk***'],
    ['- [ ] buy **milk** now', '- [ ] *buy **milk** now*'],
    ['- [ ] buy _milk_', '- [ ] __buy _milk___'],
    ['- [ ] call *Bob*', '- [ ] TODO: **call *Bob***'],
    ['- [ ] buy milk', '- [ ] **TODO: *buy milk***'],
    ['- [ ] buy **milk** now', '- [x] ***buy** milk* now'],
    ['- [ ] 買_牛奶', '- [ ] _買_牛奶_'],
    ['- [ ] 買_牛奶', '- [ ] TODO: _買_牛奶_'],
    // A wrapper of the same marks as the text has at its start or end, or has one of on its own.
    ['- [ ] ~~old~~ milk', '- [x] ~~~~old~~ milk~~'],
    ['- [ ] ~~old~~ milk', '- [ ] TODO: ~~~~old~~ milk~~'],
    ['- [ ] buy ~~old~~', '- [x] ~~buy ~~old~~~~'],
    ['- [ ] buy ==old==', '- [ ] ==buy ==old===='],
    ['- [ ] ~~buy milk~~', '- [x] ~~~~buy milk~~~~'],
    ['- [ ] *buy* milk', '- [ ] **buy* milk*'],
    ['- [ ] _buy_ milk', '- [ ] __buy_ milk_'],
    ['- [ ] *buy* milk', '- [ ] TODO: **buy* milk*'],
    ['- [ ] rename _id', '- [ ] _rename _id_'],
    ['- [ ] rename _id', '- [ ] TODO: _rename _id_'],
    ['- [ ] buy *milk', '- [ ] *buy *milk*'],
    ['- [ ] buy *milk\n- [ ] next', '- [ ] *buy *milk*\n- [ ] next'],
    // The same where words were put in or changed, or a label.
    ['- [ ] rename _id', '- [ ] _rename _id column_'],
    ['- [ ] rename _id', '- [ ] _rename the _id_'],
    ['- [ ] rename _id\n- [ ] next', '- [ ] _rename _id column_\n- [ ] next'],
    ['- [ ] buy *milk', '- [ ] *buy *milk and eggs*'],
    ['- [ ] buy *milk', '- [ ] TODO: *buy *milk and eggs*'],
    ['- [ ] fix _id in users', '- [ ] _fix _id in accounts_'],
    ['- [ ] _rename _id_', '- [ ] TODO: rename _id'],
    ['- [ ] *buy *milk*', '- [ ] Urgent: buy *milk'],
    ['- [ ] TODO: buy *milk', '- [ ] *buy *milk*'],
    // A link after a dash is no next task, and the marks of a next task are not this one's.
    ['- [ ] rename _id - [draft](u)', '- [ ] _rename _id - [draft](u) column_'],
    ['- [ ] rename _id\n- [ ] next_', '- [ ] _rename _id column_\n- [ ] _new_'],
    ['[ ] rename _id\n[ ] next', '[ ] _rename _id column_\n[ ] next'],
    ['[ ] _rename _id_\n[ ] next', '[ ] TODO: rename _id\n[ ] next'],
    ['- [ ] rename _id\n> [ ] next', '- [ ] _rename _id column_\n> [ ] next'],
    ['- [ ] check a==>\n- [ ] next', '- [x] ==check the a==>==\n- [ ] next'],
    ['- [ ] rename _id > -\n[ ] next_', '- [ ] _rename _id > - column_\n[ ] _new_'],
    ['- [ ] rename _id\n>\n> [ ] next', '- [ ] _rename _id column_\n>\n> [ ] next'],
    ['- [ ] rename _id\n-\n[ ] next', '- [ ] _rename _id column_\n-\n[ ] next'],
    ['- [ ] rename _id\n> -\n[ ] next', '- [ ] _rename _id column_\n> -\n[ ] next'],
    ['- [ ] rename _id\n-\n- [ ] next', '- [ ] _rename _id column_\n-\n- [ ] next'],
    // Nor is a box within the text a next task.
    ['- [ ] rename _id [?] a', '- [ ] _rename _id [?] a column_'],
    ['- [ ] a [?] _id', '- [ ] _a [?] _id column_'],
    ['- [ ] cite _id […] text', '- [ ] _cite _id […] text here_'],
    ['- [ ] sort _id [x]\n- [ ] next', '- [ ] _sort _id [x] first_\n- [ ] next'],
    ['- [ ] rename _id [?] a', '- [ ] TODO: _rename _id [?] a column_'],
    ['- [ ] rename _id', '- [ ] TODO\n- [ ] next: _rename _id column_'],
    ['- [ ] check a [!] b==', '- [x] ==check the a [!] b===='],
    // A label and wrapper around a text with a stray mark of another size.
    ['- [ ] **TODO:*****.ts files**\n- [ ] next', '- [ ] *.ts files\n- [ ] next'],
    ['- [ ] **Due 27 December 2026:*****.ts files**\n- [ ] next', '- [ ] *.ts files\n- [ ] next'],
    ['- [ ] **Due 27 December 2026 ***.ts files**\n- [ ] next', '- [ ] *.ts files\n- [ ] next'],
    ['- [ ] *.ts files\n- [ ] next', '- [ ] **TODO:*****.ts files**\n- [ ] next'],
    ['- [ ] *TODO: *rename **id*\n- [ ] _new_', '- [ ] rename **id\n- [ ] _new_'],
    // A wrapper around such a text and what is put after it.
    ['- [ ] fix src/**/x.ts', '- [ ] *fix src/**/x.ts glob*'],
    ['- [ ] *fix src/**/x.ts glob*', '- [ ] fix src/**/x.ts'],
    ['- [ ] run f(**) now', '- [x] *run f(**) now please*'],
    ['- [ ] fix src/**/x.ts\n- [ ] next', '- [ ] *fix src/**/x.ts glob*\n- [ ] next'],
    // An apostrophe that a letter is put after or taken from, or compared against a quotation mark.
    ["- [ ] d'", "- [x] d'or"],
    ["- [ ] d'or", "- [x] d'"],
    ["- [ ] d'", "- [x] *d'or*"],
    ["- [ ] TODO: go d'or", "- [ ] go d'"],
    ["- [ ] a'b", '- [ ] TODO: a"b'],
    ['- [ ] "a"b', "- [ ] TODO: 'a'b"],
    ["- [ ] it's", '- [ ] TODO: **it”s**'],
    ["- [ ] it's *milk", '- [x] *it”s *milk* soon'],
    ['- [ ] *Waiting on it\'s 買"*最終*"設計 review* a', '- [ ] a'],
    // The same where the text ends in such marks of its own.
    ['- [ ] check a==', '- [x] ==check a===='],
    ['- [ ] check a==', '- [x] ==check the a===='],
    ['- [ ] check a==', '- [x] ==check a==== soon'],
    ['- [ ] set flag==', '- [ ] TODO: ==set flag===='],
    // The same with more text after it.
    ['- [ ] rename _id', '- [ ] _rename _id_ soon'],
    ['- [ ] rename _id', '- [ ] _rename _id_!'],
    ['- [ ] buy *milk', '- [ ] *buy *milk* soon'],
    ['- [ ] buy *milk', '- [ ] *buy *milk*吧'],
    ['- [ ] buy *milk', '- [ ] TODO: *buy *milk* soon'],
    ['- [ ] buy *milk* or *tea', '- [ ] TODO: *buy *milk* or *tea* soon'],
    ['- [ ] buy *𠀀', '- [ ] *buy *𠀀*1'],
    ['- [ ] buy *𠀀', '- [ ] TODO: *buy *𠀀* soon'],
    ['- [ ] buy *milk\n- [ ] next', '- [ ] *buy *milk* soon\n- [ ] next'],
    ['- [ ] *buy *milk* soon', '- [ ] buy *milk'],
    // Marks of which the first end the label, and the others wrap the text.
    ['- [ ] buy milk', '- [ ] **TODO:****buy milk** _soon_'],
    ['- [ ] buy milk', '- [ ] _TODO: _**buy milk** _soon_'],
    ['- [ ] buy milk', '- [ ] _TODO: __buy milk_ _soon_'],
    ['- [ ] buy milk', '- [ ] **TODO: ** **P1:****buy milk**'],
    ['- [ ] 買牛奶', '- [ ] **TODO:****買牛奶**吧'],
    ['- [ ] 買牛奶', '- [ ] _TODO: _**買牛奶**吧'],
    ['- [ ] 買牛奶', '- [ ] *TODO:***買牛奶**吧'],
    // A stray mark of the label's own, which none of those marks close.
    ['- [ ] 買牛奶', '- [ ] *.ts: **買牛奶**吧'],
    ['- [ ] 買牛奶', '- [ ] *TODO: **買牛奶**吧'],
    ['- [ ] *buy* milk', '- [ ] *.ts **P1:***buy* milk'],
    ['- [ ] _buy_ milk', '- [ ] _id **P1:**_buy_ milk soon'],
    ['- [ ] buy milk', '- [ ] *.ts **P1:****buy milk**'],
    ['- [ ] 買牛奶', '- [ ] *.ts **P1:****買牛奶**吧'],
    ['- [ ] buy milk', '- [ ] _id **P1:**_buy milk_'],
    ['- [ ] buy milk', '- [ ] _id _P1:__buy milk_'],
    ['- [ ] buy milk', '- [ ] *.ts *.js *.md **P1:*****buy milk***'],
    ['- [ ] buy milk', '- [ ] _a _b _c _d _e _f **P1:**_____buy milk_____'],
    // Nor do they keep a label in three or more wrappers from being read to the last of those.
    ['- [ ] buy milk', '- [ ] *.ts *.js ==~~**P1:**~~==***buy milk***'],
    ['- [ ] buy milk', '- [ ] *.ts *.js *.md ==~~**P1:**~~==****buy milk****'],
    ['- [ ] buy milk', '- [ ] *a *b *c *d ==~~**P1:**~~==*****buy milk*****'],
    ['- [ ] buy milk', '- [ ] _a _b _c _d _e ==~~**P1:**~~==_____buy milk_____'],
    ['- [ ] buy milk', '- [ ] _a _b _c _d _e *==~~**P1:**~~==*_____buy milk_____'],
    ['- [ ] buy milk', '- [ ] *a *b *==~~_**P1:**_~~==****buy milk***'],
    ['- [ ] buy milk', '- [ ] _a _b _==*~~**P1:**~~*==____buy milk___'],
    ['- [ ] buy milk', '- [ ] _a _b _c _d _e _f _==*~~**P1:**~~*==_______buy milk______'],
    ...['~~', '=='].map((mark) => [
      '- [ ] buy milk',
      `- [ ] ${mark.repeat(9)}P1:${mark.repeat(10)}buy milk${mark}`,
    ]),
    ['- [ ] buy milk', `- [ ] ${'~~'.repeat(13)}P1:${'~~'.repeat(13)}**buy milk**`],
    // A `_` that starts a label is no reason to read the text's own emphasis as its end.
    ['- [ ] buy milk', '- [ ] _id: _buy milk_'],
    ['- [ ] foo', '- [ ] _TODO: _foo_'],
    // A `_` that the text itself opened.
    ['- [ ] buy _milk', '- [ ] TODO: buy _milk_'],
    ['- [ ] buy _milk', '- [ ] **TODO: **buy _milk_'],
    ['- [ ] _buy __milk', '- [ ] TODO: _buy __milk___'],
    ['- [ ] ___buy milk', '- [ ] TODO: ___buy milk__ now_'],
    ['- [ ] buy *milk*', '- [ ] ***Note _now: buy *milk*_'],
    ['- [ ] _buy milk', '- [ ] TODO: _buy milk_ soon'],
    ['- [ ] _TODO: a_', '- [ ] a'],
    // The lines below a cleared task are whole, however short.
    ['- [ ] buy milk\n- ', '- [ ] \n- '],
    ['- [ ] buy milk\r- ', '- [ ] \r- '],
    ['- [ ] buy milk\n\uFE0F - ', '- [ ] \n- '],
    ['- [x] buy milk\n- ', '- [ ] \n- '],
    ['- [ ] buy milk\n---', '- [ ] \n---'],
    ['- [ ] buy milk\r\n---\r\n', '- [ ] \n---\n'],
    ['- [ ] buy milk\n\n***\n', '- [ ] \n\n***\n'],
    ['- [ ] buy milk\n```', '- [ ] \n```'],
    ['- [ ] buy milk\n> ', '- [ ] \n> '],
    ['- [ ] \n- [ ] buy milk\n- ', '- [ ] \n- [ ] \n- '],
    ['- [ ] buy milk and other things for the week\n1. ', '- [ ] \n1. '],
    ['- [ ] buy milk and other things for the week\n- a', '- [ ] \n- a'],
    // Marks alone, as they are, that text is put after or cut from.
    ['- [ ] \n- ', '- [x] \n- buy milk'],
    ['- [ ] * ', '- [x] * buy milk'],
    ['- [ ] # buy milk', '- [x] # '],
    ['- [ ] @', '- [x] @alice'],
    ['- [ ] :', '- [x] :smile:'],
    ['- [ ] :smile:', '- [x] :'],
    ['- [ ] /', '- [x] /help'],
    ['- [ ] $', '- [x] $50'],
    ['- [ ] -', '- [x] -5'],
    ['- [ ] *', '- [x] * buy milk'],
    ['- [ ] * buy milk', '- [x] *'],
    ['- [ ] !', '- [x] ! buy milk'],
    // What is left of a cut at a space or a label is whole, however short.
    ['- [ ] #todo\n- [ ] ', '- [ ] \n- [ ] '],
    ['- [ ] buy milk\n- [ ]', '- [ ] \n- [ ]'],
    ['- [ ] buy milk\n- [ ]', '- [ ] \n- [ ] '],
    ['- [ ] buy milk and other things for the week\n- [ ] ', '- [ ] \n- [ ]'],
    ['- [ ] buy milk\n- [ ] - [ ] ', '- [x] \n- [ ] - [ ] '],
    ['- [ ] #todo\n- [ ] a', '- [ ] \n- [ ] a'],
    ['- [ ] TODO: 買', '- [ ] 買'],
    ['- [ ] 急：買', '- [ ] 買'],
    ['- [ ] TODO: **買**', '- [x] 買'],
    ['- [ ] TODO: 🥛', '- [ ] 🥛'],
    ['- [ ] P1 5', '- [ ] 5'],
    ['- [ ] P1:5', '- [ ] 5'],
    ['- [ ] TODO: a', '- [ ] a '],
    ['- [ ] TODO: a!', '- [ ] a'],
    ['- [ ] TODO: 買。', '- [ ] 買'],
    ['- [ ] TODO: 5 €', '- [ ] 5'],
    ['- [ ] !', '- [x] !'],
    ['- [ ] !', '- [x] !!'],
    // Code spans of any number of backticks, whose content is as it is.
    ['- [ ] npm i', '- [ ] ```npm i```'],
    ['- [ ] ```a```', '- [ ] a'],
    ['- [ ] `foo`', '- [ ] `` `foo` ``'],
    ['- [ ] `` `foo` ``', '- [x] `foo`'],
    ['- [ ] a``b', '- [ ] `a``b`'],
    ['- [ ] `id`s', '- [ ] ```id```s'],
    ['- [ ] ids', '- [x] `id`s'],
    ['- [ ] **buy** milk', '- [ ] `**buy** milk`'],
    // A label's own number is no hour, and a whole flag is no part of what it follows.
    ['- [ ] 5 eggs', '- [ ] P1:5 eggs'],
    ['- [ ] 5 eggs', '- [ ] 10:30 Q4:5 eggs'],
    ['- [ ] 30', '- [ ] 15: 30'],
    ['- [ ] call Ana', '- [ ] TODO: call Ana🇪🇸'],
    ['- [ ] go 🇺🇸', '- [ ] TODO: go 🇺🇸🇬🇧'],
    ['- [ ] - [ ] - [ ] **buy milk**, now', '- [ ] - [ ] **buy milk**, now'],
  ])('stays at the start when only the marks before the text change: %j to %j', (was, now) => {
    expect(carryCaret(was, place(''), now)).toBe(0)
  })

  it.each([
    ['9-17', '9:00 - 17:00'],
    ['5 €', '5,– €'],
    ['x=.5', 'x=0.5'],
    ['x*', 'x\\*'],
    ['1234 USD', '1,234.00 EUR'],
    ['1234.00', '1,234 USD'],
    ['1234.25', '1,234'],
    ['١٢٣٤٫٢٥', '١٬٢٣٤'],
    ['١٢٣٤٫٢٥', '١٬٢٣٤٫٢'],
    ['１２３４．２５', '１，２３４'],
    ['1234', '1,234 m²'],
    ['1234', '1,234 m2'],
    ['𝟙𝟚𝟛', '𝟙,𝟚𝟛 USD'],
    ['𝟙𝟚𝟛', '𝟙,𝟚𝟛.𝟘𝟘 USD'],
    ['A 123 456 789', 'A12 345 678'],
    ['a,b,c,d', 'a, b, c'],
  ])(
    'stays at the start when text is padded, or grouped with a cut or a unit: %j to %j',
    (was, now) => {
      expect(carryCaret(was, place(''), now)).toBe(0)
    }
  )

  it('compares a checklist of any length', () => {
    const boxes = '- [ ]\n'.repeat(20_000)
    expect(carryCaret(`${boxes}buy milk?`, place(''), `${boxes}buy milk!`)).toBe(0)
    expect(carryCaret(`${boxes}buy milk`, place(''), `${boxes}completely unrelated`)).toBeNull()
  })

  // Each input has a time limit of its own, so that one that gets slow stands out from the others. Only
  // the fastest of three runs counts: a run may be slowed down by what else the machine does.
  const repeated = 'ab'.repeat(16_000)
  const unpaired = `*${'*a '.repeat(8_000)}${'a_ '.repeat(8_000)}`
  const ticksUpTo = (size: number) =>
    Array.from({ length: size }, (_, index) => `${'`'.repeat(index + 1)}a `).join('')
  const longTail = `${ticksUpTo(16)}${'x '.repeat(20_000)}`
  it.each([
    ['one long word', `- [ ] ${repeated}`, `- [x] x${repeated}${repeated}`],
    ['one long word in marks', `- [ ] **${repeated}**`, `- [x] ~~x${repeated}${repeated}~~`],
    [
      'a long run of marks',
      '- [ ] **buy milk**',
      `- [x] ~~a${'*'.repeat(180)}${' x'.repeat(35)} unrelated~~`,
    ],
    [
      'marks that open and never close, and as many that close none of them',
      `- [ ] ${unpaired}`,
      `- [x] ~~${unpaired}`,
    ],
    [
      'backticks in runs of a new length each, so that none is closed',
      `- [ ] ${ticksUpTo(1_400)}`,
      `- [x] ~~${ticksUpTo(1_400)}`,
    ],
    // Many label separators before long tails must not amplify scans across `unwrapTask`.
    ['many colons', '- [ ] buy milk', `- [ ] a${':'.repeat(250)}${longTail}`],
    ['many labels', '- [ ] buy milk', `- [x] ${'a: '.repeat(80)}${unpaired}`],
    ['many labels with a mark', '- [ ] buy milk', `- [ ] a${':*b'.repeat(80)}${longTail}`],
    // Quotation marks before many marks, and backticks after many, each looked up once.
    ['many quoted marks', '- [ ] buy milk', `- [ ] *買${'"*買*"買'.repeat(8_000)}`],
    [
      'labels in an open code span',
      '- [ ] buy milk',
      `- [ ] a\`${':*b'.repeat(80)}${' ``x'.repeat(8_000)}`,
    ],
    [
      'labels before many backticks',
      '- [ ] buy milk',
      `- [ ] ${' *a:**b'.repeat(36)}${' `x'.repeat(8_000)}`,
    ],
    [
      'many marks before a long text with no quotation mark in it',
      '- [ ] b milk',
      `- [ ] 買${' *b'.repeat(6_000)} ${'x'.repeat(200_000)}`,
    ],
    [
      'many labeled stray wrappers over a long body',
      `- [ ] b: ${'*a '.repeat(25_000)}z`,
      `- [ ] a${': *b'.repeat(62)} ${'y'.repeat(80_000)}*`,
    ],
    [
      'a label with many open marks, and as many marks after it',
      '- [ ] b milk',
      `- [ ] ${'*a '.repeat(60).trimEnd()}:${'*'.repeat(60)}b ${'*a '.repeat(25_000)}`,
    ],
    [
      'many labels before a long text with many apostrophes',
      `- [ ] b ${"it's ".repeat(16_000)}`,
      `- [ ] a${': b'.repeat(80)} ${"he's ".repeat(20_000)}`,
    ],
    [
      'many wrapped parts before a long repeating body',
      `- [ ] ${'a '.repeat(20_000)}x`,
      `- [ ] z: ${'*a* '.repeat(60)}${'*a* '.repeat(20_000)}y`,
    ],
    [
      'many code-span parts before a long run of marks',
      '- [ ] x y',
      `- [ ] a: ${'`*` '.repeat(60)}${'*'.repeat(100_000)}z`,
    ],
    [
      'many labeled double marks matching a short body over a long tail',
      '- [ ] a: a',
      `- [ ] z: ${'a: **'.repeat(45)}${'*b '.repeat(25_000)}c**`,
    ],
    [
      'marks-only task before many labeled marks over a long tail',
      '- [ ] ***',
      `- [ ] z: ${'a: **'.repeat(45)}${'*b '.repeat(25_000)}`,
    ],
    [
      'a long run of marks in a label before a wrapped text with a stray mark',
      '- [ ] *.ts files',
      `- [ ] **a ${'~'.repeat(100_000)} TODO:*****.ts files**`,
    ],
    [
      'many blockquote markers before an unclosed task',
      '- [ ] a _x',
      `- [x] _b${' >'.repeat(60_000)}_`,
    ],
  ])('compares long repetitive task bodies without quadratic blowup: %s', (_, was, now) => {
    const limit = 250
    let fastest = Infinity
    for (let run = 0; run < 3 && fastest >= limit; run += 1) {
      const startedAt = performance.now()
      expect(carryCaret(was, place(''), now)).toBeNull()
      fastest = Math.min(fastest, performance.now() - startedAt)
    }
    expect(fastest).toBeLessThan(limit)
  })

  // Every month a date label may be written with, in the languages that `MONTH` names.
  it.each([
    'January February March April May June July August September October November December',
    'Jan Feb Mar Apr May Jun Jul Aug Sep Sept Oct Nov Dec',
    'Januar Jänner Februar Feber März April Mai Juni Juli August September Oktober Dezember',
    'Mrz Okt Dez janvier février mars avril mai juin juillet août septembre octobre décembre',
    'janv févr avr juil déc enero febrero marzo abril mayo junio julio agosto septiembre',
    'setiembre octubre noviembre diciembre ene abr ago dic gennaio febbraio aprile maggio giugno',
    'luglio settembre ottobre novembre dicembre gen mag giu lug set ott janeiro fevereiro março',
    'maio junho julho setembro outubro novembro dezembro fev out januari februari maart mei',
    'augustus mrt marts maj desember des augusti',
  ])('reads each of these months in a date label: %s', (months) => {
    for (const month of months.split(' ')) {
      const label = `Reminder 27 ${month} (on time) 10:00`
      expect([month, carryCaret('- [ ] buy milk', place(''), `- [ ] ${label} buy milk`)]).toEqual([
        month,
        0,
      ])
    }
  })

  // Marks of a mask, another list mark, replaced task text, non-unit tails, and mutated digits.
  it.each([
    ['#12', '##12#'],
    ['###ab', '#$ab'],
    ['###12', '#$12'],
    ['>>>ab', '>$ab'],
    ['-[-]ab', '-$ab'],
    ['-[ ]a', '-$a'],
    ['-ab', '-[-]ab]'],
    ['-ab', '-[-] ab]'],
    ['(hello world)', '([ ] hello world)'],
    ['(hello world)', '([-] hello world)'],
    ['$1234', '$[-] 1234'],
    ['[abc]', '[[ ] abc]'],
    ['[[abc]]', '[[[-] abc]]'],
    ['#title here', '### [-] title here'],
    ['[-]', '[+]'],
    ['[[]', '[]]'],
    ['[-] foo', '[+] bar'],
    ['[x] abc', '[,] xyz'],
    ['[x]', '[,] totally unrelated'],
    ['([*] foo', '([!] bar'],
    ['[.] [ ] foo', '[!] bar'],
    ['- [ ] a', '- [ ] b'],
    ['- [ ] a', '- [ ] TODO: a'],
    ['- [ ] Approve', '- [ ] Disapprove'],
    ['- [ ] approve', '- [ ] Not approved'],
    ['- [ ] to', '- [ ] completely unrelated thing to do'],
    ['- [ ] milk', '- [ ] completely unrelated task about milk'],
    ['- [ ] 30', '- [ ] 15:30'],
    ['- [ ] 00', '- [ ] 12:00'],
    ['- [ ] 30', '- [ ] 2026-12-27T15:30'],
    ['- [ ] 00', '- [ ] 2026-12-27T12:00'],
    ['- [ ] 30', '- [ ] 15:**30**'],
    ['- [ ] 30', '- [ ] 15:_30_'],
    ['- [ ] 30', '- [ ] 15:`30`'],
    ['- [ ] hi 👨', '- [ ] TODO: hi 👨‍🍳'],
    ['- [ ] hi 👍', '- [ ] TODO: hi 👍🏽'],
    ['- [ ] foo', '- [ ] TODO: foo_bar'],
    ['- [ ] foo', '- [ ] TODO: foo__bar'],
    ['- [ ] foo', '- [ ] TODO: foo_'],
    ['- [ ] foo', '- [ ] TODO: foo___'],
    ['- [ ] foo', '- [ ] TODO: foo_ = 1'],
    ['- [ ] foo', '- [ ] TODO: foo_👍'],
    ['- [ ] foo', '- [ ] MY_LABEL: foo_'],
    // The same where the letters are two code units, or have an accent or vowel sign of their own.
    ['- [ ] foo', '- [ ] 𝗠𝗬_𝗟𝗔𝗕𝗘𝗟: foo_'],
    ['- [ ] foo', '- [ ] re\u0301sume\u0301_final: foo_'],
    ['- [ ] foo', '- [ ] ที่_นี่: foo_'],
    ['- [ ] foo bar', '- [ ] 𝗠𝗬_𝗟𝗔𝗕𝗘𝗟:_foo bar'],
    ['- [ ] 買牛奶', '- [ ] __買牛奶__𠮷'],
    ['- [ ] _buy_ foo', '- [ ] TODO: _buy_ foo_'],
    ['- [ ] _id bar', '- [ ] TODO: _id bar___'],
    ['- [ ] _foo', '- [ ] TODO: _foo___'],
    ['- [ ] _foo', '- [ ] TODO: _foo‿'],
    ['- [ ] _TODO_ a_', '- [ ] a'],
    ['- [ ] `_` foo', '- [ ] TODO: `_` foo_'],
    ['- [ ] a `_a`', '- [ ] TODO: ***a `_a`***_'],
    ['- [ ] a `_x`', '- [ ] TODO: ~~**a `_x`**~~_'],
    ['- [ ] buy _milk', '- [ ] TODO: buy _milk_bar'],
    ['- [ ] go 🇺', '- [ ] TODO: go 🇺🇸'],
    ['- [ ] go 🇺🇸🇬', '- [ ] TODO: go 🇺🇸🇬🇧'],
    ['- [ ] buy milk', '- [ ] Completely unrelated long sentence 🇺 buy milk'],
    ['- [ ] buy milk', '- [ ] Completely unrelated long sentence 🔥🇺 buy milk'],
    ['- [ ] 30', '- [ ] 9:15:30'],
    ['- [ ] 30', '- [ ] at 15:30'],
    ['- [ ] milk', '- [ ] Went to the store on the corner, then got milk'],
    ['- [ ] milk', '- [ ] Completely unrelated note (updated yesterday) milk'],
    ['- [ ] milk', '- [ ] Completely unrelated sentence that ends in *bold* milk'],
    ['- [ ] do', '- [ ] Completely unrelated note mentioning `foo` do something'],
    ['- [ ] buy milk', '- [ ] Completely unrelated text with version 2.0 buy milk'],
    ['- [ ] milk', '- [ ] Went to the store on 2026-12-27 milk'],
    ['- [ ] buy milk', '- [ ] Completely unrelated text ending in 5$ buy milk'],
    ['- [ ] milk', '- [ ] Completely (unrelated) note that was updated (yesterday) milk'],
    ['- [ ] milk', '- [ ] Completely (unrelated), note that was updated (yesterday) milk'],
    ['- [ ] milk', '- [ ] Completely *unrelated*, note that was updated *yesterday* milk'],
    ['- [ ] milk', '- [ ] Completely (unrelated and never closed at the end milk'],
    ['- [ ] milk', '- [ ] Completely (unrelated and never closed before that (yesterday) milk'],
    ['- [ ] milk', '- [ ] (Completely (unrelated note from yesterday) milk'],
    ['- [ ] milk', '- [ ] [Unclosed **bold label from yesterday** milk'],
    ['- [ ] milk', '- [ ] `Unclosed (code span from yesterday) milk'],
    ['- [ ] milk', '- [ ] Note \\(completely unrelated note from yesterday) milk'],
    ['- [ ] milk', '- [ ] Note \\*completely unrelated note from yesterday* milk'],
    ['- [ ] milk', '- [ ] Completely unrelated(as the note said yesterday) milk'],
    ['- [ ] milk', '- [ ] Completely `unrelated`, note that was `updated` milk'],
    ['- [ ] milk', '- [ ] Completely [unrelated], note that was [updated] milk'],
    ['- [ ] milk', '- [ ] Completely (unrelated (and mismatched) at the end] milk'],
    ['- [ ] milk', '- [ ] Completely _unrelated text with some_snake milk'],
    ['- [ ] milk', '- [ ] Completely *a** unrelated **b** milk'],
    ['- [ ] milk', '- [ ] Completely **a*** unrelated *** milk'],
    ['- [ ] milk', '- [ ] Completely `a`` unrelated `` milk'],
    ['- [ ] milk', '- [ ] Completely (unrelated)(yesterday) milk'],
    ['- [ ] milk', '- [ ] 🔥 (unrelated) completely different sentence (yesterday) milk'],
    ['- [ ] milk', '- [ ] (Note) went to the store and bought some *very* fresh (organic) milk'],
    ['- [ ] milk', '- [ ] ~ completely unrelated sentence that mentions (something) milk'],
    ['- [ ] milk', '- [ ] = completely unrelated sentence about *this* milk'],
    ['- [ ] milk', '- [ ] 5 completely unrelated notes on some version 2.0 milk'],
    ['- [ ] milk', '- [ ] #5 completely unrelated notes on some version 2.0 milk'],
    ['- [ ] buy milk', '- [ ] 1. Completely unrelated task mentioning version 2.0 buy milk'],
    ['- [ ] buy milk', '- [ ] $50 completely unrelated sentence mentioning v2.0 buy milk'],
    ['- [ ] milk', '- [ ] 2026-12-27 completely unrelated long sentence about version 2.0 milk'],
    ['- [ ] milk', '- [ ] Check 5 notes about 10:00 milk'],
    ['- [ ] milk', '- [ ] 1. Unrelated meeting at 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 5 major notes at 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 5 main notes 10:00 milk'],
    ['- [ ] milk', '- [ ] Reviewing 5 main at 10:00 milk'],
    ['- [ ] milk', '- [ ] Fix 3 design review bugs 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 5 output files 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 5 decimal places 10:00 milk'],
    ['- [ ] milk', '- [ ] Fix 3 separate bugs 10:00 milk'],
    ['- [ ] milk', '- [ ] Fix 4 margin issues 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 2 settings pages 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 3 outdated docs 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 3 display bugs 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 3 generated files 10:00 milk'],
    ['- [ ] milk', '- [ ] Read 2 novel chapters 10:00 milk'],
    ['- [ ] milk', '- [ ] Issue 12 error 5000 at 10:00 milk'],
    ['- [ ] milk', '- [ ] Read May 5 notes at 10:00 milk'],
    ['- [ ] milk', '- [ ] Read May 5th notes 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may items 10:00 milk'],
    ['- [ ] milk', '- [ ] Check 5 of may items 10:00 milk'],
    ['- [ ] milk', '- [ ] Piece of may 10 or 12:30 milk'],
    ['- [ ] milk', '- [ ] Thermostat set 20 at 10:00 milk'],
    ['- [ ] milk', '- [ ] Total size of set 20 at 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking of may 5 items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking of may 5, items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking of may 5, items, 10:00 milk'],
    ['- [ ] milk', '- [ ] Piece of may 5, or 12:30 milk'],
    ['- [ ] milk', '- [ ] Piece of may 5, or, 12:30 milk'],
    ['- [ ] milk', '- [ ] Checking of may 5-6 items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may 5. items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5 items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5 knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5-6 knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5 and 6 knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5, knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5. knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5, knight, 2026 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5-6, knight, 2026 milk'],
    ['- [ ] milk', '- [ ] Checking may. 5 knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may. 5th knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may. 5-6 items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may. 5, items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking may, 5-6 or 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking May 5th knight 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking of may 5-6, people 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking of may 5-6, people, 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may, items 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may, pts 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may, ids 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may, lbs 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may, prs 10:00 milk'],
    ['- [ ] milk', '- [ ] Checking 5 may pts 10:00 milk'],
    ['- [ ] milk', '- [ ] Everyone 5 march, notes 10:00 milk'],
    ['- [ ] milk', '- [ ] Scheduling 5 may or 10:00 milk'],
    ['- [ ] milk', '- [ ] Scheduling 5 may, or 10:00 milk'],
    ['- [ ] milk', '- [ ] Scheduling 5 may. or 10:00 milk'],
    ['- [ ] milk', '- [ ] Scheduling 5 march or 10:00 milk'],
    ['- [ ] milk', '- [ ] Scheduling 5 set or 10:00 milk'],
    ['- [ ] milk', '- [ ] Section 5 may 100 items 10:00 milk'],
    ['- [ ] milk', '- [ ] Section 5 may 100 or 10:00 milk'],
    ['- [ ] milk', '- [ ] Section 5 may 100-200 items 10:00 milk'],
    ['- [ ] milk', '- [ ] Workout 5 set 100 reps 10:00 milk'],
    ['- [ ] milk', '- [ ] Workout 5 set 100/200 reps 10:00 milk'],
    ['- [ ] milk', '- [ ] Everyone 5 march 300 notes 10:00 milk'],
    ['- [ ] milk', '- [ ] Everyone 5 march 300, notes 10:00 milk'],
    ['- [ ] milk', '- [ ] Contractor out 10 to 12:30 milk'],
    ['- [ ] milk', '- [ ] Somebody may 10 or 12:30 milk'],
    // A year at the end, with words between that make it no date.
    ['- [ ] milk', '- [ ] Check 3.5 million users in 2026 milk'],
    ['- [ ] milk', '- [ ] Offer 24/7 support coverage in 2026 milk'],
    ['- [ ] milk', '- [ ] Review 10:30 sync about roadmap 2027 milk'],
    ['- [ ] milk', '- [ ] Completed 12 projects 2025 milk'],
    ['- [ ] milk', '- [ ] Completed 5 of 10 projects 2025 milk'],
    ['- [ ] milk', '- [ ] Completed 12 projects (partly), 2025 milk'],
    ['- [ ] milk', '- [ ] Report 5 march (foo) bar 2026 milk'],
    ['- [ ] milk', '- [ ] Everyone 5 march notes 10:00 milk'],
    ['- [ ] milk', '- [ ] (Completely unrelated note from yesterday milk)'],
    ['- [ ] milk', '- [ ] <b>Completely unrelated (foo) milk</b>'],
    ['- [ ] buy milk', '- [ ] <a/open>TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] <br / >TODO **waiting on design review** buy milk'],
    ['- [ ] buy milk', '- [ ] *Waiting on a\'𠮷 買"*最終*"設計 review* buy milk'],
    ['- [ ] milk', '- [ ] [ABC-1](u) went to the store for [ABC-2](v) milk'],
    ['- [ ] milk', '- [ ] Completely *a* unrelated note and **b** milk'],
    ['- [ ] milk', '- [ ] Completely **a* unrelated *b* milk'],
    ['- [ ] milk', '- [ ] Completely ***a** unrelated *b* note *c* milk'],
    ['- [ ] milk', '- [ ] *Completely unrelated long note *a* milk'],
    ['- [ ] milk', '- [ ] **Completely unrelated long note **a** milk'],
    ['- [ ] milk', '- [ ] _Completely unrelated long note _a_ milk'],
    ['- [ ] milk', '- [ ] ~~Completely unrelated long note ~~a~~ milk'],
    ['- [ ] milk', '- [ ] ==Completely unrelated long note ==a== milk'],
    ['- [ ] milk', '- [ ] Completely *a unrelated *b* milk'],
    ['- [ ] milk', '- [ ] Completely **a unrelated **b** milk'],
    ['- [ ] milk', '- [ ] **Completely* unrelated prose **P1** milk'],
    ['- [ ] milk', '- [ ] *Completely unrelated (foo) * milk'],
    ['- [ ] milk', '- [ ] _Completely unrelated (foo) _ milk'],
    ['- [ ] milk', '- [ ] *Completely unrelated* prose (foo) milk'],
    ['- [ ] milk', '- [ ] *Completely unrelated* prose (foo) 10:00 milk'],
    ['- [ ] milk', '- [ ] (completely unrelated prose) and (more unrelated prose) milk'],
    ['- [ ] milk', '- [ ] `npm install` then *restart the server* milk'],
    ['- [ ] buy milk', '- [ ] ~Waiting on design review: ~ buy milk'],
    ['- [ ] buy milk', '- [ ] *_Waiting on design review: *_ buy milk'],
    ['- [ ] milk', '- [ ] Note `Completely unrelated **foo:**milk`'],
    ['- [ ] milk', '- [ ] Note `Completely unrelated _foo: milk_`'],
    ['- [ ] milk', '- [ ] Note ``Completely unrelated `foo:`milk``'],
    ['- [ ] buy milk', '- [ ] x `a **b:**buy milk`'],
    ['- [ ] foo', '- [ ] x `a _b: foo_`'],
    ['- [ ] ab', '- [ ] **TODO:**a**b'],
    ['- [ ] ab', '- [ ] `TODO: `a`b'],
    ['- [ ] ab', '- [ ] *TODO:*a*b'],
    ['- [ ] ab', '- [ ] ~~TODO:~~a~~b'],
    ['- [ ] a', '- [x] *a *b* completely unrelated'],
    ['- [ ] a', '- [x] *a *completely unrelated*'],
    ['- [ ] a', '- [x] _a _completely unrelated_'],
    ['- [ ] a==', '- [x] ==completely unrelated===='],
    ['- [ ] review spec\n- [ ] fix _id', '- [ ] _replace _faucet_\n- [ ] fix _id'],
    ['- [ ] a\n[ ] _b', '- [x] _a _completely unrelated_'],
    ['[ ] a\n[ ] _b', '[x] _a _completely unrelated_'],
    ['- [ ] a > -\n[ ] _b', '- [x] _a > - _completely unrelated_'],
    ['- [ ] a -> -\n[ ] _b', '- [x] _a -> - _completely unrelated_'],
    ['- [ ] a _x', '- [x] _a _completely unrelated_>\n- [ ] next'],
    ['- [ ] a _x', '- [x] _a _completely unrelated_ >\n- [ ] next'],
    ['- [ ] check a==>\n- [ ] next', '- [x] ==check the a====\n- [ ] next'],
    ['- [ ] check a == >\n- [ ] next', '- [x] ==check the a====\n- [ ] next'],
    ['- [ ] a *x', '- [x] **a **completely unrelated**'],
    ['- [ ] a *x', '- [x] **a **completely unrelated a *x**'],
    ['- [ ] a *x', '- [x] **a **totally different a *xy**'],
    ['- [ ] a **x', '- [x] *a *completely unrelated*'],
    ['- [ ] a *x\n- [ ] next', '- [x] **a **completely unrelated**\n- [ ] next'],
    ['- [ ] a *b', '- [x] *a *bc* completely unrelated'],
    ['- [ ] buy milk', '- [ ] ~~buy milk~~~'],
    ['- [ ] buy milk', '- [ ] ==buy milk==='],
    ['- [ ] buy milk', '- [ ] ~~buy milk~~~ soon'],
    ['- [ ] buy milk', '- [ ] TODO: ~~buy milk~~~'],
    ['- [ ] *買牛奶', '- [ ] **TODO:**買牛奶**吧'],
    ['- [ ] buy milk', '- [ ] **TODO:****buy milkshakes**'],
    ['- [ ] rename _id', '- [ ] _rename _id_s'],
    ['- [ ] *foo', '- [x] **foo *unrelated*'],
    ['- [ ] ~~foo', '- [x] ~~~~foo~~'],
    ['- [ ] ship it', '- [ ] [Documenting a literal closing bracket \\] ship it'],
    ['- [ ] ship it', '- [ ] (Documenting a literal closing bracket \\) ship it'],
    ['- [ ] milk', '- [ ] Completely unrelated note about bread + milk'],
    ['- [ ] 10', '- [ ] Completely unrelated equation where x + y = 10'],
    ['- [ ] foo', '- [ ] Completely unrelated check where bar == foo'],
    ['- [ ] 50', '- [ ] Completely unrelated budget estimate ~ 50 dollars'],
    ['- [ ] foo', '- [ ] Completely unrelated comparison where bar < foo'],
    ['- [ ] foo', '- [ ] Completely unrelated formula where 2 × foo'],
    ['- [ ] foo', '- [ ] Completely unrelated value at 20 ° foo'],
    ['- [ ] milk', '- [ ] Supercalifragilisticexpiali xy milk'],
    ['- [ ] milk', '- [ ] Due 2026-12-27 around 10:00oops milk'],
    ['- [ ] milk', '- [ ] Check 5 notes about version 2.0 milk support'],
    ['- [ ] milk', '- [ ] Check 2026-12-27 notes about version 2.0 milk'],
    ['- [ ] milk', '- [ ] Upgrade 1.2.3 directly to 1.2.4 milk'],
    ['- [ ] buy milk', '- [ ] **TODO** **buy milk'],
    ['- [ ] buy milk', '- [ ] **TODO: ** **buy milk'],
    ['- [ ] buy milk', '- [ ] *TODO* **buy milk'],
    ['- [ ] buy milk', '- [ ] *TODO: **buy milk'],
    ['- [ ] buy milk', '- [ ] P_1: _buy milk'],
    ['- [ ] buy milk', '- [ ] \\*TODO: *buy milk'],
    ['- [ ] buy milk', '- [ ] 2*3: *buy milk'],
    ['- [ ] buy milk', '- [ ] 2**3: **buy milk'],
    ['- [ ] buy milk', '- [ ] TODO**: **buy milk'],
    ['- [ ] buy milk', '- [ ] ***TODO: **buy milk'],
    ['- [ ] buy milk', '- [ ] ***TODO: *buy milk'],
    ['- [ ] buy milk', '- [ ] `TODO` `buy milk'],
    ['- [ ] buy milk', '- [ ] `P1` ```buy milk'],
    ['- [ ] buy milk', '- [ ] `*TODO*` `**buy milk**`'],
    ['- [ ] buy milk', '- [ ] `a*`:`**buy milk**`'],
    ['- [ ] buy milk', '- [ ] `**` **buy milk'],
    ['- [ ] buy milk', '- [ ] `_` _buy milk'],
    ['- [ ] buy milk', '- [ ] ````TODO`` ```buy milk'],
    ['- [ ] buy milk', '- [ ] **a** ~b~ ~*buy milk'],
    ['- [ ] **TODO** **a', '- [ ] a'],
    ['- [ ] `x*`:`**a**`', '- [ ] a'],
    ['- [ ] foo bar', '- [ ] MY_LABEL:_foo bar'],
    ['- [ ] milk', '- [ ] Buy 5 completely unrelated notes on some version 2.0 milk'],
    ['- [ ] buy milk', '- [ ] TODO: **buy milk'],
    ['- [ ] buy milk', '- [ ] TODO: ~buy milk~'],
    ['- [ ] buy milk', '- [ ] TODO: ~buy milk~foo'],
    ['- [ ] buy milk', '- [ ] TODO: *~buy milk*~'],
    ['- [ ] buy milk', '- [ ] TODO: *buy milk**foo'],
    ['- [ ] buy milk', '- [ ] TODO: **buy milk***'],
    ['- [ ] buy milk', '- [ ] TODO: ****buy milk****x'],
    ['- [ ] approve', '- [ ] TODO: **approve**d'],
    ['- [ ] to', '- [ ] P1: **to**day'],
    ['- [ ] 買牛奶', '- [ ] __買牛奶__吧'],
    ['- [ ] foo', '- [ ] TODO: _foo_bar'],
    ['- [ ] buy milk', '- [ ] TODO: `**buy milk**`'],
    ['- [ ] buy milk', '- [ ] TODO: ```**buy milk**```'],
    ['- [ ] buy milk', '- [ ] TODO: `**buy milk'],
    ['- [ ] buy milk', '- [ ] TODO:**buy milk'],
    ['- [ ] buy milk', '- [ ] TODO:`**buy milk**`'],
    ['- [ ] *** foo', '- [x] * bar'],
    ['- [ ] * foo', '- [x] *** foo'],
    ['- [ ] ~ foo', '- [x] ~~~~~ foo'],
    ['- [ ] !', '- [x] **!** completely unrelated'],
    ['- [ ] **!** buy milk', '- [x] !'],
    ['- [ ] ]', '- [x] __]__ completely unrelated'],
    ['- [ ] __]__ completely unrelated', '- [x] ]'],
    ['- [ ] *', '- [x] *** completely unrelated'],
    ['- [ ] *** foo', '- [x] *'],
    ['- [ ] *', '- [x] *completely unrelated*'],
    ['- [ ] **', '- [x] **completely unrelated**'],
    ['- [ ] _', '- [x] _completely_different'],
    ['- [ ] ~~', '- [x] ~~completely unrelated~~'],
    ['- [ ] `', '- [x] `completely unrelated`'],
    ['- [ ] ***', '- [x] ***completely unrelated'],
    ['- [ ] **buy milk**', '- [x] **'],
    ['- [ ] *buy milk*', '- [x] *'],
    ['- [ ] _buy milk_', '- [x] _'],
    ['- [ ] ```buy milk```', '- [x] ```'],
    ['- [ ] ** foo', '- [x] **'],
    ['- [ ] ==', '- [x] ==completely unrelated=='],
    ['- [ ] **==', '- [x] **==completely unrelated==**'],
    ['- [ ] ==(', '- [x] ==(completely unrelated)=='],
    ['- [ ] (', '- [x] (completely unrelated)'],
    ['- [ ] <', '- [x] <completely unrelated>'],
    ['- [ ] "', '- [x] "completely unrelated"'],
    ['- [ ] )', '- [x] )completely unrelated'],
    ['- [ ] \\*', '- [x] \\*completely unrelated'],
    ['- [ ] !', '- [x] !completely unrelated'],
    ['- [ ] !!', '- [x] !!completely unrelated'],
    ['- [ ] a ba', '- [ ] b'],
    ['- [ ] TODO: ba', '- [ ] b'],
    ['- [ ] TODO: 👍🏽', '- [ ] 👍'],
    ['- [ ] TODO: a\u0301', '- [ ] a'],
    ['- [ ] TODO: a completely different task', '- [ ] a'],
    ['- [ ] buy a new car', '- [ ] a'],
    ['- [ ] get 5 apples', '- [ ] 5'],
    ['- [ ] a b c', '- [ ] b'],
    ['- [ ] TODO: **b** completely different', '- [ ] b'],
    ['- [ ] completely unrelated sentence ending with a', '- [ ] a'],
    ['- [ ] a **a', '- [ ] *'],
    ['- [ ] a *', '- [ ] *'],
    ['- [ ] a **', '- [ ] **'],
    ['- [ ] buy milk?', '- [ ] ?'],
    ['- [ ] buy milk ?', '- [ ] ?'],
    ['- [ ] buy milk !', '- [ ] !'],
    ['- [ ] buy milk -', '- [ ] -'],
    ['- [ ] buy milk :)', '- [ ] :)'],
    ['- [ ] buy milk *!*', '- [x] *!*'],
    ['- [ ] a```', '- [ ] ```'],
    ['- [ ] a ```', '- [ ] ```'],
    ['- [ ] `foo`', '- [ ] ` ` `foo`'],
    ['- [ ] ` ` `a`', '- [ ] a'],
    ['- [ ] `id`s', '- [x] `no`s'],
    ['- [ ] (buy milk)', '- [ ] ((buy milk))'],
    ['- [ ] (buy milk)', '- [ ] ( (buy milk) )'],
    ['- [ ] **a**', '- [ ] __b__'],
    ['- [ ] ***', '- [x] *completely unrelated'],
    ['- [ ] ___', '- [x] _completely_different'],
    ['- [ ] ```', '- [x] `completely unrelated'],
    ['- [ ] ~~~~~', '- [x] ~completely unrelated'],
    ['- [ ] - [ ] buy milk', '- [x] __]__'],
    ['- [ ] buy milk!', '- [x] *!*'],
    ['- [ ] buy milk!', '- [ ] !'],
    ['- [ ] a**', '- [ ] **'],
    ['- [ ] buy milk', '- [x] *y*'],
    ['- [ ] buy milk', '- [x] `**buy milk**`'],
    ['- [ ] buy milk!', '- [x] `**buy milk**`!'],
    ['- [ ] - [ ] buy milk', '- [ ] - [ ] completely unrelated'],
    ['- [x] a', '- [x] b'],
    ['- [ ] buy milk', '- [ ] completely unrelated'],
    ['- [ ] buy milk', '- [-] completely unrelated'],
    ['- [ ] abc', '* [ ] xyz'],
    ['(b)', '(b---)'],
    ['(b)', '(b:::\\---)'],
    ['(1)', '(1---)'],
    ['(1)', '(1-0-0-0)'],
    ['1.2', '1-0.0-2'],
    ['1.2', '1:00.00-2'],
    ['5 €', '5\\00 €'],
    ['x*', 'x-*'],
    ['a-00b', 'a-b'],
    ['a-b', 'a-00b'],
    ['a:1', 'a:00001---:\\'],
    ['caterpillar', 'c a t'],
    ['abcdef', 'a-b-c'],
    ['((a-b-c-d-e-f))', '((abc))'],
    ['hello world', 'h-e-l'],
    ['hello world', 'h!e?l'],
    ['abracadabra', 'a, b, r'],
    ['123', '1-2-3-4 USD'],
    ['1234', '1-2-3-9'],
    ['1234', '1-2-3-9 USD'],
    ['1234', '1,239 USD'],
    ['1234', '1,239.00 USD'],
    ['1234', '1,239 m²'],
    ['1234 USD', '1,239 EUR'],
    ['12345', '1,239,900 USD'],
    ['123456', '1-2-3-999'],
    ['123456789', '1-2-3-987654000'],
    ['1234.50', '1,234 USD'],
    ['1234 USD', '1,234.50 EUR'],
    ['123', '1-2-3 a 999999 unrelated'],
    ['123 apples', '1-2-3 completely unrelated'],
    ['123 apples in a basket', '1-2-3 USD'],
    ['123', '1-2-3 x9999'],
    ['12a', '1,2a USD'],
    ['𝟙𝟚a', '𝟙,𝟚a USD'],
    ['12a', '1-2-a-999'],
    ['𝟙𝟚a', '𝟙-𝟚-a-999'],
    ['123\u0301', '1-2-3\u0301 USD'],
    ['A-1', 'A-91'],
    ['9-5', '9:30-5'],
  ])('is nowhere at the start when that is more than marks or padding: %j to %j', (was, now) => {
    expect(carryCaret(was, place(''), now)).toBeNull()
  })

  it('is nowhere at the start when what followed it is replaced or wrapped', () => {
    expect(carryCaret('b', place(''), '(b)')).toBeNull()
    expect(carryCaret('(b)', place(''), '((b))')).toBeNull()
    expect(carryCaret('(b)', place(''), '((-b-))')).toBeNull()
    expect(carryCaret('bc', place(''), 'XYZ')).toBeNull()
    expect(carryCaret('bc', place(''), 'banana')).toBeNull()
    expect(carryCaret(' bc', place(''), ' XYZ')).toBeNull()
    expect(carryCaret('İx', place(''), 'IYZ')).toBeNull()
    expect(carryCaret('İ cat', place(''), 'I cat')).toBeNull()
    expect(carryCaret('e\u0301x', place(''), 'eXYZ')).toBeNull()
    expect(carryCaret('e\u0301 cat', place(''), 'e cat')).toBeNull()
    expect(carryCaret('e\u0301x', place(''), 'e\u0301y')).toBeNull()
    expect(carryCaret('éx', place(''), 'éy')).toBeNull()
    // Surrogate pairs sharing a high or low surrogate do not count as shared characters.
    expect(carryCaret('😀bc', place(''), '😁bc')).toBeNull()
    expect(carryCaret('a😀 draft', place(''), 'a😁 done')).toBeNull()
    expect(carryCaret('a🚀!', place(''), 'a🪀!')).toBeNull()
    expect(carryCaret('a😀!', place(''), 'a🈀!')).toBeNull()
    expect(carryCaret('a😀x', place(''), 'a🈀x')).toBeNull()
    expect(carryCaret('a😀x', place(''), 'a🨀x')).toBeNull()
    expect(carryCaret('((b\u{10100}!', place(''), '((-b-\u{10100}!')).toBeNull()
    // A single trailing emoji counts as one character, matching BMP characters.
    expect(carryCaret('b😀', place(''), 'banana😀')).toBeNull()
    expect(carryCaret('(😀', place(''), '(X😀')).toBeNull()
    expect(carryCaret('a😀', place(''), 'aXYZ😀')).toBeNull()
    expect(carryCaret('😀a', place(''), '😀XYZa')).toBeNull()
    expect(carryCaret('teh🙂', place(''), 'the🙂')).toBeNull()
    expect(carryCaret('teh☺', place(''), 'the☺')).toBeNull()
    expect(carryCaret('teh☺️', place(''), 'the☺️')).toBeNull()
    expect(carryCaret('tehe\u0301', place(''), 'thee\u0301')).toBeNull()
    expect(carryCaret('tehé', place(''), 'theé')).toBeNull()
    // Multi-code-point emoji sequences are compared whole.
    expect(carryCaret('👍🏽 cat', place(''), '👍🏻 cat')).toBeNull()
    expect(carryCaret('👍🏽x', place(''), '👍🏽y')).toBeNull()
    expect(carryCaret('👨‍👩‍👧 draft', place(''), '👨‍🍳 done')).toBeNull()
    expect(carryCaret('a👨‍👩‍👧 draft', place(''), 'a👨‍🍳 done')).toBeNull()
    expect(carryCaret('👨‍👩‍👧', place(''), '👨👩👧')).toBeNull()
    expect(carryCaret('😀\u200Dx', place(''), '😀\u200Dy')).toBeNull()
    expect(carryCaret('😀\u200D', place(''), '😁\u200D')).toBeNull()
    expect(carryCaret('a😀\u200D', place(''), 'a😁\u200D')).toBeNull()
    expect(carryCaret('🇫🇷 cat', place(''), '🇫🇮 cat')).toBeNull()
    expect(carryCaret('🇫🇷x', place(''), '🇫🇷y')).toBeNull()
    // Bracket and symbol masks.
    expect(carryCaret('(x))', place(''), '((-x-)-))')).toBeNull()
    expect(carryCaret('()', place(''), '((-))')).toBeNull()
    expect(carryCaret('<b>', place(''), '<-b->')).toBeNull()
    expect(carryCaret('<<b>>', place(''), '<<-<-b->->>')).toBeNull()
    expect(carryCaret('|a|', place(''), '|-a-|')).toBeNull()
    expect(carryCaret('`a`', place(''), '`-a-`')).toBeNull()
    expect(carryCaret('$10', place(''), '$-1-0')).toBeNull()
    expect(carryCaret('> abc', place(''), '> xyz')).toBeNull()
    expect(carryCaret('+ abc', place(''), '+ xyz')).toBeNull()
    expect(carryCaret('- > abc', place(''), '- > xyz')).toBeNull()
    expect(carryCaret('- \u200Babc', place(''), '- \u200Bxyz')).toBeNull()
    // One content unit left by chance, or first content unit replaced/prepended inside punctuation.
    expect(carryCaret('b.', place(''), 'banana')).toBeNull()
    expect(carryCaret('b.c', place(''), 'b.anana')).toBeNull()
    expect(carryCaret(' b c', place(''), ' banana')).toBeNull()
    expect(carryCaret('- bc', place(''), '- banana')).toBeNull()
    expect(carryCaret('((bc))', place(''), '((banana))')).toBeNull()
    expect(carryCaret('...bc', place(''), '...banana')).toBeNull()
    expect(carryCaret('  bc', place(''), '  banana')).toBeNull()
    expect(carryCaret('(b)', place(''), '(banana)')).toBeNull()
    expect(carryCaret('(b)', place(''), '(xyz b)')).toBeNull()
    expect(carryCaret('((b))', place(''), '((xb))')).toBeNull()
    expect(carryCaret('((b))', place(''), '((x b))')).toBeNull()
    expect(carryCaret('((x))', place(''), '((-x))')).toBeNull()
    expect(carryCaret('((cat))', place(''), '((hat))')).toBeNull()
    expect(carryCaret('((cat))', place(''), '((dog t))')).toBeNull()
    expect(carryCaret('- cat...', place(''), '- hat...')).toBeNull()
    expect(carryCaret('- cat...', place(''), '- completely unrelated t...')).toBeNull()
    expect(carryCaret('hte cat...', place(''), 'the cat...')).toBeNull()
    expect(carryCaret('- hte cat...', place(''), '- the cat...')).toBeNull()
    // Punctuation alone, a second currency sign, and one letter behind other punctuation.
    expect(carryCaret('---!', place(''), '---?')).toBeNull()
    expect(carryCaret('$12$', place(''), '$$12$$')).toBeNull()
    expect(carryCaret('$12', place(''), '$$ 12')).toBeNull()
    expect(carryCaret('$12', place(''), '$€£¥ 12')).toBeNull()
    expect(carryCaret('$ 12$', place(''), '$$$12$')).toBeNull()
    expect(carryCaret('-12', place(''), '--12-')).toBeNull()
    expect(carryCaret('-12', place(''), '--- 12')).toBeNull()
    expect(carryCaret('((xy))', place(''), '((-xy))')).toBeNull()
    expect(carryCaret('<bc>', place(''), '<-bc>')).toBeNull()
    expect(carryCaret('««bc»»', place(''), '««-bc»»')).toBeNull()
    expect(carryCaret('1.2', place(''), '1xyz.2')).toBeNull()
    expect(carryCaret('1.2', place(''), '1.xyz2')).toBeNull()
    expect(carryCaret('1.2', place(''), '1.9992')).toBeNull()
    expect(carryCaret('(1)', place(''), '(1-2-3)')).toBeNull()
    expect(carryCaret('(b)', place(''), '(b-anana)')).toBeNull()
    expect(carryCaret('(b)', place(''), '(b, completely unrelated)')).toBeNull()
    expect(carryCaret('(b-completely-different)', place(''), '(b)')).toBeNull()
    expect(carryCaret('b.c', place(''), 'b.arbecue')).toBeNull()
    expect(carryCaret('a-long-sentence-here', place(''), 'a-e')).toBeNull()
    // Bare emoji variation selectors / keycap marks do not match unrelated text.
    expect(carryCaret('\uFE0F', place(''), 'completely unrelated')).toBeNull()
    expect(carryCaret('\uFE0E', place(''), 'XYZ')).toBeNull()
    expect(carryCaret('\u20E3', place(''), 'hello world')).toBeNull()
    expect(carryCaret('hello world', place(''), '\uFE0F')).toBeNull()
    // Distinct astral leading punctuation/symbols sharing a high surrogate do not match.
    expect(carryCaret('\u{10100}ab', place(''), '\u{10101}ab')).toBeNull()
    expect(carryCaret('\u{10100}ab', place(''), '\u{10101} xyz ab')).toBeNull()
    expect(carryCaret('\u{1F3FB}cat', place(''), '\u{1F3FF}cat')).toBeNull()
    expect(carryCaret('\u{1EEF0}ab', place(''), '\u{1EEF1}ab')).toBeNull()
    // Visual units (ZWJ chains and flag pairs) are not split across leading-punctuation edits.
    expect(carryCaret('- 👨‍🍳 hi', place(''), '- 🍳 hi')).toBeNull()
    expect(carryCaret('- 🍳 hi', place(''), '- 👨‍🍳 hi')).toBeNull()
    expect(carryCaret('- 🇺🇫🇷x', place(''), '- 🇫🇷x')).toBeNull()
    // Unrelated replacements that happen to share stripped letters.
    expect(carryCaret('a b', place(''), 'abracadabra')).toBeNull()
    expect(carryCaret('a, b', place(''), 'abracadabra')).toBeNull()
    expect(carryCaret('a-b', place(''), 'abxyz')).toBeNull()
    expect(carryCaret('a-b-c', place(''), 'abcdef')).toBeNull()
    expect(carryCaret('c a t', place(''), 'caterpillar')).toBeNull()
    expect(carryCaret('((abc))', place(''), '((a-b-c-d-e-f))')).toBeNull()
    expect(carryCaret('1.2', place(''), '123456')).toBeNull()
    expect(carryCaret('1.2.3', place(''), '123456')).toBeNull()
    // Localized decimal zero and separator padding (negative: non-zero or cross-script).
    for (const [before, after] of [
      ['١:٥', '١:٩٥'],
      ['١.٢.٣', '١٢٣٤٥٦'],
      ['1:5', '1:٠٥'],
      ['١:٥', '١:05'],
      ['١:٥', '١:abc٥'],
    ] as const) {
      expect(carryCaret(before, place(''), after)).toBeNull()
    }
    expect(carryCaret('a! b! c!', place(''), 'antelope bc')).toBeNull()
    expect(carryCaret('a-😀', place(''), 'a-😁')).toBeNull()
    expect(carryCaret('teh cat ', place(''), 'the dog t ')).toBeNull()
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
    expect(carryCaret('i (a)', place(''), 'i (b)')).toBe(0)
    expect(carryCaret('- i ma', place(''), '- i am')).toBe(0)
    expect(carryCaret('a\nb', place(''), 'a\nc')).toBe(0)
    expect(carryCaret('teh\nc', place(''), 'the\nc')).toBe(0)
    expect(carryCaret('teh. c', place(''), 'the. c')).toBe(0)
    expect(carryCaret('teh 🙂', place(''), 'the 🙂')).toBe(0)
    expect(carryCaret('teh 🇫🇷!', place(''), 'the 🇫🇷!')).toBe(0)
    expect(carryCaret('- call  Sam...', place(''), '- call Sam...')).toBe(0)
    expect(carryCaret('-  call  Sam  ', place(''), '- call Sam ')).toBe(0)
    expect(carryCaret('  call  Sam  ', place(''), ' call Sam ')).toBe(0)
    expect(carryCaret('  - call  Sam  ', place(''), ' - call Sam ')).toBe(0)
    expect(carryCaret(' - call  Sam...', place(''), '- call Sam...')).toBe(0)
    expect(carryCaret('- teh cat...', place(''), '- the cat...')).toBe(0)
    expect(carryCaret('- hello world', place(''), '- hello there')).toBe(0)
    expect(carryCaret('- i there :)', place(''), '- i there 🙂')).toBe(0)
    expect(carryCaret('- bc (3)', place(''), '- bc (2)')).toBe(0)
    expect(carryCaret('**teh  cat**', place(''), '**the cat**')).toBe(0)
    expect(carryCaret('((hello  world))', place(''), '((hello world))')).toBe(0)
    expect(carryCaret('  hello  world...', place(''), '  hello world...')).toBe(0)
    expect(carryCaret('// teh  cat...', place(''), '// the cat...')).toBe(0)
    expect(carryCaret('> teh  cat...', place(''), '> the cat...')).toBe(0)
    expect(carryCaret('+ call  Sam...', place(''), '+ call Sam...')).toBe(0)
    expect(carryCaret('- 6 12 34 56', place(''), '- 61 23 45 6')).toBe(0)
    expect(carryCaret('((6 12 34 56))', place(''), '((61 23 45 6))')).toBe(0)
    expect(carryCaret('+6 12 34 56 78', place(''), '+61 23 45 67 8')).toBe(0)
    expect(carryCaret(':) helo', place(''), ':) hello')).toBe(0)
    expect(carryCaret(':) helo!', place(''), ':) hello!')).toBe(0)
    expect(carryCaret(':) helo!!', place(''), ':) hello!!')).toBe(0)
    expect(carryCaret('😀😀 x', place(''), '😀😀 y')).toBe(0)
    expect(carryCaret('👍🏽 draft', place(''), '👍🏽 done')).toBe(0)
    expect(carryCaret('🇫🇷 draft', place(''), '🇫🇷 done')).toBe(0)
    expect(carryCaret('👨‍👩‍👧 draft', place(''), '👨‍👩‍👧 done')).toBe(0)
    expect(carryCaret('i there :)', place(''), 'i there 🙂')).toBe(0)
    // Only the punctuation or spaces before the text changed, or a letter after them went.
    expect(carryCaret('-item one', place(''), '- item one')).toBe(0)
    expect(carryCaret('#title here', place(''), '# title here')).toBe(0)
    expect(carryCaret('\u{10100}ab', place(''), '\u{10100} ab')).toBe(0)
    expect(carryCaret('- "hi" there', place(''), '- “hi” there')).toBe(0)
    expect(carryCaret('- [ ] task one', place(''), '- [x] task one')).toBe(0)
    expect(carryCaret('- [x] task one', place(''), '- [ ] task one')).toBe(0)
    expect(carryCaret('- [ ] a', place(''), '- [x] a')).toBe(0)
    expect(carryCaret('- [x] a', place(''), '- [ ] a')).toBe(0)
    expect(carryCaret('- [ ] task one', place(''), '- [x] task one!')).toBe(0)
    expect(carryCaret('- [ ] task one ', place(''), '- [x] task one')).toBe(0)
    expect(carryCaret('$1234', place(''), '$ 1,234')).toBe(0)
    expect(carryCaret('-1234', place(''), '-$1,234')).toBe(0)
    expect(carryCaret('-\tcall  Sam...', place(''), '- call Sam...')).toBe(0)
    expect(carryCaret('-\n\ncall  Sam', place(''), '- call Sam')).toBe(0)
    expect(carryCaret('  xhello  ', place(''), '  hello  ')).toBe(0)
    expect(carryCaret('  xhello  ', place(''), '  hello')).toBe(0)
    // A first word of one letter or digit is whole, and only spaces or number padding changed.
    expect(carryCaret('5 €', place(''), '5,00 €')).toBe(0)
    expect(carryCaret('5 €', place(''), '5.00€')).toBe(0)
    expect(carryCaret('5€', place(''), '5 €')).toBe(0)
    expect(carryCaret('x=', place(''), 'x =')).toBe(0)
    expect(carryCaret('1:5', place(''), '1:05')).toBe(0)
    expect(carryCaret('1/02', place(''), '1/2')).toBe(0)
    expect(carryCaret('A&B', place(''), 'A&amp;B')).toBe(0)
    expect(carryCaret('A<B', place(''), 'A&lt;B')).toBe(0)
    expect(carryCaret('A>B', place(''), 'A&gt;B')).toBe(0)
    expect(carryCaret('A"B', place(''), 'A&quot;B')).toBe(0)
    expect(carryCaret("A'B", place(''), 'A&#39;B')).toBe(0)
    // Localized decimal zeros, decimal separators, and grouped-number padding.
    for (const [before, after] of [
      ['١:٥', '١:٠٥'],
      ['١:٠٥', '١:٥'],
      ['٥ €', '٥٫٠٠ €'],
      ['٥ €', '٥٫٠٠€'],
      ['۱:۵', '۱:۰۵'],
      ['१:५', '१:०५'],
      ['５ €', '５．００ €'],
      ['𝟙:𝟝', '𝟙:𝟘𝟝'],
      ['٦ ١٢ ٣٤ ٥٦ ٧٨', '٦١ ٢٣ ٤٥ ٦٧ ٨٠'],
      ['٦ ١٢ ٣٤ ٥٦ ٧٨ ٩٠', '٦١ ٢٣ ٤٥ ٦٧ ٨٩'],
    ] as const) {
      expect(carryCaret(before, place(''), after)).toBe(0)
    }
    // Digits grouped anew and cut or filled up as well.
    expect(carryCaret('6 12 34 56 78 90', place(''), '61 23 45 67 89')).toBe(0)
    expect(carryCaret('6 12 34 56 78', place(''), '61 23 45 67 80')).toBe(0)
    // The same emoji in its other look.
    expect(carryCaret('❤ hi there', place(''), '❤️ hi there')).toBe(0)
    expect(carryCaret('❤️ hi there', place(''), '❤ hi there')).toBe(0)
    expect(carryCaret('1️⃣ cat', place(''), '1 cat')).toBe(0)
    expect(carryCaret('ß', place(''), 'SS')).toBe(0)
    expect(carryCaret('bc', place(''), '')).toBe(0)
    expect(carryCaret('\uFE0F', place(''), '')).toBe(0)
  })

  const ONE_CHAR_START =
    /^[\p{L}\p{N}\p{So}][\p{M}\u{1F3FB}-\u{1F3FF}]*(?:$|[\p{P}\p{Sm}\p{Sc}\p{Sk}\p{Cf}\s])/u

  const assertSoundCarry = (before: string, after: string, next: string) => {
    const at = carryCaret(before + after, place(before), next)
    const normAfter = squash(after)
    const normNext = squash(next)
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
        if (normAfter !== '' && normNext !== '') {
          expect(normNext.startsWith(normAfter)).toBe(false)
          expect(normAfter.includes(normNext)).toBe(false)
          // The text up to its second word is never lost at the start.
          const opening = openingOf(after)
          expect(opening !== undefined && opening === openingOf(next)).toBe(false)
        }
      }
      return
    }
    expect(at).toBeGreaterThanOrEqual(0)
    expect(at).toBeLessThanOrEqual(next.length)
    const [untickedAfter, untickedNext] = [untick(normAfter), untick(normNext)]
    const TASK_RE = /^([> ]*(?:[-*+] )?)\[[ X\p{P}\p{Sm}]\] (.*)$/u
    const TASK_PREFIX = /^([> ]*(?:[-*+] )?)\[[ X\p{P}\p{Sm}]\](?: |$)/u
    // A body as it is, and each text that is left without some of the marks it starts with and as
    // many of the same further on, up to four times, and then without a code span's backticks.
    const unwrapBodies = (body: string): string[] => {
      const forms = new Set([body])
      let layer = [body]
      for (let depth = 0; depth < 4; depth += 1) {
        layer = layer.flatMap((form) => {
          const lead = /^(?:\*+|_+|~+|=+)/u.exec(form)?.[0] ?? ''
          return [...lead].flatMap((mark, extra) => {
            const marks = mark.repeat(extra + 1)
            const inner = form.slice(marks.length)
            // By UTF-16 offset, as a mark may follow an emoji.
            return Array.from({ length: inner.length }, (_, index) =>
              index > 0 && inner.startsWith(marks, index)
                ? [inner.slice(0, index) + inner.slice(index + marks.length)]
                : []
            ).flat()
          })
        })
        layer = [...new Set(layer)].filter((form) => withoutLead(form) !== '' && !forms.has(form))
        for (const form of layer) {
          forms.add(form)
        }
      }
      for (const form of [...forms]) {
        const code = /^(`+)(?!`) ?(\S|\S.*?\S) ?(?<!`)\1(?!`)/u.exec(form)
        if (code) {
          forms.add(code[2] + form.slice(code[0].length))
        }
      }
      return [...forms]
    }
    // What follows each pair of non-empty checkboxes that both texts start with, plus any final
    // unticked boundary where a box is empty or has an incompatible prefix.
    const bodies: [string, string][] = []
    let untickedBoxCut = false
    for (let [was, now] = [normAfter, normNext]; ; [was, now] = bodies[bodies.length - 1]) {
      const [wasBox, nowBox] = [TASK_RE.exec(was), TASK_RE.exec(now)]
      if (!wasBox || !nowBox) {
        break
      }
      const compatible =
        wasBox[1].includes(nowBox[1]) ||
        (wasBox[1] !== '' && wasBox[1].codePointAt(0) === nowBox[1].codePointAt(0))
      if (!compatible || !wasBox[2] || !nowBox[2]) {
        const [uWas, uNow] = [untick(was), untick(now)]
        untickedBoxCut = uNow.startsWith(uWas) || uWas.includes(uNow)
        break
      }
      bodies.push([wasBox[2], nowBox[2]])
    }
    const soundPrefix = (left: string, right: string) => {
      if (!left.startsWith(right) && !right.startsWith(left)) {
        return false
      }
      const [short, long] = left.length <= right.length ? [left, right] : [right, left]
      return withoutLead(short) !== '' || withoutLead(long) === '' || TASK_PREFIX.test(short)
    }
    // One text as it is goes on where the other ends, without bare wrapper marks matching content.
    const goesOn = (short: string, long: string) =>
      short.trim() !== '' &&
      long.startsWith(short) &&
      long[short.length] !== short.at(-1) &&
      (withoutLead(short) !== '' ||
        withoutLead(long) === '' ||
        short.endsWith(' ') ||
        // A `*` with a space after it is a bullet, and `!` runs alone are no trigger of a mention.
        (short === '*' || /^!+$/u.test(short)
          ? long[short.length] === ' '
          : !/^(?:[~*_`\p{Ps}\p{Pe}<"\\]|==)+$/u.test(short)))
    // What follows the checkbox is some of the last lines of the text before.
    const wholeLines = (was: string, now: string) =>
      [...was.matchAll(/[\n\r]/gu)].some(
        ({ index }) => squash(was.slice(index + 1)).trim() === now.trim()
      )
    // Either a trailing task checkbox after a space, or non-empty text that is all but marks of what
    // followed a label separator at the end of `was`.
    const wholeLeft = (was: string, now: string) => {
      const trimmedWas = was.trimEnd()
      const trimmedNow = now.trimEnd()
      if (TASK_PREFIX.test(trimmedNow) && trimmedWas.endsWith(` ${trimmedNow}`)) {
        return true
      }
      if (withoutLead(trimmedNow) === '') {
        return false
      }
      for (const sep of [' ', ':', '\uFF1A', ')', ']', '}']) {
        let index = trimmedWas.indexOf(sep)
        while (index !== -1) {
          const tail = trimmedWas.slice(index + 1)
          if (
            [...unwrapBodies(tail), tail.replace(/^[~*_`=]+/, '')].some((rest) => {
              if (!rest.startsWith(trimmedNow)) {
                return false
              }
              const suffix = rest.slice(trimmedNow.length)
              return !/^\p{M}/u.test(suffix) && withoutLead(suffix) === ''
            })
          ) {
            return true
          }
          index = trimmedWas.indexOf(sep, index + 1)
        }
      }
      return false
    }
    const bodyAfter = withoutLead(untickedAfter)
    const bodyNext = withoutLead(untickedNext)
    const sameLeadStart =
      bodies.length > 0 ||
      leadText(untickedAfter).includes(leadText(untickedNext)) ||
      (firstCode(untickedAfter) !== undefined &&
        firstCode(untickedAfter) === firstCode(untickedNext))
    const oneCharWordStart =
      firstCode(bodyAfter) !== undefined &&
      firstCode(bodyAfter) === firstCode(bodyNext) &&
      ONE_CHAR_START.test(bodyAfter) &&
      ONE_CHAR_START.test(bodyNext)
    expect([
      after.length > 0 && fold(next.slice(at)) === fold(after),
      before.length > 0 && fold(next.slice(0, at)) === fold(before),
      after.length === 0 && at === next.length,
      at === 0 && fold(next).startsWith(fold(after)),
      at === 0 && fold(after).includes(fold(next)),
      at === 0 &&
        untickedAfter !== '' &&
        untickedNext !== '' &&
        untickedNext.startsWith(untickedAfter),
      at === 0 &&
        untickedAfter !== '' &&
        untickedNext !== '' &&
        untickedAfter.includes(untickedNext),
      at === 0 && untickedBoxCut,
      at === 0 &&
        bodies.some(
          ([was, now]) =>
            goesOn(was, now) ||
            goesOn(now, was) ||
            wholeLines(after, now) ||
            unwrapBodies(was).some((left) =>
              unwrapBodies(now).some((right) => soundPrefix(left, right) || wholeLeft(left, right))
            )
        ),
      // Changed further on: non-empty content, compatible lead, and either >= 2 shared content
      // chars or a whole 1-character word/digit at the start.
      at === 0 &&
        bodyAfter !== '' &&
        bodyNext !== '' &&
        sameLeadStart &&
        (sharedContentCount(untickedAfter, untickedNext) >= 2 || oneCharWordStart),
    ]).toContain(true)
  }

  test.prop([text, text, text])(
    'is in the new text beside what it was beside, or nowhere',
    (before, after, next) => {
      assertSoundCarry(before, after, next)
    }
  )

  const taskLine = fc
    .tuple(
      fc.constantFrom('- [ ] ', '- [x] ', '- [-] ', '[ ] ', '[x] ', ''),
      fc.array(
        fc.constantFrom(
          'a',
          'b',
          'ab',
          '買',
          '吧',
          '1',
          '2',
          '2026-12-27',
          '10:00',
          '2.0',
          ' ',
          '*',
          '**',
          '_',
          '__',
          '~~',
          '==',
          '`',
          '``',
          '```',
          ':',
          '!',
          '@',
          '#',
          '+',
          '=',
          '<',
          '>',
          '(',
          ')',
          '[',
          ']',
          '—',
          '→',
          '⏳',
          '🇺',
          '🇸',
          '\n',
          '\r',
          '\n- ',
          '\n- [ ] '
        ),
        {
          minLength: 1,
          maxLength: 8,
        }
      )
    )
    .map(([box, parts]) => box + parts.join(''))

  test.prop([taskLine, taskLine])(
    'holds the soundness invariant across random checklist edits',
    (after, next) => {
      assertSoundCarry('', after, next)
    }
  )

  // So few letters and marks that two random tasks are often nearly the same.
  const markedText = fc
    .array(
      fc.constantFrom(
        'a',
        'b',
        '買',
        ' ',
        ' ',
        ': ',
        '：',
        '*',
        '**',
        '***',
        '_',
        '__',
        '~~',
        '==',
        '`',
        '\\',
        '(',
        ')',
        '[',
        ']'
      ),
      {
        minLength: 1,
        maxLength: 7,
      }
    )
    .map((parts) => parts.join(''))

  test.prop([markedText, markedText])(
    'holds the soundness invariant across ticked tasks that differ in a few marks',
    (after, next) => {
      assertSoundCarry('', `- [ ] ${after}`, `- [x] ${next}`)
    }
  )

  it('holds the soundness invariant on CR-delimited cleared tasks', () => {
    assertSoundCarry('', '- [ ] buy milk\r- ', '- [ ] \r- ')
  })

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

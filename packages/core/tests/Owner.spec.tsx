import React, { createRef, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Mention, MentionsInput, createMarkupSerializer, createPlainTextSerializer } from '../src'
import type { MentionsInputChangeEvent, MentionsInputHandle, MentionComponentProps } from '../src'

const people = [{ id: 7, display: 'Ada' }]
function caret(at: number) {
  const input = screen.getByRole<HTMLTextAreaElement>('combobox')
  act(() => input.focus())
  input.setSelectionRange(at, at)
  fireEvent(document, new Event('selectionchange'))
  return input
}

it.each(['echo', 'reject', 'transform'] as const)(
  'binds a proposed caret unless the owner rejects the edit (%s)',
  (mode) => {
    const ref = createRef<MentionsInputHandle>()
    const changes = vi.fn()
    function Controlled() {
      const [value, setValue] = useState('ab')
      return (
        <MentionsInput
          ref={ref}
          value={value}
          onMentionsChange={(change) => {
            changes(change)
            if (mode !== 'reject')
              setValue(mode === 'echo' ? change.value : change.value.toUpperCase())
          }}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(
      <React.StrictMode>
        <Controlled />
      </React.StrictMode>
    )
    const input = caret(1)
    const restore = vi.spyOn(input, 'setSelectionRange')
    act(() => ref.current?.insertText('x'))
    expect(changes).toHaveBeenCalledOnce()
    expect(input.value).toBe({ echo: 'axb', reject: 'ab', transform: 'AXB' }[mode])
    expect(restore).toHaveBeenCalledTimes(mode === 'reject' ? 0 : 1)
    if (mode !== 'reject') expect(input.selectionStart).toBe(2)
  }
)

const upperCase = (value: string) => value.toUpperCase()
/** Keeps neither the text before a caret nor the text after it. */
const masked = (value: string) => `(${[...value].join('-')})`

describe('a caret in a value the owner made of an edit', () => {
  function Changing({
    initial,
    transform,
    ...props
  }: { initial: string; transform: (value: string) => string } & Partial<
    React.ComponentProps<typeof MentionsInput>
  >) {
    const [value, setValue] = useState(initial)
    return (
      <MentionsInput
        {...props}
        value={value}
        onMentionsChange={(change) => setValue(transform(change.value))}
      >
        <Mention data={people} />
      </MentionsInput>
    )
  }

  it.each([
    ['another letter case', 'ab', 1, 'x', upperCase, 'AXB', 2],
    ['a letter with two small forms', 'ος', 1, 'σ', upperCase, 'ΟΣΣ', 2],
    ['a trimmed start', 'ab', 0, ' x', (value) => value.trimStart(), 'xab', 1],
    ['a trimmed end', 'ab', 2, 'x ', (value) => value.trimEnd(), 'abx', 3],
    ['collapsed spaces', 'a b', 2, ' x', (value) => value.replaceAll(/ +/g, ' '), 'a xb', 3],
    ['a replaced shortcut', 'a:b', 2, ')', (value) => value.replace(':)', '☺'), 'a☺b', 2],
    ['a length limit', 'abcd', 1, 'x', (value) => value.slice(0, 4), 'axbc', 2],
    ['text put before it', 'ab', 1, 'x', (value) => `# ${value}`, '# axb', 4],
    ['text put after it', 'ab', 1, 'x', (value) => `${value}!`, 'axb!', 2],
    ['text put after it at the end', 'ab', 2, 'x', (value) => `${value}!`, 'abx!', 3],
    ['a suffix added to an empty field', '', 0, '5', (value) => `${value}%`, '5%', 1],
    ['a line break put after it at the end', 'ab', 2, 'x', (value) => `${value}\n`, 'abx\n', 3],
    [
      'a space put after it at the end',
      'a',
      1,
      ',',
      (value) => value.replace(/,$/, ', '),
      'a, ',
      3,
    ],
    ['a mention before it', '@[Ada](7)ab', 4, 'x', upperCase, 'ADAAXB', 5],
  ] satisfies [string, string, number, string, (value: string) => string, string, number][])(
    'stays by the text beside it: %s',
    (_name, initial, at, text, transform, shown, expected) => {
      const ref = createRef<MentionsInputHandle>()
      render(<Changing ref={ref} initial={initial} transform={transform} />)
      const input = caret(at)
      act(() => ref.current?.insertText(text))
      expect(input.value).toBe(shown)
      expect([input.selectionStart, input.selectionEnd]).toEqual([expected, expected])
    }
  )

  it.each([
    ['a thousands separator', '1,234', ',234', (value: string) => value.replace(/^,/, ''), '234'],
    ['a trimmed start', 'a bc', ' bc', (value: string) => value.trimStart(), 'bc'],
    ['text put after it', 'abc', 'bc', (value: string) => `${value}!`, 'bc!'],
    [
      'digits in groups of four',
      '1234 5678 9',
      '234 5678 9',
      (value: string) => value.replaceAll(' ', '').replaceAll(/(\d{4})(?=\d)/g, '$1 '),
      '2345 6789',
    ],
    [
      'collapsed spaces further on',
      'hello  world',
      'ello  world',
      (value: string) => value.replaceAll(/ +/g, ' '),
      'ello world',
    ],
    [
      'collapsed spaces in a bullet that ends in dots',
      ' - call  Sam...',
      '- call  Sam...',
      (value: string) => value.replaceAll(/ +/g, ' '),
      '- call Sam...',
    ],
    [
      'collapsed spaces at both ends of a bullet',
      ' -  call  Sam  ',
      '-  call  Sam  ',
      (value: string) => value.replaceAll(/ +/g, ' '),
      '- call Sam ',
    ],
    [
      'a bullet with a trailing edit',
      'a- hello world',
      '- hello world',
      (value: string) => value.replace('world', 'there'),
      '- hello there',
    ],
    [
      'a corrected word after a bullet',
      'a- teh cat...',
      '- teh cat...',
      (value: string) => value.replace('teh', 'the'),
      '- the cat...',
    ],
    [
      'a space put after a list mark',
      'a-item one',
      '-item one',
      (value: string) => value.replace(/^-(?=\S)/, '- '),
      '- item one',
    ],
    [
      'curled quotation marks',
      'a- "hi" there',
      '- "hi" there',
      (value: string) => value.replaceAll(/"([^"]*)"/g, '“$1”'),
      '- “hi” there',
    ],
    [
      'a ticked box',
      'a- [ ] task one',
      '- [ ] task one',
      (value: string) => value.replace('[ ]', '[x]'),
      '- [x] task one',
    ],
    [
      'a ticked one-letter box',
      'a- [ ] a',
      '- [ ] a',
      (value: string) => value.replace('[ ]', '[x]'),
      '- [x] a',
    ],
    [
      'a ticked box whose text is struck through',
      'a- [x] buy milk',
      '- [x] buy milk',
      (value: string) => value.replace(/(?<=\[x\] )(.+)/, '~~$1~~'),
      '- [x] ~~buy milk~~',
    ],
    [
      'a task that gets a label',
      'a- [ ] buy milk',
      '- [ ] buy milk',
      (value: string) => value.replace('] ', '] TODO: '),
      '- [ ] TODO: buy milk',
    ],
    [
      'a task that gets a label and italic formatting',
      'a- [ ] buy milk',
      '- [ ] buy milk',
      (value: string) => value.replace(/(?<=\] )(.+)/, 'TODO: _$1_'),
      '- [ ] TODO: _buy milk_',
    ],
    [
      'a task that gets the link of its issue',
      'a- [ ] ship it',
      '- [ ] ship it',
      (value: string) => value.replace('] ', '] [ABC-1](https://example.com/browse/ABC-1) '),
      '- [ ] [ABC-1](https://example.com/browse/ABC-1) ship it',
    ],
    [
      'a cleared task above an empty one',
      'a- [ ] #todo\n- [ ] ',
      '- [ ] #todo\n- [ ] ',
      (value: string) => value.replace('#todo', ''),
      '- [ ] \n- [ ] ',
    ],
    [
      'a long checklist whose last task changes its end',
      `a${'- [ ]\n'.repeat(5000)}buy milk?`,
      `${'- [ ]\n'.repeat(5000)}buy milk?`,
      (value: string) => value.replace('?', '!'),
      `${'- [ ]\n'.repeat(5000)}buy milk!`,
    ],
    [
      'a box marked as canceled',
      'a- [ ] task one',
      '- [ ] task one',
      (value: string) => value.replace('[ ]', '[-]'),
      '- [-] task one',
    ],
    [
      'a list item that becomes a task',
      'a- item one',
      '- item one',
      (value: string) => value.replace(/^- (?!\[)/, '- [ ] '),
      '- [ ] item one',
    ],
    [
      'a collapsed tab after a bullet',
      'a-\tcall  Sam...',
      '-\tcall  Sam...',
      (value: string) => value.replaceAll(/\s+/g, ' '),
      '- call Sam...',
    ],
    [
      'an amount that gets decimals',
      '1,25 €',
      '5 €',
      (value: string) => value.replace(/^(\d+) €$/, '$1,00 €'),
      '5,00 €',
    ],
    [
      'an amount that gets decimals without a space',
      '1,25 €',
      '5 €',
      (value: string) => value.replace(/^(\d+) €$/, '$1.00€'),
      '5.00€',
    ],
    [
      'an escaped angle bracket',
      'xA<B',
      'A<B',
      (value: string) => value.replaceAll('<', '&lt;'),
      'A&lt;B',
    ],
    [
      'minutes that get a zero',
      '11:5',
      '1:5',
      (value: string) => value.replace(/:(\d)$/, ':0$1'),
      '1:05',
    ],
    [
      'hours that become times',
      '19-5',
      '9-5',
      (value: string) => value.replace(/^(\d)-(\d)$/, '$1:00-$2:00'),
      '9:00-5:00',
    ],
    [
      'digits that become a time of day',
      '1930',
      '930',
      (value: string) => value.replace(/^(\d)(\d\d)$/, '$1:$2 AM'),
      '9:30 AM',
    ],
    [
      'an amount that gets a separator and its currency',
      '51234',
      '1234',
      (value: string) => value.replace(/^(\d)(\d{3})$/, '$1,$2 USD'),
      '1,234 USD',
    ],
    [
      'a seat number that gets a zero',
      'AA-1',
      'A-1',
      (value: string) => value.replace(/-(\d)$/, '-0$1'),
      'A-01',
    ],
    [
      'localized Arabic-Indic minutes that get a zero',
      '١١:٥',
      '١:٥',
      (value: string) => value.replace(/:([\u0660-\u0669])$/, ':٠$1'),
      '١:٠٥',
    ],
    [
      'localized Arabic-Indic amount that gets decimals',
      '١٫٢٥ €',
      '٥ €',
      (value: string) => value.replace(/^([\u0660-\u0669]+) €$/, '$1٫٠٠ €'),
      '٥٫٠٠ €',
    ],
    [
      'an emoji that gets its color',
      'a❤ hi there',
      '❤ hi there',
      (value: string) => value.replaceAll(/❤(?!\uFE0F)/gu, '❤\uFE0F'),
      '❤\uFE0F hi there',
    ],
    [
      'digits grouped in twos and cut to ten',
      '06 12 34 56 78 90',
      '6 12 34 56 78 90',
      (value: string) =>
        value
          .replaceAll(' ', '')
          .slice(0, 10)
          .replaceAll(/\d{2}(?=\d)/g, '$& '),
      '61 23 45 67 89',
    ],
    [
      'digits grouped in twos',
      '06 12 34 56 78',
      '6 12 34 56 78',
      (value: string) => value.replaceAll(' ', '').replaceAll(/\d{2}(?=\d)/g, '$& '),
      '61 23 45 67 8',
    ],
    [
      'a corrected first word',
      'ateh cat',
      'teh cat',
      (value: string) => value.replace('teh', 'the'),
      'the cat',
    ],
  ] as const)(
    'stays at the start after what came first is deleted: %s',
    async (_name, initial, left, transform, shown) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        render(<Changing initial={initial} transform={transform} />)
        const input = caret(1)
        fireEvent.input(input, { target: { value: left, selectionStart: 0, selectionEnd: 0 } })
        expect(input.value).toBe(shown)
        expect([input.selectionStart, input.selectionEnd]).toEqual([0, 0])
        await new Promise<void>((resolve) => queueMicrotask(resolve))
        expect(warn).not.toHaveBeenCalled()
      } finally {
        warn.mockRestore()
      }
    }
  )

  it('skips setSelectionRange when the browser already left the caret in place', () => {
    const ref = createRef<MentionsInputHandle>()
    render(<Changing ref={ref} initial="ab" transform={upperCase} />)
    const input = caret(2)
    const restore = vi.spyOn(input, 'setSelectionRange')
    act(() => ref.current?.insertText('x'))
    expect(input.value).toBe('ABX')
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3])
    expect(restore).not.toHaveBeenCalled()
  })

  it('counts the text a single-line input shows', () => {
    const ref = createRef<MentionsInputHandle>()
    render(<Changing ref={ref} singleLine initial={'a\nbc'} transform={upperCase} />)
    const input = caret(2)
    act(() => ref.current?.insertText('x'))
    expect(input.value).toBe('ABXC')
    expect(input.selectionStart).toBe(3)
  })

  it('keeps both ends of a range, as a native undo can leave', () => {
    render(<Changing initial="abcd" transform={upperCase} />)
    const input = caret(1)
    fireEvent.input(input, { target: { value: 'axxbcd', selectionStart: 1, selectionEnd: 3 } })
    expect(input.value).toBe('AXXBCD')
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 3])
  })

  it.each([
    ['abx', 1, 3, '!', 'abx!'],
    ['Write!', 5, 6, '!', 'Write!!'],
    ['Write!', 5, 6, '?!', 'Write!?!'],
    ['Write!', 4, 5, '!', 'Write!!'],
    ['Write!', 0, 5, '!', 'Write!!'],
    ['Write!.', 4, 5, '!.', 'Write!.!.'],
    ['Write!.', 5, 6, '!.', 'Write!.!.'],
    ['ab', 0, 1, '!', 'ab!'],
    ['ab', 0, 2, 'ab', 'abab'],
    ['a,', 1, 2, ' ', 'a, '],
  ])(
    'keeps a non-empty range [%i, %i] in %j before %j put after it',
    (text, start, end, added, shown) => {
      render(<Changing initial="a" transform={(value) => `${value}${added}`} />)
      const input = caret(1)
      fireEvent.input(input, {
        target: { value: text, selectionStart: start, selectionEnd: end },
      })
      expect(input.value).toBe(shown)
      expect([input.selectionStart, input.selectionEnd]).toEqual([start, end])
    }
  )

  it('keeps a range before appended text even when the owner also changes letter case', () => {
    render(<Changing initial="a" transform={(value) => `${value.toUpperCase()}!`} />)
    const input = caret(1)
    fireEvent.input(input, {
      target: { value: 'Write!', selectionStart: 5, selectionEnd: 6 },
    })
    expect(input.value).toBe('WRITE!!')
    expect([input.selectionStart, input.selectionEnd]).toEqual([5, 6])
  })

  it.each([
    ['the text it selects', 5],
    ['all of the text', 10],
  ])('keeps a range from the start over %s when text further on changes', async (_name, end) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      render(<Changing initial="a" transform={(value) => value.replace('wrld', 'world')} />)
      const input = caret(1)
      fireEvent.input(input, {
        target: { value: 'hello wrld', selectionStart: 0, selectionEnd: end },
      })
      expect(input.value).toBe('hello world')
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, end === 5 ? 5 : 11])
      await new Promise<void>((resolve) => queueMicrotask(resolve))
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('goes after the text an owner puts in a cleared field', () => {
    render(<Changing initial="ab" transform={(value) => value || 'none'} />)
    const input = caret(2)
    fireEvent.input(input, { target: { value: '', selectionStart: 0, selectionEnd: 0 } })
    expect(input.value).toBe('none')
    expect([input.selectionStart, input.selectionEnd]).toEqual([4, 4])
  })

  it.each(['XYZ', 'WXYZ', 'AXYZ'])(
    'drops a select-all range when the owner keeps neither side: %s',
    async (other) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        render(<Changing initial="abc" transform={() => other} />)
        const input = caret(3)
        const restore = vi.spyOn(input, 'setSelectionRange')
        fireEvent.input(input, { target: { value: 'abcd', selectionStart: 0, selectionEnd: 4 } })
        expect(input.value).toBe(other)
        expect(restore).not.toHaveBeenCalled()
        await new Promise<void>((resolve) => queueMicrotask(resolve))
        expect(warn).toHaveBeenCalledOnce()
      } finally {
        warn.mockRestore()
      }
    }
  )

  it.each([
    ['replaced task text behind a checkbox', 'a- [ ] buy milk', '- [ ] buy milk', '- [ ] xyz'],
    ['a mutated digit in a formatted amount', '51234', '1234', '1,239 USD'],
  ])(
    'drops a start caret when the owner changes more than marks or formatting: %s',
    async (_name, initial, left, replaced) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        render(<Changing initial={initial} transform={() => replaced} />)
        const input = caret(1)
        const restore = vi.spyOn(input, 'setSelectionRange')
        fireEvent.input(input, { target: { value: left, selectionStart: 0, selectionEnd: 0 } })
        expect(input.value).toBe(replaced)
        expect(restore).not.toHaveBeenCalled()
        await new Promise<void>((resolve) => queueMicrotask(resolve))
        expect(warn).toHaveBeenCalledOnce()
      } finally {
        warn.mockRestore()
      }
    }
  )

  it('drops a range when carried start passes carried end', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      render(<Changing initial="abxa" transform={() => 'a'} />)
      const input = caret(3)
      const restore = vi.spyOn(input, 'setSelectionRange')
      fireEvent.input(input, { target: { value: 'aba', selectionStart: 1, selectionEnd: 2 } })
      expect(input.value).toBe('a')
      expect(restore).not.toHaveBeenCalled()
      await new Promise<void>((resolve) => queueMicrotask(resolve))
      expect(warn).toHaveBeenCalledOnce()
    } finally {
      warn.mockRestore()
    }
  })

  it('keeps the suggestions open, and closes them on a pick', async () => {
    const ref = createRef<MentionsInputHandle>()
    render(<Changing ref={ref} initial="@ zz" transform={upperCase} />)
    const input = caret(1)
    act(() => ref.current?.insertText('a'))
    expect(input.value).toBe('@A ZZ')
    expect(input.selectionStart).toBe(2)
    await screen.findByRole('option')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('ADA ZZ')
    expect(input.selectionStart).toBe(3)
    fireEvent(document, new Event('selectionchange'))
    expect(screen.queryByRole('option')).toBeNull()
  })

  it('opens suggestions when the owner transforms synchronously with flushSync', async () => {
    const ref = createRef<MentionsInputHandle>()
    function Flushing() {
      const [value, setValue] = useState('@ zz')
      return (
        <MentionsInput
          ref={ref}
          value={value}
          onMentionsChange={(change) => {
            flushSync(() => setValue(change.value.toUpperCase()))
          }}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(<Flushing />)
    const input = caret(1)
    act(() => ref.current?.insertText('a'))
    expect(input.value).toBe('@A ZZ')
    expect(input.selectionStart).toBe(2)
    expect(await screen.findByRole('option')).toHaveTextContent('Ada')
  })

  it('keeps existing suggestions and the mounted list while refreshing a transformed query', async () => {
    const ref = createRef<MentionsInputHandle>()
    const pending: Array<{ query: string; resolve: (items: typeof people) => void }> = []
    const data = vi.fn(
      (query: string) =>
        new Promise<typeof people>((resolve) => {
          pending.push({ query, resolve })
        })
    )
    function AsyncChanging() {
      const [value, setValue] = useState('@ zz')
      return (
        <MentionsInput
          ref={ref}
          value={value}
          onMentionsChange={(change) => setValue(change.value.toUpperCase())}
        >
          <Mention data={data} debounceMs={10} />
        </MentionsInput>
      )
    }
    render(<AsyncChanging />)
    const input = caret(1)
    act(() => ref.current?.insertText('a'))
    await waitFor(() => expect(pending.some((entry) => entry.query === 'A')).toBe(true))
    await act(async () => {
      pending.at(-1)?.resolve([
        { id: 7, display: 'Ada' },
        { id: 8, display: 'Alan' },
      ])
    })
    const listBefore = screen.getByRole('listbox')
    expect(screen.getAllByRole('option')).toHaveLength(2)

    act(() => ref.current?.insertText('d'))
    expect(input.value).toBe('@AD ZZ')
    expect(input.selectionStart).toBe(3)
    // Existing rows and the listbox DOM node stay intact while the refreshed query loads.
    expect(screen.getByRole('listbox')).toBe(listBefore)
    expect(screen.getAllByRole('option')).toHaveLength(2)

    await waitFor(() => expect(pending.some((entry) => entry.query === 'AD')).toBe(true))
    await act(async () => {
      pending.at(-1)?.resolve([{ id: 7, display: 'Ada' }])
    })
    expect(screen.getByRole('listbox')).toBe(listBefore)
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })

  it('opens suggestions when a transform reveals a query', async () => {
    const ref = createRef<MentionsInputHandle>()
    render(<Changing ref={ref} initial="@" transform={(value) => value.trimEnd()} />)
    const input = caret(1)
    act(() => ref.current?.insertText('a '))
    expect(input.value).toBe('@a')
    expect(input.selectionStart).toBe(2)
    expect(await screen.findByRole('option')).toHaveTextContent('Ada')
  })

  it('keeps a plain-text mention closed on native select echoes after a transformed pick', async () => {
    const ref = createRef<MentionsInputHandle>()
    const serializer = createPlainTextSerializer('@')
    function PlainTextChanging() {
      const [value, setValue] = useState(' @ zz')
      return (
        <MentionsInput
          ref={ref}
          value={value}
          onMentionsChange={(change) => setValue(change.value.trimStart().toUpperCase())}
        >
          <Mention
            definition={{ kind: 'person', serializer }}
            data={[{ id: 'ada', display: 'Ada' }]}
          />
        </MentionsInput>
      )
    }
    render(<PlainTextChanging />)
    const input = caret(2)
    act(() => ref.current?.insertText('a'))
    expect(input.value).toBe('@A ZZ')
    expect(input.selectionStart).toBe(2)
    await screen.findByRole('option')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('@ADA ZZ')
    expect(input.selectionStart).toBe(4)
    fireEvent.select(input)
    fireEvent(document, new Event('selectionchange'))
    expect(screen.queryByRole('option')).toBeNull()
  })

  it('is left to the IME while it composes without emitting a dropped-caret warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      render(<Changing initial="ab" transform={upperCase} />)
      const input = caret(1)
      const restore = vi.spyOn(input, 'setSelectionRange')
      fireEvent.compositionStart(input)
      fireEvent.input(input, {
        target: { value: 'axb', selectionStart: 2, selectionEnd: 2 },
        isComposing: true,
        inputType: 'insertCompositionText',
        data: 'x',
      })
      expect(input.value).toBe('AXB')
      expect(restore).not.toHaveBeenCalled()
      await new Promise<void>((resolve) => queueMicrotask(resolve))
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('is left alone in a field that lost focus', () => {
    const ref = createRef<MentionsInputHandle>()
    const inputRef = createRef<HTMLTextAreaElement>()
    const leave = (value: string) => {
      inputRef.current?.blur()
      return value.toUpperCase()
    }
    render(<Changing ref={ref} inputRef={inputRef} initial="ab" transform={leave} />)
    const input = caret(1)
    const restore = vi.spyOn(input, 'setSelectionRange')
    act(() => ref.current?.insertText('x'))
    expect(input.value).toBe('AXB')
    expect(restore).not.toHaveBeenCalled()
  })

  it("gives way to the owner's own place for it", () => {
    const ref = createRef<MentionsInputHandle>()
    const inputRef = createRef<HTMLTextAreaElement>()
    function Placing() {
      const [value, setValue] = useState('ab')
      useLayoutEffect(() => {
        if (value !== 'ab') inputRef.current?.setSelectionRange(1, 1)
      }, [value])
      return (
        <MentionsInput
          ref={ref}
          inputRef={inputRef}
          value={value}
          onMentionsChange={(change) => setValue(change.value.toUpperCase())}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(<Placing />)
    const input = caret(1)
    act(() => ref.current?.insertText('x'))
    expect(input.value).toBe('AXB')
    expect(input.selectionStart).toBe(1)
  })
})

describe('the development warning for a dropped caret', () => {
  const flushMicrotasks = () => new Promise<void>((resolve) => queueMicrotask(resolve))
  function type(at: number, transform: (value: string) => string | null) {
    const ref = createRef<MentionsInputHandle>()
    function Controlled() {
      const [value, setValue] = useState('ab')
      return (
        <MentionsInput
          ref={ref}
          value={value}
          onMentionsChange={(change) => setValue((old) => transform(change.value) ?? old)}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    const rendered = render(<Controlled />)
    const input = caret(at)
    act(() => ref.current?.insertText('x'))
    return {
      input,
      unmount: rendered.unmount,
      insert: (text: string) => act(() => ref.current?.insertText(text)),
    }
  }
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    warn.mockRestore()
  })

  it('warns once when the owner keeps neither side of the caret and it moves', async () => {
    const { input, insert } = type(1, masked)
    expect(input.value).toBe('(a-x-b)')
    expect(input.selectionStart).toBe(7)
    await flushMicrotasks()
    expect(warn).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('the caret was not restored'))
    caret(1)
    insert('y')
    await flushMicrotasks()
    expect(input.value).toBe('((-y-a---x---b-))')
    expect(warn).toHaveBeenCalledOnce()
  })

  it.each([
    ['wrapped', 'ab', 'b', masked, '(b)'],
    ['wrapped with the same leading character', 'a(b)', '(b)', masked, '((-b-))'],
    ['wrapped when it had two brackets', 'a((b))', '((b))', masked, '((-(-b-)-))'],
    [
      'wrapped in angle brackets',
      'a<b>',
      '<b>',
      (value: string) => `<${[...value].join('-')}>`,
      '<<-b->>',
    ],
    ['replaced with text sharing the first letter', 'abc', 'bc', () => 'banana', 'banana'],
    [
      'replaced inside brackets sharing outer punctuation',
      'a((cat))',
      '((cat))',
      () => '((hat))',
      '((hat))',
    ],
    [
      'replaced after a bullet sharing only the first letter',
      'a- bc',
      '- bc',
      () => '- banana',
      '- banana',
    ],
    [
      'replaced with unrelated text sharing stripped letters',
      'xa b',
      'a b',
      () => 'abracadabra',
      'abracadabra',
    ],
    ['prefixed with a second currency sign and space', 'x$12', '$12', () => '$$ 12', '$$ 12'],
    ['masked with a dash inside brackets', 'a((xy))', '((xy))', () => '((-xy))', '((-xy))'],
    [
      'replaced with an unrelated subsequence inside parentheses',
      'a(b)',
      '(b)',
      () => '(b-anana)',
      '(b-anana)',
    ],
  ] as const)(
    'warns when the caret is at the start and the owner keeps nothing that followed it: %s',
    async (_name, initial, left, transform, shown) => {
      function Deleting() {
        const [value, setValue] = useState<string>(initial)
        return (
          <MentionsInput
            value={value}
            onMentionsChange={(change) => setValue(transform(change.value))}
          >
            <Mention data={people} />
          </MentionsInput>
        )
      }
      render(<Deleting />)
      const input = caret(1)
      fireEvent.input(input, { target: { value: left, selectionStart: 0, selectionEnd: 0 } })
      expect(input.value).toBe(shown)
      expect(input.selectionStart).toBe(shown.length)
      await flushMicrotasks()
      expect(warn).toHaveBeenCalledOnce()
    }
  )

  it('stays silent when singleLine toggles on the same commit as a transform', async () => {
    const ref = createRef<MentionsInputHandle>()
    function Toggling() {
      const [state, setState] = useState({ value: 'ab', singleLine: false })
      return (
        <MentionsInput
          ref={ref}
          singleLine={state.singleLine}
          value={state.value}
          onMentionsChange={(change) =>
            setState({ value: change.value.toUpperCase(), singleLine: true })
          }
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(<Toggling />)
    caret(1)
    act(() => ref.current?.insertText('x'))
    await flushMicrotasks()
    expect(screen.getByRole<HTMLInputElement>('combobox').value).toBe('AXB')
    expect(warn).not.toHaveBeenCalled()
  })

  it('stays silent when the selection moved before a transformed commit', async () => {
    const ref = createRef<MentionsInputHandle>()
    const inputRef = createRef<HTMLTextAreaElement>()
    function MovingBeforeTransform() {
      const [value, setValue] = useState('ab')
      return (
        <MentionsInput
          ref={ref}
          inputRef={inputRef}
          value={value}
          onMentionsChange={(change) => {
            inputRef.current?.setSelectionRange(0, 0)
            document.dispatchEvent(new Event('selectionchange'))
            setValue(change.value.toUpperCase())
          }}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(<MovingBeforeTransform />)
    caret(1)
    act(() => ref.current?.insertText('x'))
    await flushMicrotasks()
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['accepts the edit', 1, (value: string) => value, 'axb'],
    ['keeps the old value', 1, () => null, 'ab'],
    ['transforms it where the caret stays', 2, upperCase, 'ABX'],
    ['keeps the text beside the caret', 1, upperCase, 'AXB'],
    ['empties the field', 1, () => '', ''],
  ] as const)('stays silent when the owner %s', async (_name, at, transform, shown) => {
    expect(type(at, transform).input.value).toBe(shown)
    await flushMicrotasks()
    expect(warn).not.toHaveBeenCalled()
  })

  it('stays silent when the owner restores the selection in a layout effect after the update', async () => {
    const ref = createRef<MentionsInputHandle>()
    const inputRef = createRef<HTMLTextAreaElement>()
    function RestoringInLayoutEffect() {
      const [value, setValue] = useState('ab')
      const nextCaret = useRef<number | null>(null)
      useLayoutEffect(() => {
        if (nextCaret.current !== null && inputRef.current) {
          inputRef.current.setSelectionRange(nextCaret.current, nextCaret.current)
          nextCaret.current = null
        }
      }, [value])
      return (
        <MentionsInput
          ref={ref}
          inputRef={inputRef}
          value={value}
          onMentionsChange={(change) => {
            nextCaret.current = 4
            setValue(masked(change.value))
          }}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(<RestoringInLayoutEffect />)
    const input = caret(1)
    act(() => ref.current?.insertText('x'))
    await flushMicrotasks()
    expect(input.value).toBe('(a-x-b)')
    expect(input.selectionStart).toBe(4)
    expect(warn).not.toHaveBeenCalled()
  })

  it('stays silent when the owner restores the selection synchronously after flushSync', async () => {
    const ref = createRef<MentionsInputHandle>()
    const inputRef = createRef<HTMLTextAreaElement>()
    function RestoringAfterFlushSync() {
      const [value, setValue] = useState('ab')
      return (
        <MentionsInput
          ref={ref}
          inputRef={inputRef}
          value={value}
          onMentionsChange={(change) => {
            flushSync(() => setValue(masked(change.value)))
            inputRef.current?.setSelectionRange(4, 4)
          }}
        >
          <Mention data={people} />
        </MentionsInput>
      )
    }
    render(<RestoringAfterFlushSync />)
    const input = caret(1)
    act(() => ref.current?.insertText('x'))
    await flushMicrotasks()
    expect(input.value).toBe('(a-x-b)')
    expect(input.selectionStart).toBe(4)
    expect(warn).not.toHaveBeenCalled()
  })

  it('stays silent when the input unmounts or blurs before the microtask runs', async () => {
    const first = type(1, masked)
    first.unmount()
    await flushMicrotasks()
    expect(warn).not.toHaveBeenCalled()

    const second = type(1, masked)
    act(() => second.input.blur())
    await flushMicrotasks()
    expect(warn).not.toHaveBeenCalled()
  })

  it('stays silent in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(type(1, masked).input.value).toBe('(a-x-b)')
    await flushMicrotasks()
    expect(warn).not.toHaveBeenCalled()
  })

  it('stays silent, and keeps working, where there is no process', async () => {
    vi.stubGlobal('process', undefined)
    try {
      expect(type(1, masked).input.value).toBe('(a-x-b)')
      await flushMicrotasks()
    } finally {
      vi.unstubAllGlobals()
    }
    expect(warn).not.toHaveBeenCalled()
  })
})

it('treats a delayed echo as an external value and discards the original caret', () => {
  const ref = createRef<MentionsInputHandle>()
  const changes = vi.fn()
  const field = (value: string) => (
    <MentionsInput ref={ref} value={value} onMentionsChange={changes}>
      <Mention data={people} />
    </MentionsInput>
  )
  const { rerender } = render(field('ab'))
  const input = caret(1)
  const restore = vi.spyOn(input, 'setSelectionRange')
  act(() => ref.current?.insertText('x'))
  rerender(field('axb'))
  expect(restore).not.toHaveBeenCalled()
  expect(changes).toHaveBeenCalledOnce()
})

it('reports the chosen data, decoded occurrence and exact atomic removal in separate edits', async () => {
  const changes: MentionsInputChangeEvent[] = []
  const ref = createRef<MentionsInputHandle>()
  render(
    <MentionsInput ref={ref} defaultValue="@a" onMentionsChange={(event) => changes.push(event)}>
      <Mention data={people} />
    </MentionsInput>
  )
  const input = caret(2)
  await screen.findByRole('option')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(changes[0]).toMatchObject({
    cause: {
      type: 'pick',
      choice: people[0],
      mention: { kind: '@', id: '7', editing: 'atomic', plain: { start: 0, end: 3 } },
    },
    replaced: { start: 0, end: 2 },
    inserted: { start: 0, end: 9 },
    removedAtomic: [],
  })
  caret(1)
  act(() => ref.current?.insertText('X'))
  expect(changes[1]).toMatchObject({
    value: 'X',
    cause: { type: 'insert-text' },
    removedAtomic: changes[0].mentions,
  })
  expect(changes).toHaveLength(2)
})

interface Person extends Record<string, unknown> {
  team: string
  lead: { name: string }
}
const lead = { name: 'Grace' }
const staff = [{ id: 7, display: 'Ada', team: 'core', lead }]
it.each([
  ['a list', staff],
  ['a function', () => staff],
  ['a promise', async () => ({ items: staff, hasMore: false })],
] as const)('gives a pick the item its data supplied, from %s', async (_name, data) => {
  const changes: MentionsInputChangeEvent<Person>[] = []
  const serializer = createMarkupSerializer('@[__display__](__id__)')
  const insert = vi.spyOn(serializer, 'insert')
  render(
    <MentionsInput<Person> defaultValue="@a" onMentionsChange={(event) => changes.push(event)}>
      <Mention<Person> definition={{ kind: 'person', serializer }} data={data} />
    </MentionsInput>
  )
  const input = caret(2)
  await screen.findByRole('option')
  fireEvent.keyDown(input, { key: 'Enter' })
  const { cause } = changes[0]
  if (cause.type !== 'pick') throw new Error('Expected a pick')
  // The app's item, with the display it was listed under and without the list's own field.
  expect(cause.choice).toEqual({ id: 7, display: 'Ada', team: 'core', lead })
  expect(cause.choice.lead).toBe(lead)
  expect(cause.choice).not.toBe(staff[0])
  // A serializer still gets the id and display alone.
  expect(insert).toHaveBeenCalledExactlyOnceWith({ id: 7, display: 'Ada' })
})

it('stores a pick as its trigger does when the definition leaves the serializer out', async () => {
  const changes: MentionsInputChangeEvent[] = []
  const tag = {
    kind: 'tag',
    displayTransform: (_id: string | number, display?: string | null) => `#${String(display)}`,
  }
  render(
    <MentionsInput defaultValue="#a" onMentionsChange={(event) => changes.push(event)}>
      <Mention trigger="#" definition={tag} data={people} />
    </MentionsInput>
  )
  const input = caret(2)
  await screen.findByRole('option')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(changes[0]).toMatchObject({
    value: '#[Ada](7)',
    plainTextValue: '#Ada',
    cause: { type: 'pick', mention: { kind: 'tag', id: '7' } },
  })
  expect(input.value).toBe('#Ada')
})

it('closes on Escape before loading completes, ignores selection echoes and allows a real move', async () => {
  const source = vi.fn(() => new Promise<typeof people>(() => {}))
  render(
    <MentionsInput defaultValue="@a">
      <Mention isLoading data={source} />
    </MentionsInput>
  )
  const input = caret(2)
  expect(source).toHaveBeenCalledOnce()
  fireEvent.keyDown(input, { key: 'Escape' })
  fireEvent.select(input)
  expect(input.getAttribute('aria-expanded')).toBe('false')
  expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  expect(source).toHaveBeenCalledOnce()
  caret(1)
  await waitFor(() => expect(source).toHaveBeenCalledTimes(2))
})

it('invalidates a row immediately on a provider change without reparsing the owner', async () => {
  const serializer = createMarkupSerializer('@[__display__](__id__)')
  const spy = vi.spyOn(serializer, 'findAll')
  const definition = { kind: 'person', serializer }
  const changes = vi.fn()
  const field = (data: MentionComponentProps['data']) => (
    <MentionsInput value="@a" onMentionsChange={changes}>
      <Mention data={data} definition={definition} />
    </MentionsInput>
  )
  const { rerender } = render(field(people))
  const input = caret(2)
  await screen.findByRole('option')
  spy.mockClear()
  rerender(field(() => new Promise(() => {})))
  expect(screen.queryByRole('option')).toBeNull()
  expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true)
  expect(changes).not.toHaveBeenCalled()
  expect(spy).not.toHaveBeenCalled()
})

it('does not query or propose a programmatic change in a read-only editor', () => {
  const ref = createRef<MentionsInputHandle>()
  const source = vi.fn(() => people)
  const changes = vi.fn()
  render(
    <MentionsInput ref={ref} readOnly value="@a" onMentionsChange={changes}>
      <Mention data={source} />
    </MentionsInput>
  )
  caret(2)
  act(() => ref.current?.insertText('x'))
  expect(source).not.toHaveBeenCalled()
  expect(changes).not.toHaveBeenCalled()
})

it('does not restore a caret against a new definition even if the parent echoes the markup', () => {
  const ref = createRef<MentionsInputHandle>()
  const serializer = createMarkupSerializer('@[__display__](__id__)')
  const original = { kind: 'person', serializer }
  const updated = { ...original, displayTransform: () => 'Longer label' }
  function Redefine() {
    const [value, setValue] = useState('@[Ada](7)ab')
    return (
      <MentionsInput ref={ref} value={value} onMentionsChange={(event) => setValue(event.value)}>
        <Mention definition={value.endsWith('axb') ? updated : original} data={people} />
      </MentionsInput>
    )
  }
  render(<Redefine />)
  const input = caret(4)
  const restore = vi.spyOn(input, 'setSelectionRange')
  act(() => ref.current?.insertText('x'))
  expect(input.value).toBe('Longer labelaxb')
  expect(restore).not.toHaveBeenCalled()
})

it('orders identical ranges by kind even when a literal shorthand competes with a definition', () => {
  const serializer = createMarkupSerializer('@[__display__](__id__)')
  const custom = (
    <Mention
      key="override"
      definition={{ kind: 'z', serializer, displayTransform: () => 'Other' }}
      data={people}
    />
  )
  const shorthand = <Mention key="default" data={people} />
  const { rerender } = render(
    <MentionsInput value="@[Ada](7)">{[custom, shorthand]}</MentionsInput>
  )
  const input = screen.getByRole<HTMLTextAreaElement>('combobox')
  expect(input.value).toBe('Ada')
  rerender(<MentionsInput value="@[Ada](7)">{[shorthand, custom]}</MentionsInput>)
  expect(input.value).toBe('Ada')
})

it('does not replay a proposed caret over a newer selection before the owner commits', () => {
  const ref = createRef<MentionsInputHandle>()
  const inputRef = createRef<HTMLTextAreaElement>()
  function SelectDuringChange() {
    const [value, setValue] = useState('ab')
    return (
      <MentionsInput
        ref={ref}
        inputRef={inputRef}
        value={value}
        onMentionsChange={(change) => {
          inputRef.current?.setSelectionRange(0, 0)
          document.dispatchEvent(new Event('selectionchange'))
          setValue(change.value)
        }}
      >
        <Mention data={people} />
      </MentionsInput>
    )
  }
  render(<SelectDuringChange />)
  const input = caret(1)
  const restore = vi.spyOn(input, 'setSelectionRange')
  act(() => ref.current?.insertText('x'))
  expect(input.value).toBe('axb')
  expect(restore).toHaveBeenCalledWith(0, 0)
  expect(restore).not.toHaveBeenCalledWith(2, 2)
})

it.each([true, false])(
  'chains reentrant commands and discards rejected proposals (accept=%s)',
  (accept) => {
    const ref = createRef<MentionsInputHandle>()
    const data = vi.fn(() => new Promise<typeof people>(() => {}))
    const changes: string[][] = []
    function Composer() {
      const [value, setValue] = useState('!')
      return (
        <MentionsInput
          ref={ref}
          value={value}
          onMentionsChange={(e) => {
            changes.push([e.previousValue, e.value])
            if (accept) setValue(e.value)
            if (e.value === '@a!') ref.current!.insertText('b')
          }}
        >
          <Mention data={data} />
        </MentionsInput>
      )
    }
    render(<Composer />)
    const input = caret(0)
    act(() => ref.current!.insertText('@a'))
    expect(changes).toEqual([
      ['!', '@a!'],
      ['@a!', '@ab!'],
    ])
    expect(data.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['ab'])
    expect(input.value).toBe(accept ? '@ab!' : '!')
    expect(input.selectionStart).toBe(accept ? 3 : 0)
    act(() => ref.current!.insertText('c'))
    expect(changes.at(-1)).toEqual(accept ? ['@ab!', '@abc!'] : ['!', 'c!'])
  }
)

it.each(['loading', 'empty', 'error'])(
  'exposes only mounted ARIA targets during %s',
  async (phase) => {
    const data =
      phase === 'loading'
        ? () => new Promise<typeof people>(() => {})
        : phase === 'empty'
          ? []
          : () => Promise.reject(new Error('offline'))
    render(
      <MentionsInput defaultValue="@a">
        <Mention data={data} />
      </MentionsInput>
    )
    const input = caret(2)
    await act(async () => {
      await Promise.resolve()
    })
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.hasAttribute('aria-controls')).toBe(false)
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  }
)

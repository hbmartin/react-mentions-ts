import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  Mention,
  MentionsInput,
  createMarkupSerializer,
  getSubstringIndex,
  makeTriggerRegex,
  type MentionsInputHandle,
  type MentionSearchContext,
} from '../src'
import { parse, project } from '../src/engine/document'
import { copy, edit, selection } from '../src/engine/edits'
import { getDataProvider } from '../src/MentionsInputSelectors'
import { DEFAULT_MENTION_PROPS } from '../src/MentionDefaultProps'

const people = [{ id: '7', display: 'Ada' }]
const person = { kind: 'person', serializer: createMarkupSerializer('@[__display__](__id__)') }
const team = { kind: 'team', serializer: createMarkupSerializer('#[__display__](__id__)') }
function select(start: number, end = start) {
  const input = screen.getByRole<HTMLTextAreaElement>('combobox')
  act(() => input.focus())
  input.setSelectionRange(start, end)
  fireEvent(document, new Event('selectionchange'))
  return input
}

it('rejects an out-of-bounds selection supplied with a native edit', () => {
  const view = project(parse('ab', []), false)
  const result = edit(
    { view, selection: selection(2), config: [] },
    {
      type: 'input',
      inputType: 'insertText',
      data: 'c',
      textAfter: 'abc',
      selectionAfter: selection(4),
      composing: false,
    }
  )
  expect(result).toMatchObject({ type: 'rejected', reason: 'invalid-range' })
})

it('reuses the document when the same definitions change presentation order', () => {
  const reads = vi.spyOn(person.serializer, 'findAll')
  const users = <Mention key="users" data={people} definition={person} />
  const teams = <Mention key="teams" data={people} trigger="#" definition={team} />
  const field = (reverse: boolean) => (
    <MentionsInput value="@[Ada](7) #[Ops](4)">
      {reverse ? [teams, users] : [users, teams]}
    </MentionsInput>
  )
  try {
    const { rerender } = render(field(false))
    reads.mockClear()
    rerender(field(true))
    expect(reads).not.toHaveBeenCalled()
  } finally {
    reads.mockRestore()
  }
})

it('distinguishes two occurrences at the same plain offset when highlighting a range', () => {
  const definition = {
    ...person,
    displayTransform: (id: string | number) => (id === '0' ? '' : 'Ada'),
  }
  const report = vi.fn()
  render(
    <MentionsInput defaultValue="@[Hidden](0)@[Ada](7)" onMentionSelectionChange={report}>
      <Mention definition={definition} data={people} />
    </MentionsInput>
  )
  select(0, 3)
  const selected = report.mock.calls.at(-1)?.[0]
  expect(selected).toMatchObject([{ id: '7', selection: 'full' }])
  const spans = Array.from(document.querySelectorAll('[data-slot=mention]'))
  expect(spans.map((node) => node.getAttribute('data-mention-selection'))).toEqual([null, 'full'])
})

it('leaves no superseded sibling request live after a provider edits synchronously', async () => {
  const ref = createRef<MentionsInputHandle>()
  const calls: { query: string; signal: AbortSignal }[] = []
  function first(q: string) {
    if (q === 'a') ref.current!.insertText('b')
    return people
  }
  function second(query: string, { signal }: MentionSearchContext) {
    calls.push({ query, signal })
    return new Promise<typeof people>(() => {})
  }
  render(
    <MentionsInput ref={ref}>
      <Mention definition={person} data={first} />
      <Mention definition={team} data={second} />
    </MentionsInput>
  )
  const input = select(0)
  act(() => ref.current!.insertText('@a'))
  await act(async () => {
    await Promise.resolve()
  })
  expect(input.value).toBe('@ab')
  expect(calls.filter((call) => !call.signal.aborted).map((call) => call.query)).toEqual(['ab'])
})

it('prevents an abandoned request from mutating a newer query after Escape', async () => {
  let release!: (result: typeof people) => void
  const data = vi.fn(
    () =>
      new Promise<typeof people>((resolve) => {
        release = resolve
      })
  )
  render(
    <MentionsInput defaultValue="@a">
      <Mention data={data} />
    </MentionsInput>
  )
  const input = select(2)
  const stale = release
  fireEvent.keyDown(input, { key: 'Escape' })
  select(1)
  expect(data).toHaveBeenCalledTimes(2)
  await act(async () => stale(people))
  expect(screen.queryByRole('option')).toBeNull()
  await act(async () => release(people))
  expect(screen.getByRole('option')).toHaveTextContent('Ada')
})

// Minimal cases from #317, tests/property/FINDINGS.md. Offsets in a
// normalized search key are not necessarily offsets in the original display.

it('PBT-005 allows a different emoji sharing a surrogate with a literal trigger', () => {
  expect(makeTriggerRegex('🐀').exec('🐀😀')?.slice(1)).toEqual(['🐀😀', '😀'])
})

it('PBT-010 maps an empty folded match to a finite start', () => {
  expect(getSubstringIndex('', '', true)).toBe(0)
})

it('PBT-011 reports a match in the source display after case expansion', () => {
  const display = 'İlker Ayşe'
  expect(getSubstringIndex(display, 'ay')).toBe(display.indexOf('Ay'))
})

it('PBT-012 maps both highlight boundaries back to the decomposed display', async () => {
  const display = 'Franc\u0327ois'
  const provider = getDataProvider([{ id: '1', display }], {
    ignoreAccents: true,
    signal: new AbortController().signal,
    getSubstringIndex,
  })
  const { items } = await provider('ço')
  expect(items.map(({ id, highlights }) => ({ id, highlights }))).toEqual([
    { id: '1', highlights: [{ start: 4, end: 7 }] },
  ])
  expect(display.slice(4, 7)).toBe('c\u0327o')
})

describe('PBT-025 a paste or insertText of the selected text', () => {
  const setup = () => {
    const onMentionsChange = vi.fn()
    const ref = createRef<MentionsInputHandle>()
    render(
      <MentionsInput ref={ref} value="x@y" onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={people} definition={person} />
      </MentionsInput>
    )
    return { input: select(1, 2), onMentionsChange, ref }
  }

  it('puts the caret after the pasted text, as a native paste does', () => {
    const { input, onMentionsChange } = setup()
    const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { getData: (type: string) => (type === 'text/plain' ? '@' : '') },
    })
    fireEvent(input, paste)
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['x@y', 2, 2])
    expect(onMentionsChange).not.toHaveBeenCalled()
  })

  it('puts the caret after the inserted text', () => {
    const { input, onMentionsChange, ref } = setup()
    act(() => ref.current?.insertText('@'))
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['x@y', 2, 2])
    expect(onMentionsChange).not.toHaveBeenCalled()
  })

  it('leaves a caret that is already there, and changes nothing', () => {
    const view = project(parse('x@y', []), false)
    expect(
      edit({ view, config: [], selection: selection(2) }, { type: 'insert-text', text: '' })
    ).toEqual({ type: 'unchanged' })
  })

  const paste = (input: HTMLElement, text: string) =>
    fireEvent(
      input,
      Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') },
      })
    )

  it('leaves focus where onPaste moved it', () => {
    render(
      <>
        <MentionsInput defaultValue="abcde" onPaste={() => screen.getByLabelText('next').focus()}>
          <Mention data={people} definition={person} />
        </MentionsInput>
        <input aria-label="next" />
      </>
    )
    paste(select(1, 3), 'bc')
    expect(document.activeElement).toBe(screen.getByLabelText('next'))
  })

  it('places the caret before focusing, so an onFocus command reads it', () => {
    const ref = createRef<MentionsInputHandle>()
    const onMentionsChange = vi.fn()
    render(
      <MentionsInput
        ref={ref}
        defaultValue="abcde"
        onFocus={() => ref.current?.insertText('X')}
        onMentionsChange={onMentionsChange}
      >
        <Mention data={people} definition={person} />
      </MentionsInput>
    )
    const input = screen.getByRole<HTMLTextAreaElement>('combobox')
    input.setSelectionRange(1, 3)
    act(() => ref.current?.insertText('bc'))
    expect(onMentionsChange.mock.calls.map(([change]) => change.value)).toEqual(['abcXde'])
    expect([input.value, input.selectionStart]).toEqual(['abcXde', 4])
  })

  it('moves the caret of a pending change, so the next command in the batch reads it', () => {
    const ref = createRef<MentionsInputHandle>()
    const values: string[] = []
    render(
      <MentionsInput
        ref={ref}
        defaultValue="aXde"
        onMentionsChange={(change) => {
          values.push(change.value)
          if ((change.nativeEvent as InputEvent | undefined)?.inputType === 'historyUndo') {
            ref.current?.insertText('bc')
            ref.current?.insertText('Y')
          }
        }}
      >
        <Mention data={people} definition={person} />
      </MentionsInput>
    )
    // A native undo restores "abcde" with "bc" selected.
    const input = select(2)
    fireEvent(input, new InputEvent('beforeinput', { bubbles: true, inputType: 'historyUndo' }))
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
      input,
      'abcde'
    )
    input.setSelectionRange(1, 3)
    act(() => {
      fireEvent(input, new InputEvent('input', { bubbles: true, inputType: 'historyUndo' }))
    })
    expect(values).toEqual(['abcde', 'abcYde'])
    expect([input.value, input.selectionStart]).toEqual(['abcYde', 4])
  })
})

describe('PBT-026 a single-line input that shows nothing holds nothing', () => {
  const config = [
    { ...DEFAULT_MENTION_PROPS, data: [], serializer: person.serializer, definition: person },
  ]
  const deleteAll = (value: string, start: number, end: number) => {
    const view = project(parse(value, config), true)
    const result = edit(
      { view, config, selection: selection(start, end) },
      {
        type: 'input',
        inputType: 'deleteContentBackward',
        data: null,
        textAfter: view.text.slice(0, start) + view.text.slice(end),
        selectionAfter: selection(start),
        composing: false,
      }
    )
    return result.type === 'changed' ? result.doc.value : value
  }

  it('removes the hidden breaks with the last visible text', () => {
    expect(deleteAll('ab\n', 0, 2)).toBe('')
    expect(deleteAll('\na\n\nb\r\n', 0, 2)).toBe('')
    let value = 'ac\nd'
    for (const caret of [3, 2, 1]) {
      value = deleteAll(value, caret - 1, caret)
    }
    expect(value).toBe('')
  })

  it('removes the hidden breaks with the last visible mention', () => {
    expect(deleteAll('\n@[Ada](7)', 2, 3)).toBe('')
    expect(deleteAll('@[Ada](7)\n', 0, 1)).toBe('')
    expect(deleteAll('\n@[Ada](7)\n@[Ada](7)', 2, 6)).toBe('')
  })

  it('keeps the hidden breaks beside an edit of some of the text', () => {
    expect(deleteAll('a\nb\n', 1, 2)).toBe('a\n\n')
    expect(deleteAll('\nab', 0, 1)).toBe('\nb')
    expect(deleteAll('x\n@[Ada](7)', 3, 4)).toBe('x\n')
  })

  describe('beside a mention the input hides', () => {
    const hiding = [{ ...config[0], displayTransform: () => '' }]
    const frameOf = (value: string, start: number, end = start) => ({
      view: project(parse(value, hiding), true),
      config: hiding,
      selection: selection(start, end),
    })
    const valueAfter = (result: ReturnType<typeof edit>) =>
      result.type === 'changed' ? result.doc.value : result.type
    const value = '@[Hidden](7)\nold\n'

    it('keeps them when text replaces everything the input shows', () => {
      const typed = edit(frameOf(value, 0, 3), {
        type: 'input',
        inputType: 'insertText',
        data: 'x',
        textAfter: 'x',
        selectionAfter: selection(1),
        composing: false,
      })
      expect(valueAfter(typed)).toBe('@[Hidden](7)\nx\n')
      expect(typed.type === 'changed' && typed.removedAtomic).toEqual([])
      expect(valueAfter(edit(frameOf(value, 0, 3), { type: 'insert-text', text: 'y' }))).toBe(
        '@[Hidden](7)\ny\n'
      )
      expect(valueAfter(edit(frameOf(value, 0, 3), { type: 'paste', text: 'old' }))).toBe(
        'unchanged'
      )
    })

    it('removes them with a deletion of the last visible text', () => {
      const deleted = edit(frameOf(value, 0, 3), {
        type: 'input',
        inputType: 'deleteContentForward',
        data: null,
        textAfter: '',
        selectionAfter: selection(0),
        composing: false,
      })
      expect(valueAfter(deleted)).toBe('')
    })

    it('puts what a cut removes on the clipboard, so pasting it back restores the value', () => {
      const before = frameOf('@[Hidden](7)old', 0, 3)
      expect(copy(before)).toMatchObject({ text: 'old', markup: 'old' })
      expect(copy(before, true)).toMatchObject({ text: 'old', markup: '@[Hidden](7)old' })
      expect(valueAfter(edit(before, { type: 'cut' }))).toBe('')
      expect(valueAfter(edit(frameOf('', 0), { type: 'paste', text: '@[Hidden](7)old' }))).toBe(
        '@[Hidden](7)old'
      )
    })

    const copied = (type: 'copy' | 'cut', input: HTMLElement) => {
      const formats = new Map<string, string>()
      const clipboardData = {
        setData: (format: string, text: string) => formats.set(format, text),
      }
      fireEvent(
        input,
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clipboardData })
      )
      return formats
    }

    it('shows other apps the selection alone, for a cut as for a copy', () => {
      const onMentionsChange = vi.fn()
      render(
        <MentionsInput
          singleLine
          defaultValue={'\nold\n'}
          onMentionsChange={(event) => onMentionsChange(event.value)}
        >
          <Mention data={people} definition={person} />
        </MentionsInput>
      )
      const input = select(0, 3)
      const bodies = (['copy', 'cut'] as const).map((type) => {
        const body = document.createElement('div')
        body.innerHTML = copied(type, input).get('text/html') ?? ''
        return body.firstElementChild?.innerHTML
      })
      expect(bodies).toEqual(['old', 'old'])
      expect(onMentionsChange.mock.calls).toEqual([['']])
    })

    it('restores the value from HTML alone when the cut grew to a whole mention', () => {
      const stored = '@[Hidden](8)\n@[Ada](7)\n'
      const onMentionsChange = vi.fn()
      render(
        <MentionsInput
          singleLine
          defaultValue={stored}
          onMentionsChange={(event) => onMentionsChange(event.value)}
        >
          <Mention
            data={people}
            definition={{
              ...person,
              displayTransform: (id, display) => (id === '8' ? '' : (display ?? String(id))),
            }}
          />
        </MentionsInput>
      )
      const input = select(1, 2)
      const formats = copied('cut', input)
      expect(formats.get('text/plain')).toBe('d')
      // An app that drops the custom type.
      formats.delete('text/react-mentions')
      const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: (format: string) => formats.get(format) ?? '' },
      })
      fireEvent(input, paste)
      expect(onMentionsChange.mock.calls).toEqual([[''], [stored]])
    })

    it('writes the removed markup, and the visible text, to the clipboard on cut', () => {
      const onMentionsChange = vi.fn()
      render(
        <MentionsInput
          singleLine
          defaultValue="@[Hidden](7)old"
          onMentionsChange={(event) => onMentionsChange(event.value)}
        >
          <Mention data={people} definition={{ ...person, displayTransform: () => '' }} />
        </MentionsInput>
      )
      const input = select(0, 3)
      expect(input.value).toBe('old')
      const formats = copied('cut', input)
      expect(onMentionsChange.mock.calls).toEqual([['']])
      expect(formats.get('text/plain')).toBe('old')
      expect(formats.get('text/react-mentions')).toBe('@[Hidden](7)old')
    })
  })
})

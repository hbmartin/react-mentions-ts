import { fireEvent, render, screen } from '@testing-library/react'
import type { Mock } from 'vitest'
import { Mention, MentionsInput } from '../src/index'
import type { MentionsInputChangeEvent } from '../src/types'
import { buildMentionsClipboardHtml } from '../src/utils/mentionsClipboard'
import { DEFAULT_MENTION_PROPS } from '../src/MentionDefaultProps'
import createMarkupSerializer from '../src/utils/createMarkupSerializer'

const data = [
  { id: 'first', display: 'First' },
  { id: 'second', display: 'Second' },
  { id: 'third', display: 'Third' },
]

const value = 'Hi @[First](first)!'

const getLastMentionsChange = (mock: Mock): MentionsInputChangeEvent =>
  mock.mock.calls.at(-1)?.[0] as MentionsInputChangeEvent

const renderInput = (onMentionsChange: Mock) => {
  render(
    <MentionsInput value={value} onMentionsChange={onMentionsChange}>
      <Mention trigger="@" data={data} />
    </MentionsInput>
  )
  return screen.getByRole<HTMLTextAreaElement>('combobox')
}

const firePaste = (
  textarea: HTMLTextAreaElement,
  clipboardContent: Record<string, string>
): void => {
  const event = new Event('paste', { bubbles: true }) as Event & {
    clipboardData: { getData: Mock }
  }
  event.clipboardData = {
    getData: vi.fn((type: string) => clipboardContent[type] ?? ''),
  }
  fireEvent(textarea, event)
}

describe('MentionsInput clipboard HTML fidelity', () => {
  it('reconstructs mentions from the HTML payload when the custom clipboard type is stripped', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    const copiedMarkup = 'ping @[Second](second) and @[Third](third)'
    const html = buildMentionsClipboardHtml(copiedMarkup, [
      {
        ...DEFAULT_MENTION_PROPS,
        data: [],
        serializer: createMarkupSerializer('@[__display__](__id__)'),
      },
    ])

    firePaste(textarea, {
      'text/html': html,
      'text/plain': 'ping Second and Third',
    })

    const change = getLastMentionsChange(onMentionsChange)
    expect(change.cause.type).toBe('paste')
    expect(change.value).toBe(`${copiedMarkup}${value}`)
    expect(change.mentions.map((mention) => mention.id)).toEqual(['second', 'third', 'first'])
  })

  it('trusts matching HTML mention markup when clipboard line endings differ', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    const copiedMarkup = 'ping @[Second](second)\nand @[Third](third)'
    const html = buildMentionsClipboardHtml(copiedMarkup, [
      {
        ...DEFAULT_MENTION_PROPS,
        data: [],
        serializer: createMarkupSerializer('@[__display__](__id__)'),
      },
    ])

    firePaste(textarea, {
      'text/html': html,
      'text/plain': 'ping Second\r\nand Third',
    })

    const change = getLastMentionsChange(onMentionsChange)
    expect(change.cause.type).toBe('paste')
    expect(change.value).toBe(`${copiedMarkup}${value}`)
    expect(change.mentions.map((mention) => mention.id)).toEqual(['second', 'third', 'first'])
  })

  it('prefers the custom clipboard type over the HTML payload', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    firePaste(textarea, {
      'text/react-mentions': '@[Second](second) ',
      'text/html': '<span data-react-mentions="@[Third](third) ">Third</span>',
      'text/plain': 'Second ',
    })

    expect(getLastMentionsChange(onMentionsChange).value).toBe(`@[Second](second) ${value}`)
  })

  it('falls back to plain text when HTML mention markup does not match the visible text', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    firePaste(textarea, {
      'text/html': '<span data-react-mentions="@[Third](third)">Second</span>',
      'text/plain': 'Second',
    })

    const change = getLastMentionsChange(onMentionsChange)
    expect(change.value).toBe(`Second${value}`)
    expect(change.mentions.map((mention) => mention.id)).toEqual(['first'])
  })

  it.each([
    ['the first letter', 'S', '', '@[Second](second)'],
    ['a letter inside', 'c', ' data-react-mentions-offset="2"', '@[Second](second)'],
    ['a letter that is elsewhere', 'c', ' data-react-mentions-offset="1"', 'c'],
    ['a letter outside', 'x', ' data-react-mentions-offset="0"', 'x'],
    ['an unreadable offset', 'Second', ' data-react-mentions-offset="x"', 'Second'],
  ])('reads a copied part of a mention: %s', (_, text, offset, pasted) => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    firePaste(textarea, {
      'text/html': `<span data-react-mentions="@[Second](second)"${offset}>Second</span>`,
      'text/plain': text,
    })

    expect(getLastMentionsChange(onMentionsChange).value).toBe(`${pasted}${value}`)
  })

  it('falls back to plain text when the HTML markup shows text beside the copied part', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    firePaste(textarea, {
      'text/html':
        '<span data-react-mentions="ask @[Third](third)" data-react-mentions-offset="4">Third</span>',
      'text/plain': 'Third',
    })

    expect(getLastMentionsChange(onMentionsChange).value).toBe(`Third${value}`)
  })

  // The textarea shows the mention's first line break as part of the CR before it.
  it.each([
    ['after the folded line break', 2, 'a'],
    ['from the folded line break', 1, '\na'],
  ])('restores a mention copied %s from HTML and plain text', (_, start, text) => {
    const onMentionsChange = vi.fn()
    const mention = '@[\n\ra](0)'
    render(
      <MentionsInput value={`\r${mention}`} onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
    const copied = new Map<string, string>()
    textarea.setSelectionRange(start, 3)
    fireEvent.copy(textarea, {
      clipboardData: { setData: (type: string, content: string) => copied.set(type, content) },
    })
    expect(copied.get('text/plain')).toBe(text)

    textarea.setSelectionRange(3, 3)
    firePaste(textarea, { 'text/plain': text, 'text/html': copied.get('text/html') ?? '' })
    expect(getLastMentionsChange(onMentionsChange).value).toBe(`\r${mention}${mention}`)
  })

  const secondHtml = (attributes = '') =>
    `<span data-react-mentions="@[Second](second)"${attributes}>Second</span>`

  it.each<[string, Record<string, string>]>([
    [
      'the HTML of part of a mention',
      { 'text/html': secondHtml(' data-react-mentions-offset="1"') },
    ],
    ['the HTML of a whole mention', { 'text/html': secondHtml() }],
    ['an empty text', { 'text/plain': '' }],
    ['no text at all, as with an image', {}],
  ])('keeps the text and the selection when a paste holds only %s', (_, content) => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    // A caret, a letter of the mention, and text beside it.
    for (const [start, end] of [
      [4, 4],
      [4, 5],
      [0, 2],
    ]) {
      textarea.setSelectionRange(start, end)
      firePaste(textarea, content)

      expect(onMentionsChange).not.toHaveBeenCalled()
      expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([start, end])
    }
  })

  it('ignores paste events without clipboard data', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    const event = new Event('paste', { bubbles: true })

    expect(() => fireEvent(textarea, event)).not.toThrow()
    expect(onMentionsChange).not.toHaveBeenCalled()
  })

  it('falls back to plain text for foreign HTML', () => {
    const onMentionsChange = vi.fn()
    const textarea = renderInput(onMentionsChange)
    textarea.setSelectionRange(0, 0)

    firePaste(textarea, {
      'text/html': '<p>copied from a <b>web page</b></p>',
      'text/plain': 'plain fallback ',
    })

    expect(getLastMentionsChange(onMentionsChange).value).toBe(`plain fallback ${value}`)
  })
})

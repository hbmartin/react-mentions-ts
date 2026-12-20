import { cloneElement, type ReactNode } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  createMarkupSerializer,
  createPlainTextSerializer,
  makeTriggerRegex,
  Mention,
  MentionsInput,
  type MentionDefinition,
  type MentionSerializer,
} from '../src'
import { createMentionQueryConfig } from '../src/utils/readConfigFromChildren'
import { findSubstring } from '../src/utils/getSubstringIndex'
import { getInlineSuggestionRemainder } from '../src/engine/suggestions'

const labels = [{ id: 'alice', display: 'Alice Liddell' }]
const markup = createMarkupSerializer('@[__display__](__id__)')
const plain = createPlainTextSerializer('@')

async function selectEnd() {
  const field = screen.getByRole<HTMLTextAreaElement>('combobox')
  const end = field.value.length
  await act(async () => {
    fireEvent.select(field, { target: { selectionStart: end, selectionEnd: end } })
  })
  return field
}

it.each(['Enter', 'Tab'])(
  'navigates real options with a presentational header and accepts with %s',
  async (key) => {
    render(
      <MentionsInput
        defaultValue="@a"
        customSuggestionsContainer={(list) =>
          cloneElement(
            list,
            {},
            <li role="presentation">People</li>,
            (list.props as { children: ReactNode }).children
          )
        }
      >
        <Mention data={[...labels, { id: 'ada', display: 'Ada' }]} />
      </MentionsInput>
    )
    const input = await selectEnd()
    const [first, second] = screen.getAllByRole('option')
    expect(input).toHaveAttribute('aria-activedescendant', first.id)
    expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(false)
    expect(input).toHaveAttribute('aria-activedescendant', second.id)
    expect(fireEvent.keyDown(input, { key })).toBe(false)
    expect(input).toHaveValue('Ada')
  }
)

it('leaves Enter native for options rendered outside the supplied listbox', async () => {
  render(
    <MentionsInput
      defaultValue="@a"
      customSuggestionsContainer={(list) => (
        <div>{(list.props as { children: ReactNode }).children}</div>
      )}
    >
      <Mention data={labels} />
    </MentionsInput>
  )
  const input = await selectEnd()
  expect(screen.getByRole('option')).toHaveTextContent('Alice')
  expect(input).not.toHaveAttribute('aria-activedescendant')
  expect(input).not.toHaveAttribute('aria-controls')
  expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true)
  expect(input).toHaveValue('@a')
})

async function inline(definition: MentionDefinition, items = labels) {
  render(
    <MentionsInput defaultValue="@ali" suggestionsDisplay="inline">
      <Mention definition={definition} data={items} />
    </MentionsInput>
  )
  return selectEnd()
}

function accept(input: HTMLTextAreaElement, suffix: string, visible: string) {
  expect(document.querySelector('[data-slot=inline-suggestion-suffix]')?.textContent).toBe(suffix)
  expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(false)
  expect(input).toHaveValue(visible)
}

it('invokes preview with its serializer receiver and isolates failures by row', async () => {
  const serializer = {
    ...plain,
    prefix: '@',
    preview({ id }: { id: string | number }) {
      if (id === 'bad') throw new Error('unavailable label')
      return this.prefix + String(id)
    },
  }
  const input = await inline({ kind: 'person', serializer }, [
    { id: 'bad', display: 'Ali' },
    ...labels,
  ])
  expect(screen.queryByText(/Unable to load/)).toBeNull()
  accept(input, 'ce', '@alice')
})

it.each(['transformed', 'custom'])(
  'offers a suffix for a %s triggerless display',
  async (variant) => {
    const definition =
      variant === 'custom'
        ? { kind: 'person', serializer: { ...markup, preview: () => 'Alice Liddell' } }
        : {
            kind: 'person',
            serializer: plain,
            displayTransform: (id: string | number, display?: string | null) =>
              id === 'alice' ? 'Alice Liddell' : String(display),
          }
    accept(await inline(definition), 'ce Liddell', 'Alice Liddell')
  }
)

it('preserves the handle preview when a spread wrapper keeps the writer', async () => {
  const input = await inline({ kind: 'person', serializer: { ...plain } })
  accept(input, 'ce', '@alice')
})

it('drops an inherited handle preview when a wrapper changes the writer', async () => {
  const insert = vi.fn(() => plain.insert({ id: 'alice', display: 'Alice' }))
  const serializer: MentionSerializer = { ...plain, insert }
  const input = await inline({ kind: 'person', serializer }, [{ id: '42', display: 'Alice' }])
  expect(insert).not.toHaveBeenCalled()
  accept(input, 'ce', '@alice')
  expect(insert).toHaveBeenCalledOnce()
})

it('keeps an emoji trigger’s accent policy independent of its Unicode flag', () => {
  for (const ignoreAccents of [false, true]) {
    const helper = makeTriggerRegex('🐀', { ignoreAccents })
    expect(createMentionQueryConfig(helper).ignoreAccents).toBe(ignoreAccents)
    expect(helper.exec('🐀😀')?.[2]).toBe('😀')
  }
  expect(createMentionQueryConfig('🐀').ignoreAccents).toBe(false)
})

it('uses Turkish casing for inline prefixes and maps the result to the original display', () => {
  const lower = String.prototype.toLocaleLowerCase
  const locale = vi.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(function (
    this: string
  ) {
    return lower.call(this, 'tr')
  })
  try {
    const query = { childIndex: 0, query: 'ib', querySequenceStart: 0, querySequenceEnd: 3 }
    expect(getInlineSuggestionRemainder('İbrahim', query)).toBe('rahim')
    expect(findSubstring('İbrahim', 'ib')).toEqual({ start: 0, end: 2 })
    expect(getInlineSuggestionRemainder('I\u0307brahim', query)).toBe('rahim')
    expect(findSubstring('I\u0307brahim', 'ib')).toEqual({ start: 0, end: 3 })
  } finally {
    locale.mockRestore()
  }
})

it('re-evaluates static search when only the helper’s accent policy changes', async () => {
  const people = [{ id: 'jose', display: 'José' }]
  const field = (ignoreAccents: boolean) => (
    <MentionsInput defaultValue="🐀jose">
      <Mention
        trigger={makeTriggerRegex('🐀', { ignoreAccents })}
        definition={{ kind: 'person', serializer: markup }}
        data={people}
      />
    </MentionsInput>
  )
  const { rerender } = render(field(true))
  await selectEnd()
  expect(screen.getByRole('option')).toHaveTextContent('José')
  await act(async () => rerender(field(false)))
  expect(screen.queryByRole('option')).toBeNull()
})

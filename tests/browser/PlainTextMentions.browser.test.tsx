import React, { useState } from 'react'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput, createPlainTextSerializer } from '../../src'
import type { MentionSerializer, MentionsInputChangeEvent } from '../../src'
import { renderBrowser } from './render'

const users = [
  { id: 'alice', display: 'Alice Liddell' },
  { id: 'alan', display: 'Alan Turing' },
]

const usernames = createPlainTextSerializer('@', { idPattern: /[A-Za-z0-9_]{1,25}/ })

const searchUsers = async (query: string) =>
  users.filter(({ id }) => id.startsWith(query.toLowerCase()))

const PlainTextFixture = ({
  initialValue = '',
  serializer = usernames,
  data = searchUsers,
  onMentionsChange,
  suggestionsDisplay,
}: {
  readonly initialValue?: string
  readonly serializer?: MentionSerializer
  readonly data?: (query: string) => Promise<Array<{ id: string; display: string }>>
  readonly onMentionsChange?: (change: MentionsInputChangeEvent) => void
  readonly suggestionsDisplay?: 'inline'
}) => {
  const [value, setValue] = useState(initialValue)

  return (
    <MentionsInput
      value={value}
      onMentionsChange={(change) => {
        onMentionsChange?.(change)
        setValue(change.value)
      }}
      aria-label="Composer"
      suggestionsDisplay={suggestionsDisplay}
    >
      <Mention definition={{ kind: '@', serializer: serializer }} trigger="@" data={data} />
    </MentionsInput>
  )
}

const composer = () => page.getByRole('combobox', { name: 'Composer' })

const getComposerElement = async (): Promise<HTMLTextAreaElement> => {
  const element = await composer().findElement()
  if (!(element instanceof HTMLTextAreaElement)) {
    throw new TypeError('Expected MentionsInput to render a textarea combobox')
  }
  return element
}

// The list must stay closed, not just close eventually: give any late query time to land.
const expectNoSuggestionsToOpen = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(page.getByRole('option').elements()).toHaveLength(0)
}

describe('plain-text mentions in the browser', () => {
  it('suggests while typing a handle and stores exactly what is shown', async () => {
    await renderBrowser(<PlainTextFixture />)

    await userEvent.type(composer(), 'thanks @al')
    await expect.element(page.getByRole('option', { name: 'Alice Liddell' })).toBeVisible()
    await expect.element(page.getByRole('option', { name: 'Alan Turing' })).toBeVisible()

    await userEvent.keyboard('{Enter}')

    await expect.element(composer()).toHaveValue('thanks @alice')
    await expect
      .poll(async () => (await getComposerElement()).selectionStart)
      .toBe('thanks @alice'.length)
    await expectNoSuggestionsToOpen()

    await userEvent.keyboard(' ok')
    await expect.element(composer()).toHaveValue('thanks @alice ok')
  })

  it('suggests again when editing a stored handle', async () => {
    await renderBrowser(<PlainTextFixture initialValue="hi @alice" />)

    await userEvent.click(composer())
    const element = await getComposerElement()
    element.setSelectionRange(element.value.length, element.value.length)
    await userEvent.keyboard('{Backspace}{Backspace}{Backspace}')

    await expect.element(composer()).toHaveValue('hi @al')
    await expect.element(page.getByRole('option', { name: 'Alan Turing' })).toBeVisible()
  })

  it('does not suggest inside an email address', async () => {
    await renderBrowser(<PlainTextFixture />)

    await userEvent.type(composer(), 'mail bob@al')

    await expectNoSuggestionsToOpen()
  })

  it('opens the list at the caret inside a handle', async () => {
    // Narrower than the page, so the list (as wide as the input) has room at the caret.
    await renderBrowser(
      <div style={{ width: 240 }}>
        <PlainTextFixture initialValue="hi @alice" />
      </div>
    )

    await userEvent.click(composer())
    await userEvent.keyboard('{End}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}')
    await expect.poll(async () => (await getComposerElement()).selectionStart).toBe(5)
    await expect.element(page.getByRole('option', { name: 'Alan Turing' })).toBeVisible()

    const input = await getComposerElement()
    const caret = document.querySelector('[data-mentions-caret]')
    const list = document.querySelector('[data-slot="suggestions"]')
    if (!caret || !list) {
      throw new Error('Expected the caret marker and the suggestions list')
    }

    // The handle is drawn as text, so the caret marker sits after `hi @a`, where the
    // textarea's caret is.
    const inputStyle = getComputedStyle(input)
    const context = document.createElement('canvas').getContext('2d')
    if (!context) {
      throw new Error('Canvas 2D context unavailable')
    }
    context.font = `${inputStyle.fontStyle} ${inputStyle.fontWeight} ${inputStyle.fontSize} ${inputStyle.fontFamily}`
    const contentLeft =
      input.getBoundingClientRect().left +
      input.clientLeft +
      Number.parseFloat(inputStyle.paddingLeft)
    const expectedCaretLeft = contentLeft + context.measureText('hi @a').width

    expect(document.querySelector('[data-slot="highlighter"] [data-slot="mention"]')).toBeNull()
    expect(Math.abs(caret.getBoundingClientRect().left - expectedCaretLeft)).toBeLessThanOrEqual(
      1.5
    )
    await expect
      .poll(() => Math.abs(list.getBoundingClientRect().left - caret.getBoundingClientRect().left))
      .toBeLessThanOrEqual(1)

    // Picking replaces the whole handle, not only the part before the caret.
    await userEvent.click(page.getByRole('option', { name: 'Alan Turing' }))
    await expect.element(composer()).toHaveValue('hi @alan')
  })

  it('shows the list for inline suggestions while the caret is inside a handle', async () => {
    await renderBrowser(<PlainTextFixture initialValue="hi @alice" suggestionsDisplay="inline" />)

    await userEvent.click(composer())
    await userEvent.keyboard('{End}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}')
    await expect.poll(async () => (await getComposerElement()).selectionStart).toBe(5)
    await expect.element(page.getByRole('listbox')).toBeVisible()
    expect(document.querySelector('[data-slot="inline-suggestion"]')).toBeNull()

    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect.element(composer()).toHaveValue('hi @alan')
  })

  it('round-trips a handle with a combining mark', async () => {
    const onMentionsChange = vi.fn<(change: MentionsInputChangeEvent) => void>()
    const people = [{ id: 'cafe\u0301', display: 'Café' }]

    await renderBrowser(
      <PlainTextFixture
        serializer={createPlainTextSerializer('@')}
        data={async (query) => people.filter(({ id }) => id.startsWith(query))}
        onMentionsChange={onMentionsChange}
      />
    )

    await userEvent.type(composer(), 'hi @caf')
    await expect.element(page.getByRole('option', { name: 'Café' })).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.element(composer()).toHaveValue('hi @cafe\u0301')
    await expect
      .poll(async () => (await getComposerElement()).selectionStart)
      .toBe('hi @cafe\u0301'.length)
    expect(onMentionsChange.mock.lastCall?.[0].mentions).toEqual([
      expect.objectContaining({ id: 'cafe\u0301', display: '@cafe\u0301' }),
    ])
    await expectNoSuggestionsToOpen()
  })
})

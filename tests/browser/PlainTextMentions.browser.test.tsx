import React, { useState } from 'react'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput, createPlainTextSerializer } from '../../src'
import { renderBrowser } from './render'

const users = [
  { id: 'alice', display: 'Alice Liddell' },
  { id: 'alan', display: 'Alan Turing' },
]

const usernames = createPlainTextSerializer('@', { idPattern: /[A-Za-z0-9_]{1,25}/ })

const searchUsers = async (query: string) =>
  users.filter(({ id }) => id.startsWith(query.toLowerCase()))

const PlainTextFixture = ({ initialValue = '' }: { readonly initialValue?: string }) => {
  const [value, setValue] = useState(initialValue)

  return (
    <MentionsInput
      value={value}
      onMentionsChange={(change) => setValue(change.value)}
      aria-label="Composer"
    >
      <Mention trigger="@" data={searchUsers} markup={usernames} />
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
})

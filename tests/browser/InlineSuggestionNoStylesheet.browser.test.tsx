import React, { useState } from 'react'
import axe from 'axe-core'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput } from '../../src'
import { renderBrowser } from './render'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
]

// No stylesheet is loaded here, so the library's Tailwind classes do nothing: what keeps the
// typed prefix and the live region hidden must be the library's own inline styles.
const InlineFixture = () => {
  const [value, setValue] = useState('')

  return (
    <MentionsInput
      value={value}
      onMentionsChange={(change) => setValue(change.value)}
      aria-label="Composer"
      suggestionsDisplay="inline"
    >
      <Mention trigger="@" data={users} />
    </MentionsInput>
  )
}

const expectVisuallyHidden = (element: Element | null): void => {
  expect(element).not.toBeNull()
  const { width, height } = (element as Element).getBoundingClientRect()
  expect(width).toBeLessThanOrEqual(1)
  expect(height).toBeLessThanOrEqual(1)
}

describe('inline suggestions with no stylesheet', () => {
  it('hides the typed prefix and the live region, and passes axe', async () => {
    const { container } = await renderBrowser(<InlineFixture />)

    await userEvent.type(page.getByRole('combobox', { name: 'Composer' }), '@wal')

    await expect
      .poll(() => container.querySelector('[data-slot="inline-suggestion"]')?.textContent)
      .toContain('ter White')

    const suggestion = container.querySelector('[data-slot="inline-suggestion"]')
    expectVisuallyHidden(suggestion?.querySelector('[aria-hidden="true"]') ?? null)
    expectVisuallyHidden(container.querySelector('[data-slot="inline-suggestion-live-region"]'))

    const results = await axe.run(container, {
      // multiline mode puts role="combobox" on a textarea on purpose; see MentionsInputA11y.spec.
      rules: { 'aria-allowed-role': { enabled: false } },
    })
    expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.length }))).toEqual([])
  })
})

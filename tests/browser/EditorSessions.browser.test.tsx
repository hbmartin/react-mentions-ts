import { useState } from 'react'
import { flushSync } from 'react-dom'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput } from '../../src'
import type { MentionComponentProps } from '../../src'
import { renderBrowser } from './render'

const people = [{ id: 'alice', display: 'Alice' }]
const input = () => page.getByRole('combobox')
const option = () => document.querySelector('[role=option]')?.textContent
const stored = () => document.querySelector('output')?.textContent
const paint = async () => {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
}

function Editor({
  data = people,
  owner,
}: {
  data?: MentionComponentProps['data']
  owner?: { set?: (value: string) => void }
}) {
  const [value, setValue] = useState('')
  if (owner) owner.set = setValue
  return (
    <>
      <MentionsInput value={value} onMentionsChange={(e) => setValue(e.value)}>
        <Mention data={data} />
      </MentionsInput>
      <output>{value}</output>
    </>
  )
}

// Replays of PBT-016, 019 and 022 from #317. Remove fails as each invariant lands.
it.fails('never applies a delivered row to an unrelated controlled value', async () => {
  const owner: { set?: (value: string) => void } = {}
  await renderBrowser(<Editor owner={owner} />)
  await userEvent.type(input(), '@Al')
  await expect.poll(option).toBe('Alice')
  flushSync(() => owner.set?.('xyz'))
  await paint()
  await userEvent.keyboard('{Enter}')
  await paint()
  expect(stored()).toBe('xyz\n')
})

it.fails('refreshes the active query after a multiline paste', async () => {
  await renderBrowser(<Editor />)
  await userEvent.type(input(), '@')
  await expect.poll(option).toBe('Alice')
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', 'c\rd')
  document
    .querySelector('textarea')!
    .dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  await paint()
  await userEvent.keyboard('{Enter}')
  await paint()
  expect(stored()).toBe('@c\nd\n')
})

it.fails('dismisses the first pending page even if the provider ignores abort', async () => {
  let resolve!: (data: typeof people) => void
  const promise = new Promise<typeof people>((done) => {
    resolve = done
  })
  await renderBrowser(<Editor data={() => promise} />)
  await userEvent.type(input(), '@a')
  await paint()
  await userEvent.keyboard('{Escape}')
  resolve(people)
  await paint()
  expect(option()).toBeUndefined()
  expect(document.querySelector('textarea')?.getAttribute('aria-expanded')).toBe('false')
})

it('accepts a retained row at the refreshed range', async () => {
  const data = (query: string) => (query === 'ab' ? new Promise<typeof people>(() => {}) : people)
  await renderBrowser(<Editor data={data} />)
  await userEvent.type(input(), '@a')
  await expect.poll(option).toBe('Alice')
  await userEvent.keyboard('b')
  await paint()
  await userEvent.keyboard('{Enter}')
  await expect.poll(stored).toBe('@[Alice](alice)')
})

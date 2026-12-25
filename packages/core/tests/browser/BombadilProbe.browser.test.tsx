import { userEvent } from 'vitest/browser'
import { recordInputEvents } from '../../../../demo/src/bombadil/StateProbe'
import { Mention, MentionsInput } from '../../src'
import { renderBrowser } from './render'

// bombadil/mentions.spec.ts expects suggestions for a query unless Escape dismissed them, as
// the probe records it. A dismissal that outlives the list's own would hide a missing list.

const dismissedAt = () =>
  document.querySelector<HTMLElement>('[data-probe="events"]')!.dataset.dismissedAt

it('forgets a dismissal once the selection grows, though its start stays', async () => {
  onTestFinished(recordInputEvents(document))
  await renderBrowser(
    <MentionsInput defaultValue="">
      <Mention trigger="@" data={[{ id: 'bob', display: 'Bob' }]} />
    </MentionsInput>
  )
  const option = () => document.querySelector('[role="option"]')
  document.querySelector('textarea')!.focus()
  await userEvent.keyboard('@b {ArrowLeft}')
  await expect.poll(option).not.toBeNull()
  await userEvent.keyboard('{Escape}')
  await expect.poll(option).toBeNull()
  expect(dismissedAt()).toBe('["@b ",2,2]')

  await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}')
  await expect.poll(dismissedAt).toBeUndefined()
  await userEvent.keyboard('{ArrowLeft}')
  await expect.poll(option).not.toBeNull()
  expect(dismissedAt()).toBeUndefined()
})

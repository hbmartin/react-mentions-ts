import { createRef } from 'react'
import { createPortal } from 'react-dom'
import { userEvent } from 'vitest/browser'
import { Mention, MentionsInput, type MentionsInputHandle } from '../../src'
import { renderBrowser } from './render'

// Inside a shadow root, `document` sees the root's host as its active element, and as the
// target of the events that reach it.

async function paint(count = 4) {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame)
}

async function setup(value: string) {
  const host = document.createElement('div')
  document.body.append(host)
  onTestFinished(() => host.remove())
  const root = host.attachShadow({ mode: 'open' })
  const ref = createRef<MentionsInputHandle>()
  const queries: string[] = []
  const edits: string[] = []
  await renderBrowser(
    createPortal(
      <MentionsInput
        ref={ref}
        defaultValue={value}
        onMentionsChange={(change) => edits.push(change.value)}
      >
        <Mention
          trigger="@"
          data={async (query: string) => {
            queries.push(query)
            return [{ id: 7, display: 'Ada' }]
          }}
        />
      </MentionsInput>,
      root
    )
  )
  const input = root.querySelector('textarea')!
  const select = async (start: number, end = start) => {
    input.focus()
    input.setSelectionRange(start, end)
    await paint()
  }
  // Real clipboard events are composed: they leave the shadow root.
  const clipboard = async (type: 'copy' | 'cut' | 'paste', clipboardData: DataTransfer) => {
    const event = new ClipboardEvent(type, {
      clipboardData,
      bubbles: true,
      cancelable: true,
      composed: true,
    })
    input.dispatchEvent(event)
    await paint()
    return event.defaultPrevented
  }
  return { root, ref, input, queries, edits, select, clipboard }
}

describe('MentionsInput in a shadow root', () => {
  it('reads the query again after insertText of the selected text', async () => {
    const { root, ref, input, queries, select } = await setup('@ab')
    await select(1, 3)
    queries.length = 0
    ref.current?.insertText('ab')
    await paint()
    expect([root.activeElement, input.selectionStart]).toEqual([input, 3])
    expect(queries).toEqual(['ab'])
  })

  it('leaves the caret after a mention picked before other text', async () => {
    const { input, edits, select } = await setup(' tail')
    await select(0)
    await userEvent.keyboard('@a')
    await expect.poll(() => document.querySelector('[role="option"]')).not.toBeNull()
    await userEvent.keyboard('{Enter}')
    await paint()
    expect(edits.at(-1)).toBe('@[Ada](7) tail')
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['Ada tail', 3, 3])
  })

  it('copies, cuts and pastes mentions', async () => {
    const { input, edits, select, clipboard } = await setup('@[Ada](7)!')
    const copied = new DataTransfer()
    await select(0, 3)
    expect(await clipboard('copy', copied)).toBe(true)
    expect(copied.getData('text/react-mentions')).toBe('@[Ada](7)')

    await select(4)
    expect(await clipboard('paste', copied)).toBe(true)
    expect([input.value, input.selectionStart]).toEqual(['Ada!Ada', 7])

    const cut = new DataTransfer()
    await select(0, 3)
    expect(await clipboard('cut', cut)).toBe(true)
    expect(cut.getData('text/react-mentions')).toBe('@[Ada](7)')
    expect(edits).toEqual(['@[Ada](7)!@[Ada](7)', '!@[Ada](7)'])
  })
})

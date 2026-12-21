import { createRef } from 'react'
import { createPortal } from 'react-dom'
import { userEvent } from 'vitest/browser'
import { Mention, MentionsInput, type MentionsInputHandle } from '../../src'
import { renderBrowser } from './render'

// Inside a shadow root, `document` sees the root's host as its active element, and as the
// target of the events that reach it.
type Mode = ShadowRootMode | 'none'

async function paint(count = 4) {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame)
}

async function setup(value: string, mode: Mode = 'open') {
  const host = document.createElement('div')
  document.body.append(host)
  onTestFinished(() => host.remove())
  const root = mode === 'none' ? host : host.attachShadow({ mode })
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
  const clipboard = async (
    type: 'copy' | 'cut' | 'paste',
    content: Record<string, string> = {}
  ) => {
    const event = new ClipboardEvent(type, {
      clipboardData: new DataTransfer(),
      bubbles: true,
      cancelable: true,
      composed: true,
    })
    // Firefox gives the event a data transfer of its own, so fill and read that one.
    const data = event.clipboardData!
    for (const [type, value] of Object.entries(content)) data.setData(type, value)
    input.dispatchEvent(event)
    const markup = data.getData('text/react-mentions')
    const text = data.getData('text/plain')
    await paint()
    return { handled: event.defaultPrevented, markup, text }
  }
  return { ref, input, queries, edits, select, clipboard }
}

describe('MentionsInput in a shadow root', () => {
  it('reads the query again after insertText of the selected text', async () => {
    const { ref, input, queries, select } = await setup('@ab')
    await select(1, 3)
    queries.length = 0
    ref.current?.insertText('ab')
    await paint()
    expect([input.matches(':focus'), input.selectionStart]).toEqual([true, 3])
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

  it.each(['open', 'closed'] as const)('copies, cuts and pastes mentions (%s)', async (mode) => {
    const { input, edits, select, clipboard } = await setup('@[Ada](7)!', mode)
    const ada = { handled: true, markup: '@[Ada](7)', text: 'Ada' }
    await select(0, 3)
    expect(await clipboard('copy')).toEqual(ada)

    await select(4)
    await clipboard('paste', { 'text/react-mentions': ada.markup, 'text/plain': ada.text })
    expect([input.value, input.selectionStart]).toEqual(['Ada!Ada', 7])

    await select(0, 3)
    expect(await clipboard('cut')).toEqual(ada)
    expect(edits).toEqual(['@[Ada](7)!@[Ada](7)', '!@[Ada](7)'])
  })

  it.each(['open', 'closed'] as const)(
    'reads the query at a moved caret when only the root hears of it (%s)',
    async (mode) => {
      // Firefox and WebKit send the event to the input, and it does not leave the root. Chromium
      // sends it to the document: keep it from there.
      const stop = (event: Event) => event.stopImmediatePropagation()
      document.addEventListener('selectionchange', stop, true)
      onTestFinished(() => document.removeEventListener('selectionchange', stop, true))
      const { input, queries } = await setup('@ab tail', mode)
      input.focus()
      input.setSelectionRange(3, 3)
      input.dispatchEvent(new Event('selectionchange', { bubbles: true }))
      await expect.poll(() => queries).toEqual(['ab'])
    }
  )
})

// The text alone cannot tell which part a replacement replaced: `Adatail` to `Axatail` also
// reads as `x` over `d`. Only the selection at `beforeinput` says that `Ax` replaced `Ad`.
it.each(['none', 'open', 'closed'] as const)(
  'stores all of a replacement that says nothing of its text (shadow root: %s)',
  async (mode) => {
    const { input, edits, select } = await setup('@[Ada](7)tail', mode)
    await select(7)
    input.setSelectionRange(0, 2)
    const replacement = { inputType: 'insertReplacementText', bubbles: true, composed: true }
    input.dispatchEvent(new InputEvent('beforeinput', { ...replacement, cancelable: true }))
    input.setRangeText('Ax', 0, 2, 'end')
    input.dispatchEvent(new InputEvent('input', replacement))
    await paint()
    expect(edits).toEqual(['Axtail'])
  }
)

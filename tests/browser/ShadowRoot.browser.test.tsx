import { Activity, createRef, useImperativeHandle, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { userEvent } from 'vitest/browser'
import { Mention, MentionsInput, type MentionsInputHandle } from '../../src'
import type { InputComponentProps } from '../../src/types'
import { renderBrowser } from './render'

// Inside a shadow root, `document` sees the root's host as its active element, and as the
// target of the events that reach it.
type Mode = ShadowRootMode | 'none'
type ParametersAfterFirst<T> = T extends (first: never, ...rest: infer Rest) => unknown
  ? Rest
  : never

async function paint(count = 4) {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame)
}

// Real clipboard events are composed: they leave the shadow root. A synthetic one need not.
function createClipboard(
  input: HTMLTextAreaElement,
  type: 'copy' | 'cut' | 'paste',
  content: Record<string, string> = {},
  composed = true
) {
  // The input can be in another window.
  const view = input.ownerDocument.defaultView as typeof globalThis & Window
  const event = new view.ClipboardEvent(type, {
    clipboardData: new view.DataTransfer(),
    bubbles: true,
    cancelable: true,
    composed,
  })
  // Firefox gives the event a data transfer of its own, so fill and read that one.
  const data = event.clipboardData!
  for (const [flavor, value] of Object.entries(content)) data.setData(flavor, value)
  return { event, data }
}

function sendClipboard(...args: Parameters<typeof createClipboard>) {
  const { event, data } = createClipboard(...args)
  args[0].dispatchEvent(event)
  const markup = data.getData('text/react-mentions')
  return { handled: event.defaultPrevented, markup, text: data.getData('text/plain') }
}

async function setup(value: string, mode: Mode = 'open', wrap = (editor: ReactNode) => editor) {
  const host = document.createElement('div')
  document.body.append(host)
  onTestFinished(() => host.remove())
  const root = mode === 'none' ? host : host.attachShadow({ mode })
  const ref = createRef<MentionsInputHandle>()
  const queries: string[] = []
  const edits: string[] = []
  const targets: Array<EventTarget | null> = []
  await renderBrowser(
    wrap(
      createPortal(
        <MentionsInput
          ref={ref}
          defaultValue={value}
          onMentionsChange={(change) => {
            edits.push(change.value)
            targets.push(change.nativeEvent?.target ?? null)
          }}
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
  )
  const input = root.querySelector('textarea')!
  const select = async (start: number, end = start) => {
    input.focus()
    input.setSelectionRange(start, end)
    await paint()
  }
  const clipboard = async (...args: ParametersAfterFirst<typeof sendClipboard>) => {
    const result = sendClipboard(input, ...args)
    await paint()
    return result
  }
  return { host, ref, input, queries, edits, targets, select, clipboard }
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

  describe.each(['open', 'closed'] as const)('(%s)', (mode) => {
    it.each([true, false])(
      'edits on a cut and a paste, which name the input as their target (composed: %s)',
      async (composed) => {
        const { input, edits, targets, select, clipboard } = await setup('abc', mode)
        await select(0, 1)
        await clipboard('cut', {}, composed)
        await select(2)
        await clipboard('paste', { 'text/plain': 'x' }, composed)
        expect([edits, targets]).toEqual([
          ['bc', 'bcx'],
          [input, input],
        ])
      }
    )

    it.each(['a native listener', "another React root's handler"] as const)(
      'runs %s outside the root that the paste bubbles to afterwards, which can only stop it going further',
      async (handler) => {
        const { host, input, edits, select, clipboard } = await setup('abc', mode)
        const seen: boolean[] = []
        const stop = (event: Event | React.SyntheticEvent) => {
          seen.push(event.defaultPrevented)
          event.stopPropagation()
        }
        if (handler === 'a native listener') {
          host.addEventListener('paste', stop)
        } else {
          // That root renders an ancestor of the host, and listens on its own container.
          const outer = document.createElement('div')
          document.body.append(outer)
          onTestFinished(() => outer.remove())
          renderOn(outer, <div onPaste={stop} />)
          outer.firstElementChild!.append(host)
        }
        const further = vi.fn()
        document.addEventListener('paste', further)
        onTestFinished(() => document.removeEventListener('paste', further))
        await select(3)
        await clipboard('paste', { 'text/plain': 'x' })
        expect([edits, seen, input.value]).toEqual([['abcx'], [true], 'abcx'])
        expect(further).not.toHaveBeenCalled()
      }
    )

    it.each(['a React handler on an ancestor', 'a capture listener'] as const)(
      'runs %s outside the root first, which can stop the paste',
      async (handler) => {
        const seen: boolean[] = []
        const intercept = (event: Event | React.SyntheticEvent) => {
          seen.push(event.defaultPrevented)
          event.preventDefault()
          event.stopPropagation()
        }
        // `setup` portals the editor into the root, so React listens inside it.
        const { host, input, edits, select, clipboard } = await setup('abc', mode, (editor) =>
          handler === 'a capture listener' ? editor : <div onPaste={intercept}>{editor}</div>
        )
        if (handler === 'a capture listener') {
          host.addEventListener('paste', intercept, true)
        }
        await select(3)
        expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
        expect([edits, seen, input.value]).toEqual([[], [false], 'abc'])
      }
    )

    it('handles each dispatch of an event on its own', async () => {
      const first = await setup('a', mode)
      const second = await setup('b', mode)
      const { event: paste } = createClipboard(first.input, 'paste', { 'text/plain': 'x' })
      await first.select(1)
      // The app stops the first dispatch.
      first.input.addEventListener('paste', (event) => event.stopPropagation(), { once: true })
      first.input.dispatchEvent(paste)
      await second.select(1)
      second.input.dispatchEvent(paste)
      await paint()
      expect([first.edits, second.edits]).toEqual([[], ['bx']])
    })

    it('cuts once while an ancestor moves the editor into the root, and once afterwards', async () => {
      const { host, edits, select, clipboard } = await setup('@[Ada](7)!', 'none')
      const target = document.createElement('div')
      document.body.append(target)
      onTestFinished(() => target.remove())
      const root = target.attachShadow({ mode })
      // The event goes on along the way it started on.
      document.body.addEventListener('cut', () => root.append(host), { capture: true, once: true })

      await select(0, 3)
      expect(await clipboard('cut')).toEqual({ handled: true, markup: '@[Ada](7)', text: 'Ada' })
      await select(0, 1)
      expect((await clipboard('cut')).text).toBe('!')
      expect(edits).toEqual(['!', ''])
    })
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
const replacement = { inputType: 'insertReplacementText', bubbles: true, composed: true }
async function replaceAd(input: HTMLTextAreaElement, between = () => {}) {
  input.setSelectionRange(0, 2)
  input.dispatchEvent(new InputEvent('beforeinput', { ...replacement, cancelable: true }))
  between()
  input.setRangeText('Ax', 0, 2, 'end')
  input.dispatchEvent(new InputEvent('input', replacement))
  await paint()
}

// An ancestor can stop beforeinput and still let the browser edit.
describe.each(['none', 'inside the root', 'outside the root'] as const)('stopped %s', (stop) => {
  it.each(['none', 'open', 'closed'] as const)(
    'stores all of a replacement that says nothing of its text (shadow root: %s)',
    async (mode) => {
      const { host, input, edits, select } = await setup('@[Ada](7)tail', mode)
      const ancestor = stop === 'inside the root' ? input.parentNode : stop === 'none' ? null : host
      ancestor?.addEventListener('beforeinput', (event) => event.stopPropagation(), true)
      await select(7)
      await replaceAd(input)
      expect(edits).toEqual(['Axtail'])
    }
  )
})

// The browser sends `beforeinput` only to the focused field, but an app can send one to another.
// A closed root hides which of its fields that was, so it is not tried.
it.each([
  ['none', 'next to it'],
  ['open', 'in its root'],
  ['open', 'outside its root'],
  ['closed', 'outside its root'],
] as const)(
  'stores all of a replacement while another field gets a beforeinput (shadow root: %s, field %s)',
  async (mode, where) => {
    const { host, input, edits, select } = await setup('@[Ada](7)tail', mode)
    const other = document.createElement('textarea')
    ;(where === 'outside its root' ? document.body : (host.shadowRoot ?? host)).append(other)
    onTestFinished(() => other.remove())
    // Canceled, it would keep the editor from trusting its own.
    other.addEventListener('beforeinput', (event) => event.preventDefault())
    await select(7)
    await replaceAd(input, () =>
      other.dispatchEvent(new InputEvent('beforeinput', { ...replacement, cancelable: true }))
    )
    expect(edits).toEqual(['Axtail'])
  }
)

// A form's field named `toString` stands in for the form's own method of that name.
it.each(['light DOM', 'a shadow root that it just moved into'] as const)(
  'pastes in a form that has a field named toString, in %s',
  async (where) => {
    const form = document.createElement('form')
    const field = document.createElement('input')
    field.name = 'toString'
    const container = document.createElement('div')
    form.append(field, container)
    document.body.append(form)
    onTestFinished(() => form.remove())
    const { input, edits, select, clipboard } = renderEditor(container, { value: '@[Ada](7)!' })
    if (where !== 'light DOM') {
      const host = document.createElement('div')
      document.body.append(host)
      onTestFinished(() => host.remove())
      host.attachShadow({ mode: 'open' }).append(form)
    }

    await select(0, 3)
    expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
    expect([edits, input.value]).toEqual([['x!'], 'x!'])
  }
)

// A capture listener can move the editor before the event gets to it, while an ancestor on the
// way the event started on stops it there.
it.each(['light DOM', 'an open shadow root'] as const)(
  'stores all of a replacement that a capture listener moves from %s into a closed root on its way',
  async (from) => {
    const host = document.createElement('div')
    const target = document.createElement('div')
    document.body.append(host, target)
    onTestFinished(() => {
      host.remove()
      target.remove()
    })
    const container = document.createElement('div')
    ;(from === 'light DOM' ? host : host.attachShadow({ mode: 'open' })).append(container)
    const closed = target.attachShadow({ mode: 'closed' })
    const { input, edits, select } = renderEditor(container, { value: '@[Ada](7)tail' })
    await select(7)
    window.addEventListener('beforeinput', () => closed.append(container), {
      capture: true,
      once: true,
    })
    host.addEventListener('beforeinput', (event) => event.stopPropagation(), {
      capture: true,
      once: true,
    })
    await replaceAd(input)
    expect(edits).toEqual(['Axtail'])
  }
)

// An open root shows where an event started, so one sent to its host is not the input's.
it('stores all of a replacement while its open host gets a beforeinput', async () => {
  const { host, input, edits, select } = await setup('@[Ada](7)tail', 'open')
  await select(7)
  await replaceAd(input, () => {
    host.addEventListener('beforeinput', (event) => event.preventDefault(), { once: true })
    host.dispatchEvent(new InputEvent('beforeinput', { ...replacement, cancelable: true }))
  })
  expect(edits).toEqual(['Axtail'])
})

/** Renders with a React root on the given node, which is where React then listens. */
function renderOn(container: Element | Document | DocumentFragment, ui: ReactNode) {
  const root = createRoot(container)
  const render = (next: ReactNode) => flushSync(() => root.render(next))
  render(ui)
  onTestFinished(() => flushSync(() => root.unmount()))
  return render
}

const PLACES = {
  'a light container': (host, editor) => {
    renderOn(host, editor)
    return host
  },
  'an open shadow root': (host, editor) => {
    const root = host.attachShadow({ mode: 'open' })
    renderOn(root, editor)
    return root
  },
  'a closed shadow root': (host, editor) => {
    const root = host.attachShadow({ mode: 'closed' })
    renderOn(root, editor)
    return root
  },
  'a portal into a shadow root': (host, editor) => {
    const root = host.attachShadow({ mode: 'open' })
    renderOn(document.createElement('div'), createPortal(editor, root))
    return root
  },
  'a whole document': async (host, editor) => {
    const frame = document.createElement('iframe')
    host.append(frame)
    // Firefox replaces the first document of a frame.
    await paint()
    const root = frame.contentDocument!
    renderOn(
      root,
      <html lang="en">
        <head />
        <body>{editor}</body>
      </html>
    )
    return root
  },
} satisfies Record<string, (host: Element, editor: ReactNode) => ParentNode | Promise<ParentNode>>

describe('the app handles the clipboard itself', () => {
  it.each(Object.keys(PLACES) as Array<keyof typeof PLACES>)('in %s', async (place) => {
    const host = document.createElement('div')
    document.body.append(host)
    onTestFinished(() => host.remove())
    const handled: string[] = []
    const edits: string[] = []
    let intercept = true
    const handle = (event: React.ClipboardEvent) => {
      handled.push(event.type)
      if (intercept) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const scope = await PLACES[place](
      host,
      <MentionsInput
        defaultValue="abc"
        onMentionsChange={(change) => edits.push(change.value)}
        onCopy={handle}
        onCut={handle}
        onPaste={handle}
      >
        <Mention trigger="@" data={[]} />
      </MentionsInput>
    )
    await paint()
    const input = scope.querySelector('textarea')!
    input.focus()
    input.setSelectionRange(0, 3)
    await paint()

    expect(sendClipboard(input, 'copy').markup).toBe('')
    expect(sendClipboard(input, 'cut').markup).toBe('')
    sendClipboard(input, 'paste', { 'text/plain': 'x' })
    await paint()
    expect([handled, input.value, edits]).toEqual([['copy', 'cut', 'paste'], 'abc', []])

    // A handler that only looks on leaves the event to MentionsInput.
    intercept = false
    sendClipboard(input, 'paste', { 'text/plain': 'x' })
    await paint()
    expect([input.value, edits]).toEqual(['x', ['x']])
  })
})

it.each(['open', 'closed'] as const)(
  'handles a paste right after its container moved into a shadow root (%s)',
  async (mode) => {
    const host = document.createElement('div')
    const container = document.createElement('div')
    document.body.append(host, container)
    onTestFinished(() => host.remove())
    const edits: string[] = []
    renderOn(
      container,
      <MentionsInput defaultValue="abc" onMentionsChange={(change) => edits.push(change.value)}>
        <Mention trigger="@" data={[]} />
      </MentionsInput>
    )
    const input = container.querySelector('textarea')!
    input.focus()
    input.setSelectionRange(3, 3)
    await paint()

    // Nothing may render in between: that would bring listeners on the old root up to date.
    host.attachShadow({ mode }).append(container)
    input.focus()
    input.setSelectionRange(3, 3)
    expect(sendClipboard(input, 'paste', { 'text/plain': 'x' }).handled).toBe(true)
    await paint()
    expect(edits).toEqual(['abcx'])
  }
)

/** Renders an editor in a container of its own, which is where React listens. */
function renderEditor(
  container: Element | ShadowRoot,
  {
    value = 'abc',
    wrap = (editor: ReactNode) => editor,
    inputRef,
  }: {
    value?: string
    wrap?: (editor: ReactNode) => ReactNode
    inputRef?: (input: HTMLInputElement | HTMLTextAreaElement | null) => void
  } = {}
) {
  const edits: string[] = []
  const ui = () =>
    wrap(
      <MentionsInput
        defaultValue={value}
        inputRef={inputRef}
        onMentionsChange={(change) => edits.push(change.value)}
      >
        <Mention trigger="@" data={[]} />
      </MentionsInput>
    )
  const render = renderOn(container, ui())
  const input = container.querySelector('textarea')!
  const select = async (start: number, end = start) => {
    input.focus()
    input.setSelectionRange(start, end)
    await paint()
  }
  const clipboard = async (...args: ParametersAfterFirst<typeof sendClipboard>) => {
    const result = sendClipboard(input, ...args)
    await paint()
    return result
  }
  return { input, edits, select, clipboard, rerender: () => render(ui()) }
}

// A root that the editor was in can stay on the way of its events, and see the input as their
// target. Only the root it was in when the event started handles it.
describe('handles each clipboard event once', () => {
  it.each(['open', 'closed'] as const)(
    'of a cut that an ancestor moves it into a shadow root on, after it left that root (%s)',
    async (mode) => {
      const host = document.createElement('div')
      const container = document.createElement('div')
      document.body.append(host, container)
      onTestFinished(() => {
        host.remove()
        container.remove()
      })
      const root = host.attachShadow({ mode })
      const { edits, select, clipboard } = renderEditor(container, { value: '@[Ada](7)!' })
      root.append(container)
      await select(0, 3)
      await clipboard('copy')

      document.body.append(container)
      // The event goes on along the way it started on, to the document.
      document.body.addEventListener('cut', () => root.append(container), {
        capture: true,
        once: true,
      })
      await select(0, 3)
      expect(await clipboard('cut')).toEqual({ handled: true, markup: '@[Ada](7)', text: 'Ada' })
      expect(edits).toEqual(['!'])
    }
  )

  it.each(['open', 'closed'] as const)(
    'of a paste whose React handler moves it into a shadow root and copies (%s)',
    async (mode) => {
      const host = document.createElement('div')
      const container = document.createElement('div')
      document.body.append(host, container)
      onTestFinished(() => {
        host.remove()
        container.remove()
      })
      const root = host.attachShadow({ mode })
      const copies: Array<ReturnType<typeof sendClipboard>> = []
      const { input, edits, select, clipboard } = renderEditor(container, {
        wrap: (editor) => (
          <div
            onPaste={() => {
              root.append(container)
              copies.push(sendClipboard(input, 'copy'))
            }}
          >
            {editor}
          </div>
        ),
      })
      await select(0, 1)
      expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
      expect([copies, edits]).toEqual([[{ handled: true, markup: 'a', text: 'a' }], ['xbc']])
    }
  )

  it.each([
    ['out of', 'open'],
    ['out of', 'closed'],
    ['into', 'open'],
    ['into', 'closed'],
  ] as const)('of a cut whose handler moves it %s fallback content (%s)', async (way, mode) => {
    // A listener between the host and the document.
    const outer = document.createElement('div')
    document.body.append(outer)
    onTestFinished(() => outer.remove())
    const seen: boolean[] = []
    outer.addEventListener('cut', (event) => seen.push(event.defaultPrevented))
    const host = document.createElement('div')
    outer.append(host)
    const slot = document.createElement('slot')
    host.attachShadow({ mode }).append(slot)
    const container = document.createElement('div')
    slot.append(container)
    onTestFinished(() => container.remove())
    // Out of the slot's fallback content into the body, or out of the host's slot into it.
    const move = () => (way === 'out of' ? document.body : slot).append(container)
    const { edits, select, clipboard } = renderEditor(container, {
      wrap: (editor) => <div onCut={move}>{editor}</div>,
    })
    if (way === 'into') {
      // The root listens after a copy there. Then the host's slot takes the editor.
      await select(0, 1)
      await clipboard('copy')
      host.append(container)
    }
    await select(0, 1)
    expect((await clipboard('cut')).handled).toBe(true)
    // In fallback content, the editor's root is the shadow root, which comes before that
    // listener. In the host's slot, it is the document, which comes after.
    expect([edits, seen]).toEqual([['bc'], [way === 'out of']])
  })

  it.each([
    ['open', 'its host'],
    ['closed', 'its host'],
    ['open', 'the body'],
    ['closed', 'the body'],
  ] as const)(
    'of a cut that an ancestor moves it out of a shadow root (%s) into %s on, and of the next',
    async (mode, into) => {
      const host = document.createElement('div')
      document.body.append(host)
      onTestFinished(() => host.remove())
      const root = host.attachShadow({ mode })
      const container = document.createElement('div')
      root.append(document.createElement('slot'), container)
      onTestFinished(() => container.remove())
      const { edits, select, clipboard } = renderEditor(container)
      // The event goes on to the root it started in, where the input is still its target.
      const next = into === 'its host' ? host : document.body
      document.body.addEventListener('cut', () => next.append(container), {
        capture: true,
        once: true,
      })

      await select(0, 1)
      expect((await clipboard('cut')).handled).toBe(true)
      await select(0, 1)
      await clipboard('cut')
      expect(edits).toEqual(['bc', 'c'])
    }
  )

  it('after the container it was rendered in while detached is appended', async () => {
    const container = document.createElement('div')
    const { edits, select, clipboard } = renderEditor(container)
    document.body.append(container)
    onTestFinished(() => container.remove())

    await select(2, 3)
    await clipboard('cut')
    await select(2)
    await clipboard('paste', { 'text/plain': 'x' })
    expect(edits).toEqual(['ab', 'abx'])
  })

  it.each(['open', 'closed'] as const)(
    'after it moves out of a shadow root into its host, which slots it (%s)',
    async (mode) => {
      const host = document.createElement('div')
      document.body.append(host)
      onTestFinished(() => host.remove())
      const root = host.attachShadow({ mode })
      const container = document.createElement('div')
      root.append(document.createElement('slot'), container)
      const { edits, select, clipboard } = renderEditor(container)
      await select(2, 3)
      await clipboard('copy')

      host.append(container)
      await select(2, 3)
      await clipboard('cut')
      expect(edits).toEqual(['ab'])
    }
  )

  it("after it was detached and appended again, leaving the cut to the app's handler", async () => {
    const mount = document.createElement('div')
    document.body.append(mount)
    onTestFinished(() => mount.remove())
    const seen: boolean[] = []
    const intercept = (event: React.ClipboardEvent) => {
      seen.push(event.defaultPrevented)
      event.preventDefault()
      event.stopPropagation()
    }
    const { input, edits, select, clipboard } = renderEditor(mount, {
      wrap: (editor) => <div onCut={intercept}>{editor}</div>,
    })
    const wrapper = mount.firstElementChild!
    wrapper.remove()
    // Detached, the input has no focus, but it has a selection.
    input.setSelectionRange(0, 2)
    expect(sendClipboard(input, 'copy').text).toBe('ab')

    mount.append(wrapper)
    await select(0, 2)
    expect(await clipboard('cut')).toEqual({ handled: true, markup: '', text: '' })
    expect([seen, edits, input.value]).toEqual([[false], [], 'abc'])
  })
})

const append = (parent: ParentNode, tag = 'div') => {
  const element = document.createElement(tag)
  parent.append(element)
  onTestFinished(() => element.remove())
  return element
}

const veto = (event: Event) => {
  event.preventDefault()
  event.stopPropagation()
}

describe.each(['open', 'closed'] as const)('the root that an event started in (%s)', (mode) => {
  it('leaves a cut to a listener below it, also past a nested root that the editor was in', async () => {
    const wrapper = append(append(document.body).attachShadow({ mode }))
    const host = append(wrapper)
    const container = append(append(host.attachShadow({ mode }), 'slot'))
    const { input, edits, select, clipboard } = renderEditor(container)
    // From the slot's fallback content into the slot. The outer root has not listened yet, and
    // the nested one has.
    host.append(container)
    wrapper.addEventListener('cut', veto)

    await select(0, 1)
    expect(await clipboard('cut')).toEqual({ handled: true, markup: '', text: '' })
    expect([edits, input.value]).toEqual([[], 'abc'])
  })

  it('leaves a cut to a listener below it, after a capture listener detaches the container', async () => {
    // The container was the top of a detached tree, and is that again once it is removed.
    const container = document.createElement('div')
    const { input, edits, select, clipboard } = renderEditor(container)
    const root = append(document.body).attachShadow({ mode })
    const wrapper = append(root)
    wrapper.append(container)
    root.addEventListener('cut', () => container.remove(), { capture: true, once: true })
    wrapper.addEventListener('cut', veto)

    await select(0, 1)
    expect(await clipboard('cut')).toEqual({ handled: true, markup: '', text: '' })
    expect([edits, input.value]).toEqual([[], 'abc'])
  })

  it.each([true, false])(
    'is read again when a paste that an ancestor stopped is sent again after a move (composed: %s)',
    async (composed) => {
      const container = append(append(document.body).attachShadow({ mode }))
      const { input, edits, select } = renderEditor(container)
      container.addEventListener('paste', (event) => event.stopPropagation(), {
        capture: true,
        once: true,
      })
      await select(0, 1)
      const { event } = createClipboard(input, 'paste', { 'text/plain': 'x' }, composed)
      input.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)

      append(document.body).attachShadow({ mode }).append(container)
      input.setSelectionRange(0, 1)
      input.dispatchEvent(event)
      await paint()
      expect([event.defaultPrevented, edits]).toEqual([true, ['xbc']])
    }
  )

  // A form's field with the name of one of the form's properties stands in for that property.
  it('leaves a cut to a listener below it, past a form that has a field named nodeType', async () => {
    const form = document.createElement('form')
    const field = append(form, 'input') as HTMLInputElement
    field.name = 'nodeType'
    // The form is the top of a detached tree at first.
    const { input, edits, select, clipboard } = renderEditor(append(form))
    const wrapper = append(append(document.body).attachShadow({ mode }))
    wrapper.append(form)
    wrapper.addEventListener('cut', veto)

    await select(0, 1)
    expect(await clipboard('cut')).toEqual({ handled: true, markup: '', text: '' })
    expect([edits, input.value]).toEqual([[], 'abc'])
  })

  it('handles a cut in a form that has a field named parentNode, as fallback content', async () => {
    const form = append(document.body, 'form')
    const field = append(form, 'input') as HTMLInputElement
    field.name = 'parentNode'
    const { edits, select, clipboard } = renderEditor(append(form))
    append(append(document.body).attachShadow({ mode }), 'slot').append(form)

    await select(0, 1)
    expect((await clipboard('cut')).handled).toBe(true)
    expect(edits).toEqual(['bc'])
  })

  const appendFrame = async () => {
    const frame = append(document.body, 'iframe') as HTMLIFrameElement
    // Firefox replaces the first document of a frame.
    await paint()
    return frame
  }

  it.each([true, false])(
    'handles a paste after its React handler, though the input moves it into an iframe (stopped: %s)',
    async (stopped) => {
      const frame = await appendFrame()
      const container = append(document.body)
      const seen: boolean[] = []
      const editor = renderEditor(container, {
        // There before the listeners of the editor, which then renders for the new document.
        inputRef: (input) =>
          input?.addEventListener(
            'paste',
            () => {
              frame.contentDocument!.body.append(container)
              editor.rerender()
            },
            { capture: true, once: true }
          ),
        wrap: (ui) => (
          <div
            onPaste={(event) => {
              seen.push(event.defaultPrevented)
              if (stopped) {
                event.preventDefault()
                event.stopPropagation()
              }
            }}
          >
            {ui}
          </div>
        ),
      })
      // The root has not listened yet.
      append(document.body).attachShadow({ mode }).append(container)

      await editor.select(0, 1)
      expect((await editor.clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
      expect(editor.input.ownerDocument).toBe(frame.contentDocument)
      expect([seen, editor.edits]).toEqual([[false], stopped ? [] : ['xbc']])
    }
  )

  it.each(['host', 'container', 'host, with React on the root itself,'] as const)(
    'handles a paste whose React handler moves the %s into an iframe and renders',
    async (moved) => {
      const frame = await appendFrame()
      const host = append(document.body)
      const root = host.attachShadow({ mode })
      const container = moved.endsWith('itself,') ? root : append(root)
      const move = () => {
        frame.contentDocument!.body.append(moved === 'container' ? container : host)
        editor.rerender()
      }
      const editor = renderEditor(container, { wrap: (ui) => <div onPaste={move}>{ui}</div> })

      await editor.select(0, 1)
      expect((await editor.clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
      expect(editor.input.ownerDocument).toBe(frame.contentDocument)
      expect(editor.edits).toEqual(['xbc'])
    }
  )
})

// The window shows an element's id, or a form's name, as a property of its own.
it.each([
  ['a div with the id', 'div', 'id'],
  ['a form with the id', 'form', 'id'],
  ['a form with the name', 'form', 'name'],
] as const)(
  'handles a paste at the document, before the window, next to %s nodeType',
  async (_, tag, attribute) => {
    append(document.body, tag).setAttribute(attribute, 'nodeType')
    const seen: boolean[] = []
    const stop = (event: Event) => {
      seen.push(event.defaultPrevented)
      event.stopPropagation()
    }
    window.addEventListener('paste', stop)
    onTestFinished(() => window.removeEventListener('paste', stop))
    const { edits, select, clipboard } = renderEditor(append(document.body))

    await select(0, 1)
    expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
    expect([seen, edits]).toEqual([[true], ['xbc']])
  }
)

it("handles a paste in a page whose script has a global named localName that says 'slot'", async () => {
  Object.assign(window, { localName: 'slot' })
  onTestFinished(() => {
    Reflect.deleteProperty(window, 'localName')
  })
  const { edits, select, clipboard } = renderEditor(append(document.body))

  await select(0, 1)
  expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
  expect(edits).toEqual(['xbc'])
})

it('leaves a paste to an element that has a property named window, which is the element', async () => {
  const element = append(document.body)
  Object.assign(element, { window: element })
  element.addEventListener('paste', veto)
  const { input, edits, select, clipboard } = renderEditor(append(element))

  await select(0, 1)
  await clipboard('paste', { 'text/plain': 'x' })
  expect([edits, input.value]).toEqual([[], 'abc'])
})

// The form then stands in for the document's own method.
it('handles pastes in a root it moves to after the page gets a form named addEventListener', async () => {
  const container = append(document.body)
  const { edits, select, clipboard } = renderEditor(container)
  append(document.body, 'form').setAttribute('name', 'addEventListener')
  append(document.body).attachShadow({ mode: 'open' }).append(container)

  for (const text of ['x', 'y']) {
    await select(0, 1)
    expect((await clipboard('paste', { 'text/plain': text })).handled).toBe(true)
  }
  expect(edits).toEqual(['xbc', 'ybc'])
})

// The browser does not ask an app's class what its elements are.
it.each(['Window', 'ShadowRoot', 'HTMLDocument'])(
  'leaves a paste to an ancestor of a custom element that is tagged %s',
  async (tag) => {
    const name = `x-tagged-${tag.toLowerCase()}`
    if (!customElements.get(name)) {
      customElements.define(
        name,
        class extends HTMLElement {
          readonly [Symbol.toStringTag] = tag
        }
      )
    }
    const outer = append(document.body)
    outer.addEventListener('paste', veto)
    const { input, edits, select, clipboard } = renderEditor(append(append(outer, name)))

    await select(0, 1)
    await clipboard('paste', { 'text/plain': 'x' })
    expect([edits, input.value]).toEqual([[], 'abc'])
  }
)

it('handles a paste inside an outer shadow root when a slotted custom host defines localName as slot', async () => {
  const name = 'x-fake-slot-host'
  if (!customElements.get(name)) {
    customElements.define(
      name,
      class extends HTMLElement {
        get localName() {
          return 'slot'
        }
      }
    )
  }
  const outer = append(document.body).attachShadow({ mode: 'open' })
  const innerHost = append(outer, name)
  innerHost.attachShadow({ mode: 'open' }).append(document.createElement('slot'))
  const { edits, select, clipboard } = renderEditor(append(innerHost))

  await select(0, 1)
  expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
  expect(edits).toEqual(['xbc'])
})

describe('next to a form that stands in for a method of the document', () => {
  const nameForm = (page: Document, name: string) => {
    const form = append(page.body, 'form')
    form.setAttribute('name', name)
    expect(Reflect.get(page, name)).toBe(form)
  }

  it('handles pastes after the editor moves into the page with the form', async () => {
    const frame = append(document.body, 'iframe') as HTMLIFrameElement
    // Firefox replaces the first document of a frame.
    await paint()
    const page = frame.contentDocument!
    // React then has its own listeners on the page, which it needs for the list of suggestions.
    renderOn(append(page.body), null)
    const container = append(document.body)
    const { input, edits, select, clipboard } = renderEditor(container)
    nameForm(page, 'addEventListener')
    page.body.append(container)

    for (const text of ['x', 'y']) {
      await select(0, 1)
      expect((await clipboard('paste', { 'text/plain': text })).handled).toBe(true)
    }
    expect([input.isConnected, edits]).toEqual([true, ['xbc', 'ybc']])
  })

  it.each(['addEventListener', 'removeEventListener'])(
    'hides, shows and unmounts the editor (%s)',
    async (name) => {
      const container = append(document.body)
      const ui = (visible: boolean) => (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <MentionsInput defaultValue="abc">
            <Mention trigger="@" data={[]} />
          </MentionsInput>
        </Activity>
      )
      const render = renderOn(container, ui(true))
      await paint()
      nameForm(document, name)

      render(ui(false))
      render(ui(true))
      const input = container.querySelector('textarea')!
      input.focus()
      input.setSelectionRange(0, 1)
      await paint()
      expect(sendClipboard(input, 'paste', { 'text/plain': 'x' }).handled).toBe(true)
      await paint()
      expect(input.value).toBe('xbc')

      render(null)
      await paint()
      expect(container.childNodes).toHaveLength(0)
    }
  )

  it('picks a suggestion with the mouse', async () => {
    const { input, edits } = await setup('', 'none')
    input.focus()
    await userEvent.keyboard('@a')
    await expect.poll(() => document.querySelector('[role="option"]')).not.toBeNull()
    nameForm(document, 'addEventListener')
    const errors: unknown[] = []
    const onError = (event: ErrorEvent) => {
      errors.push(event.error)
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('error', onError, true)
    onTestFinished(() => window.removeEventListener('error', onError, true))

    await userEvent.click(document.querySelector('[role="option"]')!)
    await paint()
    expect([edits.at(-1), errors]).toEqual(['@[Ada](7)', []])
  })

  it.each(['addEventListener', 'removeEventListener'])(
    'resets and unmounts with a form whose own field is named %s',
    async (name) => {
      const form = append(document.body, 'form') as HTMLFormElement
      const field = append(form, 'input')
      field.setAttribute('name', name)
      expect(Reflect.get(form, name)).toBe(field)
      const container = append(form)
      const render = renderOn(
        container,
        <MentionsInput defaultValue="abc">
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )
      await paint()
      const input = container.querySelector('textarea')!
      input.focus()
      input.setSelectionRange(0, 1)
      await paint()

      expect(sendClipboard(input, 'paste', { 'text/plain': 'x' }).handled).toBe(true)
      await paint()
      expect(input.value).toBe('xbc')
      form.reset()
      await paint()
      expect(input.value).toBe('abc')

      render(null)
      await paint()
      expect(container.childNodes).toHaveLength(0)
    }
  )
})

// The editor learns of its input, and starts to listen, only once it is shown.
describe('a paste that a handler first shows the editor on', () => {
  const setupHidden = async (mode: Mode) => {
    const host = append(document.body)
    const container = append(mode === 'none' ? host : host.attachShadow({ mode }))
    const edits: string[] = []
    const ui = (visible: boolean) => (
      <Activity mode={visible ? 'visible' : 'hidden'}>
        <MentionsInput defaultValue="abc" onMentionsChange={(change) => edits.push(change.value)}>
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      </Activity>
    )
    const render = renderOn(container, ui(false))
    // React renders what is hidden later.
    await expect.poll(() => container.querySelector('textarea')).not.toBeNull()
    const input = container.querySelector('textarea')!
    const show = () => {
      render(ui(true))
      input.focus()
      input.setSelectionRange(0, 1)
    }
    return { container, edits, input, show }
  }

  describe.each(['none', 'open', 'closed'] as const)('root: %s', (mode) => {
    it.each([
      ['the input', 'in capture'],
      ['the input', 'in bubble'],
      ['an ancestor', 'in capture'],
      ['an ancestor', 'in bubble'],
    ] as const)('is handled when that is %s, %s', async (at, phase) => {
      const { container, edits, input, show } = await setupHidden(mode)
      const target = at === 'the input' ? input : container
      target.addEventListener('paste', show, { capture: phase === 'in capture', once: true })

      for (const text of ['x', 'y']) {
        expect(sendClipboard(input, 'paste', { 'text/plain': text }).handled).toBe(true)
        await paint()
        input.setSelectionRange(0, 1)
      }
      expect(edits).toEqual(['xbc', 'ybc'])
    })

    it.each(['before', 'after', 'from its next listener'] as const)(
      'is handled where it started when the input also moves (%s)',
      async (order) => {
        const { container, edits, input, show } = await setupHidden(mode)
        const next = append(document.body).attachShadow({ mode: 'closed' })
        const move = () => next.append(container)
        const listeners = {
          before: [move, show],
          after: [show, move],
          'from its next listener': [show],
        }[order]
        for (const listener of listeners) {
          input.addEventListener('paste', listener, { capture: true, once: true })
        }
        if (order === 'from its next listener') {
          input.addEventListener('paste', move, { once: true })
        }

        expect(sendClipboard(input, 'paste', { 'text/plain': 'x' }).handled).toBe(true)
        await paint()
        expect([edits, container.parentNode]).toEqual([['xbc'], next])
      }
    )
  })

  it.each(['the input', 'an ancestor'] as const)(
    'is handled by the editor that %s puts on the same textarea',
    async (at) => {
      const textarea = document.createElement('textarea')
      const Textarea = ({ ref }: InputComponentProps & { ref?: Ref<HTMLTextAreaElement> }) => {
        useImperativeHandle(ref, () => textarea)
        return <span ref={(span) => span?.append(textarea)} />
      }
      const container = append(document.body)
      const edits: string[] = []
      const ui = (key: string) => (
        <MentionsInput
          key={key}
          defaultValue="abc"
          inputComponent={Textarea}
          onMentionsChange={(change) => edits.push(`${key}: ${change.value}`)}
        >
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )
      textarea.value = 'abc'
      const render = renderOn(container, ui('first'))
      await paint()
      const replace = () => {
        render(ui('second'))
        textarea.focus()
        textarea.setSelectionRange(0, 1)
      }
      const target = at === 'the input' ? textarea : container
      target.addEventListener('paste', replace, { capture: at === 'the input', once: true })

      expect(sendClipboard(textarea, 'paste', { 'text/plain': 'x' }).handled).toBe(true)
      await paint()
      expect(edits).toEqual(['second: xbc'])
    }
  )
})

// React takes the editor's effects down as it hides the editor, and runs them again as it shows it.
describe('a paste that a handler hides and shows the editor on', () => {
  const setupActivity = () => {
    let setVisible: (visible: boolean) => void
    const Panel = ({ children }: { children: ReactNode }) => {
      const [visible, set] = useState(true)
      setVisible = set
      return <Activity mode={visible ? 'visible' : 'hidden'}>{children}</Activity>
    }
    const toggle = () => {
      flushSync(() => setVisible(false))
      flushSync(() => setVisible(true))
    }
    return { Panel, toggle }
  }

  it.each(Object.keys(PLACES) as Array<keyof typeof PLACES>)(
    'is handled after a React handler, in %s',
    async (place) => {
      const { Panel, toggle } = setupActivity()
      const edits: string[] = []
      const scope = await PLACES[place](
        append(document.body),
        <div onPaste={toggle}>
          <Panel>
            <MentionsInput
              defaultValue="abc"
              onMentionsChange={(change) => edits.push(change.value)}
            >
              <Mention trigger="@" data={[]} />
            </MentionsInput>
          </Panel>
        </div>
      )
      await paint()
      const input = scope.querySelector('textarea')!
      input.focus()
      input.setSelectionRange(0, 1)
      await paint()

      expect(sendClipboard(input, 'paste', { 'text/plain': 'x' }).handled).toBe(true)
      await paint()
      expect([edits, input.value]).toEqual([['xbc'], 'xbc'])
    }
  )

  it.each([
    ['none', true],
    ['none', false],
    ['open', true],
    ['open', false],
    ['closed', true],
    ['closed', false],
  ] as const)(
    'is handled after a listener on the input that also moves it (root: %s, capture: %s)',
    async (mode, capture) => {
      const { Panel, toggle } = setupActivity()
      const host = append(document.body)
      const container = append(mode === 'none' ? host : host.attachShadow({ mode }))
      const next = append(document.body).attachShadow({ mode: 'closed' })
      const listener = () => {
        next.append(container)
        toggle()
      }
      const { edits, select, clipboard } = renderEditor(container, {
        // There before the listeners of the editor, and once, though the ref is set again.
        inputRef: (input) => {
          if (input && container.parentNode !== next) {
            input.addEventListener('paste', listener, { capture, once: true })
          }
        },
        wrap: (ui) => <Panel>{ui}</Panel>,
      })

      await select(0, 1)
      expect((await clipboard('paste', { 'text/plain': 'x' })).handled).toBe(true)
      expect([edits, container.parentNode]).toEqual([['xbc'], next])
    }
  )

  /** Renders the editor with a listener on its input that runs before the editor's own. */
  const renderWithListener = (container: Element, listener: () => void) => {
    const { Panel, toggle } = setupActivity()
    let input: Element | null = null
    const editor = renderEditor(container, {
      inputRef: (element) => {
        if (element && !input) {
          input = element
          element.addEventListener('paste', listener, true)
        }
      },
      wrap: (ui) => <Panel>{ui}</Panel>,
    })
    return { ...editor, toggle }
  }

  it('is left to the app when the input then moves from the light DOM into the slot', async () => {
    const host = append(document.body)
    const slot = append(host.attachShadow({ mode: 'open' }), 'slot')
    const container = append(host)
    const { input, edits, toggle, select, clipboard } = renderWithListener(container, () =>
      toggle()
    )
    // From the light DOM into the slot's fallback content, past which the paste does not go.
    input.addEventListener('paste', () => slot.append(container))
    host.addEventListener('paste', veto)

    await select(0, 1)
    await clipboard('paste', { 'text/plain': 'x' })
    expect([container.parentNode, edits, input.value]).toEqual([slot, [], 'abc'])
  })

  it('is left to the app when the app sends it again after a move out of a slot', async () => {
    const host = append(document.body)
    const slot = append(host.attachShadow({ mode: 'open' }), 'slot')
    const container = append(slot)
    let again = false
    const { input, edits, toggle, select } = renderWithListener(container, () => {
      if (again) {
        toggle()
      }
    })
    slot.addEventListener('paste', (event) => event.stopPropagation(), { once: true })
    host.addEventListener('paste', veto)

    await select(0, 1)
    const { event } = createClipboard(input, 'paste', { 'text/plain': 'x' })
    input.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)

    // Before the task after the first time.
    host.append(container)
    input.setSelectionRange(0, 1)
    again = true
    input.dispatchEvent(event)
    await paint()
    expect([event.defaultPrevented, edits, input.value]).toEqual([true, [], 'abc'])
  })
})

import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { act, render } from '@testing-library/react'
import React, { Activity, useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'

const CLIPBOARD = ['copy', 'cut', 'paste']

const heard: string[] = []
const hear = (event: Event) => {
  heard.push(event.type)
}
const hearSelection = () => {
  heard.push('selectionchange')
}

const Harness = ({
  input,
  inputRef,
  onRetain,
}: {
  input: HTMLElement | null
  inputRef?: RefObject<HTMLElement | null>
  onRetain?: (retain: (element: HTMLElement | null) => void) => void
}) => {
  const retain = useMentionsDocumentEvents({
    input,
    inputRef,
    onBeforeInput: hear,
    onClipboard: hear,
    onSelectionChange: hearSelection,
  })
  useLayoutEffect(() => {
    onRetain?.(retain)
  }, [onRetain, retain])
  return null
}

/** Sends the events to the target, and says which of them the hook heard, and how often. */
const fire = (target: EventTarget, events: Event[]): string[] => {
  heard.length = 0
  act(() => {
    for (const event of events) {
      target.dispatchEvent(event)
    }
  })
  return [...heard]
}
const clipboard = (composed = true) =>
  CLIPBOARD.map((type) => new Event(type, { bubbles: true, cancelable: true, composed }))

/** Lets the task after an event run, which drops the listeners that only the event needed. */
const nextTask = () =>
  new Promise((resolve) => {
    setTimeout(resolve)
  })

/** Watches the clipboard listeners that any node gets or loses from now on. */
const watchListeners = () => {
  const live = new Map<EventTarget, Set<string>>()
  const added: EventTarget[] = []
  const ids = new Map<unknown, number>()
  for (const method of ['addEventListener', 'removeEventListener'] as const) {
    const original = EventTarget.prototype[method]
    const spy = vi.spyOn(EventTarget.prototype, method).mockImplementation(function (
      this: EventTarget,
      ...[type, listener, options]: Parameters<EventTarget['addEventListener']>
    ) {
      if (CLIPBOARD.includes(type)) {
        ids.set(listener, ids.get(listener) ?? ids.size)
        const capture = Boolean(typeof options === 'boolean' ? options : options?.capture)
        const key = `${type} ${ids.get(listener)} ${capture}`
        const keys = live.get(this) ?? new Set()
        live.set(this, keys)
        if (method === 'addEventListener') {
          added.push(this)
          keys.add(key)
        } else {
          keys.delete(key)
        }
      }
      original.call(this, type, listener, options)
    })
    onTestFinished(() => spy.mockRestore())
  }
  return {
    /** Each call that adds one, by its target. */
    added,
    /** How many of them each target has. */
    count: (...targets: EventTarget[]) => targets.map((target) => live.get(target)?.size ?? 0),
  }
}

const setup = (mode: ShadowRootMode | 'none' = 'none') => {
  const host = document.createElement('div')
  document.body.append(host)
  onTestFinished(() => host.remove())
  const input = document.createElement('textarea')
  const root = mode === 'none' ? host : host.attachShadow({ mode })
  root.append(input)
  return { host, input, root }
}

// Before the editor unmounts, which leaves an event's listeners to that task.
afterEach(nextTask)

describe('useMentionsDocumentEvents', () => {
  describe.each(['none', 'open', 'closed'] as const)('with shadow root: %s', (mode) => {
    it('hears once of each clipboard event that starts in the input, and of no other', () => {
      const { input, root } = setup(mode)
      const other = document.createElement('textarea')
      root.append(other)
      const { unmount } = render(<Harness input={input} />)

      expect(fire(input, clipboard())).toEqual(CLIPBOARD)
      // A synthetic event need not leave a shadow root.
      expect(fire(input, clipboard(false))).toEqual(CLIPBOARD)
      expect(fire(other, clipboard())).toEqual([])

      unmount()
      expect(fire(input, clipboard())).toEqual([])
    })

    it('hears of each dispatch on its own, also of an event sent again to another input', () => {
      const { input, root } = setup(mode)
      const other = document.createElement('textarea')
      root.append(other)
      render(<Harness input={input} />)
      const stop = (event: Event) => event.stopPropagation()
      const event = new Event('paste', { bubbles: true, composed: true })

      input.addEventListener('paste', stop, { once: true })
      expect(fire(input, [event, event])).toEqual(['paste'])
      expect(fire(other, [event])).toEqual([])
    })

    it.each([true, false])(
      'hears of an event that an ancestor stopped, sent again from another root (composed: %s)',
      (composed) => {
        const { input, root } = setup(mode)
        const { root: next } = setup('closed')
        render(<Harness input={input} />)
        root.addEventListener('paste', (event) => event.stopPropagation(), {
          capture: true,
          once: true,
        })
        const event = new Event('paste', { bubbles: true, composed })

        expect(fire(input, [event])).toEqual([])
        next.append(input)
        expect(fire(input, [event])).toEqual(['paste'])
      }
    )

    it('hears of a clipboard event that an ancestor moves the input on, and of the next', () => {
      const { host, input } = setup(mode)
      const { root: next } = setup('closed')
      render(<Harness input={input} />)
      // The event goes on along the way it started on.
      host.addEventListener('copy', () => next.append(input), { capture: true, once: true })

      expect(fire(input, clipboard())).toEqual(CLIPBOARD)
      expect(fire(input, clipboard())).toEqual(CLIPBOARD)
      expect(fire(input, clipboard(false))).toEqual(CLIPBOARD)
    })

    it('hears of a clipboard event that a handler moves the input on before it sends another', () => {
      const { input } = setup(mode)
      const { root: next } = setup('closed')
      render(<Harness input={input} />)
      // As a React handler does, before the paste gets to any root.
      input.addEventListener(
        'paste',
        () => {
          next.append(input)
          input.dispatchEvent(new Event('copy', { bubbles: true, composed: true }))
        },
        { once: true }
      )

      // The paste goes on to the root the input was in when it started.
      expect(fire(input, [new Event('paste', { bubbles: true, composed: true })])).toEqual([
        'copy',
        'paste',
      ])
    })

    // As when a handler hides and shows the editor, which React does by its effects.
    it.each([
      ['the input', 'in capture'],
      ['the input', 'in bubble'],
      ['the root', 'in capture'],
      ['the root', 'in bubble'],
    ] as const)(
      'hears once of a paste when a listener on %s, %s, hides and shows the editor',
      async (at, phase) => {
        const { input, root } = setup(mode)
        const editor = (visible: boolean) => (
          <Activity mode={visible ? 'visible' : 'hidden'}>
            <Harness input={input} />
          </Activity>
        )
        let shown = [false, true]
        // There before the listeners of the editor.
        ;(at === 'the input' ? input : root).addEventListener(
          'paste',
          () => {
            for (const visible of shown) {
              flushSync(() => rerender(editor(visible)))
            }
          },
          phase === 'in capture'
        )
        const listeners = watchListeners()
        const { rerender } = render(editor(true))
        const paste = () => {
          heard.length = 0
          input.dispatchEvent(new Event('paste', { bubbles: true, composed: true }))
          return [...heard]
        }

        expect(paste()).toEqual(['paste'])
        expect(paste()).toEqual(['paste'])
        // A hidden editor hears nothing, and listens on nothing once the paste is over.
        shown = [false]
        expect(paste()).toEqual([])
        await nextTask()
        expect(listeners.count(document)).toEqual([0])
      }
    )

    it('hears once of a selection change that a capture listener moves the input on', () => {
      const { input } = setup(mode)
      const { root: closed } = setup('closed')
      render(<Harness input={input} />)
      globalThis.addEventListener('selectionchange', () => closed.append(input), {
        capture: true,
        once: true,
      })

      const event = new Event('selectionchange', { bubbles: true, composed: true })
      expect(fire(input, [event])).toEqual(['selectionchange'])
    })

    it('hears of beforeinput that a capture listener moves the input into a closed root on', () => {
      const { host, input } = setup(mode)
      const { root: closed } = setup('closed')
      render(<Harness input={input} />)
      input.focus()
      // An ancestor on the way the event started on stops it before it gets to the input.
      host.addEventListener('beforeinput', (event) => event.stopPropagation(), true)
      globalThis.addEventListener('beforeinput', () => closed.append(input), {
        capture: true,
        once: true,
      })

      const event = new Event('beforeinput', { bubbles: true, cancelable: true, composed: true })
      // Where the input was is not kept, so one that leaves a closed root is not heard.
      expect(fire(input, [event])).toEqual(mode === 'closed' ? [] : ['beforeinput'])
    })

    it('hears once of each selection change, wherever the browser sends it', () => {
      const { input } = setup(mode)
      render(<Harness input={input} />)
      const selectionChange = () => new Event('selectionchange', { bubbles: true })

      expect(fire(input, [selectionChange()])).toEqual(['selectionchange'])
      expect(fire(document, [selectionChange()])).toEqual(['selectionchange'])
      // Another field's says nothing of the input's selection.
      const { input: outside } = setup()
      expect(fire(outside, [selectionChange()])).toEqual([])
      // A synthetic one can also leave a shadow root, and be sent again.
      const composed = new Event('selectionchange', { bubbles: true, composed: true })
      expect(fire(input, [composed, composed])).toEqual(['selectionchange', 'selectionchange'])
    })

    it('hears of beforeinput that an ancestor stops on its way to the focused input', () => {
      const { host, input } = setup(mode)
      render(<Harness input={input} />)
      host.addEventListener('beforeinput', (event) => event.stopPropagation(), true)
      input.focus()

      const event = new Event('beforeinput', { bubbles: true, cancelable: true, composed: true })
      expect(fire(input, [event])).toEqual(['beforeinput'])
    })

    it('hears of no beforeinput that another field or the host gets while the input has focus', () => {
      const { host, input, root } = setup(mode)
      const beside = document.createElement('textarea')
      root.append(beside)
      const { input: outside } = setup()
      render(<Harness input={input} />)
      input.focus()
      const beforeInput = () =>
        new Event('beforeinput', { bubbles: true, cancelable: true, composed: true })

      expect(fire(outside, [beforeInput()])).toEqual([])
      // A closed root hides whether an event came from one of its fields, or from its host.
      const hidden = mode === 'closed' ? ['beforeinput'] : []
      expect(fire(beside, [beforeInput()])).toEqual(hidden)
      expect(fire(host, [beforeInput()])).toEqual(hidden)
    })
  })

  it('hears of a clipboard event that its own listener moves it out of a slot on', () => {
    const { input, root } = setup('open')
    const slot = document.createElement('slot')
    root.append(slot)
    // Fallback content: the event does not enter this root through the slot.
    slot.append(input)
    input.addEventListener('paste', () => document.body.append(input), { once: true })
    onTestFinished(() => input.remove())
    render(<Harness input={input} />)

    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
  })

  it.each(['open', 'closed'] as const)('follows an input into another root (%s)', (mode) => {
    const { input } = setup()
    const { root } = setup(mode)
    render(<Harness input={input} />)
    root.append(input)

    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    expect(fire(input, clipboard(false))).toEqual(CLIPBOARD)
  })

  it('follows an input into another document at the next render', async () => {
    const { input } = setup()
    const listeners = watchListeners()
    const { rerender } = render(<Harness input={input} />)
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    await nextTask()
    // Appending to another document adopts the same element.
    document.implementation.createHTMLDocument().body.append(input)
    rerender(<Harness input={input} />)
    // None of them is left on the old document.
    expect(listeners.count(document)).toEqual([0])

    const selectionChange = new Event('selectionchange')
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    expect(fire(input.ownerDocument, [selectionChange])).toEqual(['selectionchange'])
  })

  it.each([false, true])(
    'keeps a paste that moves the input to another document, and drops the old one after it (stopped: %s)',
    async (stopped) => {
      const { host, input } = setup()
      const listeners = watchListeners()
      const { rerender, unmount } = render(<Harness input={input} />)
      host.addEventListener('paste', (event) => {
        document.implementation.createHTMLDocument().body.append(input)
        flushSync(() => rerender(<Harness input={input} />))
        if (stopped) {
          event.stopPropagation()
        }
      })
      // Outside of `act`, which would put off the render until the event is over.
      heard.length = 0
      input.dispatchEvent(new Event('paste', { bubbles: true, composed: true }))

      expect(heard).toEqual(stopped ? [] : ['paste'])
      // One for each of the clipboard events.
      expect(listeners.count(document)).toEqual([3])
      await nextTask()
      expect(listeners.count(document)).toEqual([0])
      unmount()
      expect(listeners.count(document)).toEqual([0])
    }
  )

  it.each([false, true])(
    'hears past the slot of a paste that a later handler first shows the editor on (stopped: %s)',
    (stopped) => {
      const { host, input } = setup()
      const wrapper = document.createElement('div')
      host.append(wrapper)
      // Before there is a slot: jsdom would keep the input's own when it moves into the wrapper.
      wrapper.append(input)
      const slot = document.createElement('slot')
      const fallback = document.createElement('div')
      slot.append(fallback)
      host.attachShadow({ mode: 'open' }).append(slot)
      const editor = (visible: boolean) => (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <Harness input={input} />
        </Activity>
      )
      const { rerender } = render(editor(false))
      // The editor is then in the shadow root, which the paste passes on its way to the document.
      input.addEventListener('paste', () => fallback.append(input))
      wrapper.addEventListener('paste', () => flushSync(() => rerender(editor(true))))
      host.addEventListener('paste', (event) => {
        if (stopped) {
          event.stopPropagation()
        }
      })

      heard.length = 0
      input.dispatchEvent(new Event('paste', { bubbles: true, composed: true }))
      expect(heard).toEqual(stopped ? [] : ['paste'])
    }
  )

  it('listens on nothing again when it unmounts right after an event', async () => {
    const { input } = setup()
    const listeners = watchListeners()
    const { unmount } = render(<Harness input={input} />)
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    unmount()
    expect(listeners.count(document, input)).toEqual([0, 0])
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 0])
  })

  it('leaves no listeners behind when it unmounts while a form is named removeEventListener', () => {
    const { input } = setup()
    const listeners = watchListeners()
    const { unmount } = render(<Harness input={input} />)
    expect(listeners.count(document)).toEqual([3])
    // jsdom does not show the form as a property of the document, as browsers do.
    for (const method of ['addEventListener', 'removeEventListener']) {
      Object.defineProperty(document, method, {
        value: document.createElement('form'),
        configurable: true,
      })
      onTestFinished(() => {
        Reflect.deleteProperty(document, method)
      })
    }

    unmount()
    expect(listeners.count(document, input)).toEqual([0, 0])
  })

  it.each([
    'gets another input',
    'clears its input',
    'unmounts',
    'is hidden and then unmounts',
  ] as const)(
    'does nothing about the clipboard events of an input after the editor %s',
    async (left) => {
      const { input } = setup()
      const { input: other } = setup()
      const editor = (element: HTMLElement | null, visible = true) => (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <Harness input={element} />
        </Activity>
      )
      const listeners = watchListeners()
      const { rerender, unmount } = render(editor(input))
      if (left === 'gets another input') {
        rerender(editor(other))
      } else if (left === 'clears its input') {
        rerender(editor(null))
        await nextTask()
      } else {
        if (left === 'is hidden and then unmounts') {
          rerender(editor(input, false))
        }
        unmount()
      }
      expect(listeners.count(input)).toEqual([0])

      const { root } = setup('open')
      root.append(input)
      const timers = vi.spyOn(globalThis, 'setTimeout')
      onTestFinished(() => timers.mockRestore())
      listeners.added.length = 0
      expect(fire(input, clipboard())).toEqual([])
      expect([listeners.added.length, timers.mock.calls.length]).toEqual([0, 0])
    }
  )

  it.each(['while hidden', 'when hidden during the event'] as const)(
    'drops root listeners and cancels its cleanup timer when a hidden editor unmounts right after an event (%s)',
    async (when) => {
      const { input, root } = setup('closed')
      const editor = (visible: boolean) => (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <Harness input={input} />
        </Activity>
      )
      let hide = () => {}
      if (when === 'when hidden during the event') {
        input.addEventListener('paste', () => hide(), { once: true })
      }
      const listeners = watchListeners()
      const clears = vi.spyOn(globalThis, 'clearTimeout')
      onTestFinished(() => clears.mockRestore())
      const { rerender, unmount } = render(editor(true))
      hide = () => flushSync(() => rerender(editor(false)))
      let delivered: string[]
      if (when === 'while hidden') {
        rerender(editor(false))
        delivered = fire(input, clipboard())
      } else {
        heard.length = 0
        input.dispatchEvent(new Event('paste', { bubbles: true, composed: true }))
        delivered = [...heard]
      }
      expect([delivered, listeners.count(document, root, input)]).toEqual([[], [0, 3, 6]])

      unmount()
      expect(listeners.count(document, root, input)).toEqual([0, 0, 0])
      expect(clears).toHaveBeenCalledTimes(1)
      await nextTask()
      expect(listeners.count(document, root, input)).toEqual([0, 0, 0])
    }
  )

  it('leaves an input that it loses at the next task, unless it gets it back before', async () => {
    const { input } = setup()
    const listeners = watchListeners()
    const clears = vi.spyOn(globalThis, 'clearTimeout')
    onTestFinished(() => clears.mockRestore())
    const { rerender } = render(<Harness input={input} />)
    rerender(<Harness input={null} />)
    rerender(<Harness input={input} />)
    expect(clears).toHaveBeenCalledTimes(1)
    await nextTask()
    expect(listeners.count(document, input)).toEqual([3, 6])

    rerender(<Harness input={null} />)
    expect(listeners.count(document, input)).toEqual([0, 6])
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 0])
  })

  it.each(['unmount', 'replacement'] as const)(
    'cancels a pending retirement timer and drops the input immediately on %s',
    async (action) => {
      const { input } = setup()
      const { input: other } = setup()
      const listeners = watchListeners()
      const clears = vi.spyOn(globalThis, 'clearTimeout')
      onTestFinished(() => clears.mockRestore())
      const { rerender, unmount } = render(<Harness input={input} />)
      rerender(<Harness input={null} />)
      expect(listeners.count(document, input)).toEqual([0, 6])

      if (action === 'unmount') {
        unmount()
      } else {
        rerender(<Harness input={other} />)
      }
      const expected = action === 'unmount' ? [0, 0, 0] : [3, 0, 6]
      expect(listeners.count(document, input, other)).toEqual(expected)
      expect(clears).toHaveBeenCalledTimes(1)
      await nextTask()
      expect(listeners.count(document, input, other)).toEqual(expected)
    }
  )

  it('cancels idle retirement when Activity reveals with a recovered stable inputRef', async () => {
    const { input } = setup()
    const inputRef: RefObject<HTMLElement | null> = { current: input }
    const editor = (element: HTMLElement | null, visible = true) => (
      <Activity mode={visible ? 'visible' : 'hidden'}>
        <Harness input={element} inputRef={inputRef} />
      </Activity>
    )
    const listeners = watchListeners()
    const { rerender } = render(editor(input))
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const clears = vi.spyOn(globalThis, 'clearTimeout')
    onTestFinished(() => {
      timers.mockRestore()
      clears.mockRestore()
    })

    inputRef.current = null
    rerender(editor(null))
    expect(timers).toHaveBeenCalledOnce()
    const retirement = timers.mock.results[0].value

    rerender(editor(null, false))
    inputRef.current = input
    rerender(editor(null, true))
    expect(clears).toHaveBeenCalledWith(retirement)
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 6])
    // Handler stays dormant until mounted state catches up, even while route() listens on document.
    expect(fire(input, clipboard())).toEqual([])
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 6])
  })

  it('cancels idle retirement via the retain callback without rerendering, ignoring other nodes', async () => {
    const { input } = setup()
    const { input: other } = setup()
    let retain: (element: HTMLElement | null) => void = () => {}
    const listeners = watchListeners()
    const { rerender } = render(
      <Harness
        input={input}
        onRetain={(fn) => {
          retain = fn
        }}
      />
    )
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const clears = vi.spyOn(globalThis, 'clearTimeout')
    onTestFinished(() => {
      timers.mockRestore()
      clears.mockRestore()
    })

    rerender(
      <Harness
        input={null}
        onRetain={(fn) => {
          retain = fn
        }}
      />
    )
    expect(timers).toHaveBeenCalledOnce()
    const retirement = timers.mock.results[0].value

    retain(null)
    retain(other)
    expect(clears).not.toHaveBeenCalled()

    retain(input)
    expect(clears).toHaveBeenCalledWith(retirement)
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 6])
    expect(fire(input, clipboard())).toEqual([])
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 6])
  })

  it.each(['mounted', 'activity ref', 'retain callback'] as const)(
    'preserves an in-flight route cleanup timer when retirement is cancelled (%s)',
    async (recovery) => {
      const { input, root } = setup('closed')
      const { root: next } = setup('closed')
      const inputRef: RefObject<HTMLElement | null> = { current: input }
      let retain: (element: HTMLElement | null) => void = () => {}
      const editor = (element: HTMLElement | null, visible = true) => (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <Harness
            input={element}
            inputRef={inputRef}
            onRetain={(fn) => {
              retain = fn
            }}
          />
        </Activity>
      )
      const listeners = watchListeners()
      const clears = vi.spyOn(globalThis, 'clearTimeout')
      onTestFinished(() => clears.mockRestore())
      const { rerender } = render(editor(input))

      expect(fire(input, [new Event('paste', { bubbles: true, composed: true })])).toEqual([
        'paste',
      ])
      next.append(input)
      expect(listeners.count(root, input)).toEqual([3, 6])

      inputRef.current = null
      rerender(editor(null))

      inputRef.current = input
      if (recovery === 'mounted') {
        rerender(editor(input))
      } else if (recovery === 'activity ref') {
        rerender(editor(null, false))
        rerender(editor(null, true))
      } else {
        retain(input)
      }
      expect(clears).not.toHaveBeenCalled()

      await nextTask()
      expect(listeners.count(root, next, input)).toEqual(
        recovery === 'mounted' ? [0, 3, 6] : [0, 0, 6]
      )
    }
  )

  it('does not retire an input when inputRef still points to it during a transient null render', async () => {
    const { input } = setup()
    const inputRef: RefObject<HTMLElement | null> = { current: input }
    const listeners = watchListeners()
    const { rerender } = render(<Harness input={input} inputRef={inputRef} />)
    const timers = vi.spyOn(globalThis, 'setTimeout')
    onTestFinished(() => timers.mockRestore())

    rerender(<Harness input={null} inputRef={inputRef} />)
    expect(timers).not.toHaveBeenCalled()
    expect(listeners.count(document, input)).toEqual([0, 6])
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 6])

    rerender(<Harness input={input} inputRef={inputRef} />)
    inputRef.current = null
    rerender(<Harness input={null} inputRef={inputRef} />)
    await nextTask()
    expect(listeners.count(document, input)).toEqual([0, 0])
  })

  it.each(['Activity', 'unstable_Activity'] as const)(
    'hears of an event that a listener on its root hides and shows the editor on (React.%s)',
    (name) => {
      const { input } = setup()
      const activity = Object.getOwnPropertyDescriptor(React, 'Activity')!
      if (name === 'unstable_Activity') {
        Reflect.deleteProperty(React, 'Activity')
        Object.defineProperty(React, name, activity)
        onTestFinished(() => {
          Reflect.deleteProperty(React, name)
          Object.defineProperty(React, 'Activity', activity)
        })
      }
      const editor = (visible: boolean) => (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <Harness input={input} />
        </Activity>
      )
      const toggle = () => {
        flushSync(() => rerender(editor(false)))
        flushSync(() => rerender(editor(true)))
      }
      // As React's listeners on a document that it renders, this is there before the editor's.
      document.addEventListener('paste', toggle, { once: true })
      onTestFinished(() => document.removeEventListener('paste', toggle))
      const { rerender } = render(editor(true))

      heard.length = 0
      input.dispatchEvent(new Event('paste', { bubbles: true, composed: true }))
      expect(heard).toEqual(['paste'])
    }
  )

  it('registers passive unmount cleanup when React.Activity is unavailable', () => {
    const { input } = setup()
    const descriptors = (['Activity', 'unstable_Activity'] as const).map((name) => {
      const descriptor = Object.getOwnPropertyDescriptor(React, name)
      Object.defineProperty(React, name, {
        value: undefined,
        writable: true,
        enumerable: true,
        configurable: true,
      })
      return [name, descriptor] as const
    })
    onTestFinished(() => {
      for (const [name, descriptor] of descriptors) {
        if (descriptor) {
          Object.defineProperty(React, name, descriptor)
        } else {
          Reflect.deleteProperty(React, name)
        }
      }
    })
    const listeners = watchListeners()
    const editor = (visible: boolean) => (
      <Activity mode={visible ? 'visible' : 'hidden'}>
        <Harness input={input} />
      </Activity>
    )
    const { rerender } = render(editor(true))
    expect(listeners.count(document, input)).toEqual([3, 6])

    // Hiding an `<Activity>` runs passive cleanups without running insertion cleanups, proving the
    // passive fallback path independently of `useInsertionEffect`.
    rerender(editor(false))
    expect(listeners.count(document, input)).toEqual([0, 0])
  })

  it('ignores own localName and contains properties on slotted hosts and slots', () => {
    const { root: outerShadow } = setup('open')
    const innerHost = document.createElement('div')
    outerShadow.append(innerHost)
    const input = document.createElement('textarea')
    innerHost.append(input)
    const slot = document.createElement('slot')
    innerHost.attachShadow({ mode: 'open' }).append(slot)
    Object.defineProperty(innerHost, 'localName', { value: 'slot', configurable: true })
    Object.defineProperty(slot, 'contains', { value: () => true, configurable: true })

    render(<Harness input={input} />)
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
  })

  it('listens once on an input that one editor after another uses', () => {
    const { input } = setup()
    const listeners = watchListeners()
    const { rerender } = render(<Harness key={0} input={input} />)
    for (const key of [1, 2, 3, 4, 5]) {
      rerender(<Harness key={key} input={input} />)
    }

    expect(listeners.count(document, input)).toEqual([3, 6])
    listeners.added.length = 0
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    expect(listeners.added).toEqual([])
  })

  it('adds its listeners once to each of the roots that a burst of events starts in', () => {
    const { input } = setup()
    render(<Harness input={input} />)
    const roots = Array.from({ length: 50 }, () => document.createElement('div'))
    const { added } = watchListeners()
    heard.length = 0
    for (const root of roots) {
      root.append(input)
      input.dispatchEvent(new Event('copy', { bubbles: true }))
    }

    expect(heard).toHaveLength(50)
    // One for each of the clipboard events, and none on the document, which has them.
    expect(added).toEqual(roots.flatMap((root) => [root, root, root]))
  })

  it('looks for the listeners it needs once after all the clipboard events of a task', async () => {
    const { input } = setup()
    render(<Harness input={input} />)
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const reads = vi.spyOn(input, 'getRootNode')
    onTestFinished(() => timers.mockRestore())
    heard.length = 0
    for (let sent = 0; sent < 100; sent++) {
      input.dispatchEvent(new Event('copy', { bubbles: true, composed: true }))
    }

    expect(heard).toHaveLength(100)
    expect([timers.mock.calls.length, reads.mock.calls.length]).toEqual([1, 0])
    await nextTask()
    expect(reads).toHaveBeenCalledTimes(1)
  })

  it('neither reads the way of a clipboard event in another field nor keeps the event', async () => {
    const { input } = setup()
    render(<Harness input={input} />)
    const path = vi.fn()
    const send = () => {
      const { host, input: other } = setup()
      const event = new Event('paste', { bubbles: true, composed: true })
      const composedPath = event.composedPath.bind(event)
      event.composedPath = () => {
        path()
        return composedPath()
      }
      other.dispatchEvent(event)
      host.remove()
      return new WeakRef(event)
    }
    const sent = send()
    expect(path).not.toHaveBeenCalled()

    setFlagsFromString('--expose_gc')
    const collect = runInNewContext('gc') as () => void
    // The poll would keep an event that it is given.
    await expect
      .poll(() => {
        collect()
        return sent.deref() === undefined
      })
      .toBe(true)
  })

  it.each(['an element', 'a fragment'] as const)(
    'follows no host of %s at the top of a detached tree',
    (top) => {
      const container =
        top === 'an element' ? document.createElement('div') : document.createDocumentFragment()
      const input = document.createElement('textarea')
      container.append(input)
      // An app's own: the element's leads back to it, and the fragment's is text.
      let reads = 0
      Object.defineProperty(container, 'host', {
        get: () => (++reads < 10 && top === 'an element' ? container : 'app'),
      })
      const errors: unknown[] = []
      const onError = (event: ErrorEvent) => {
        errors.push(event.error)
        event.preventDefault()
      }
      globalThis.addEventListener('error', onError)
      onTestFinished(() => globalThis.removeEventListener('error', onError))
      render(<Harness input={input} />)

      const events = [new Event('selectionchange'), new Event('beforeinput', { bubbles: true })]
      expect(fire(document, events)).toEqual(['selectionchange'])
      expect([reads, errors]).toEqual([0, []])
    }
  )

  it.each([
    ['a container', 'a new event'],
    ['a container', 'the same event'],
    ['a shadow root', 'a new event'],
    ['a shadow root', 'the same event'],
  ] as const)('listens on %s only while it needs it, as it gets %s', async (kind, sent) => {
    const input = document.createElement('textarea')
    const containers = [1, 2, 3].map(() => document.createElement('div'))
    const roots = containers.map((container) =>
      kind === 'a container' ? container : container.attachShadow({ mode: 'closed' })
    )
    const hosts = kind === 'a container' ? [] : containers
    const listeners = watchListeners()
    roots[0].append(input)
    const { unmount } = render(<Harness input={input} />)
    const event = new Event('copy', { bubbles: true })
    for (const root of [...roots, roots[2]]) {
      root.append(input)
      const next = sent === 'the same event' ? event : new Event('copy', { bubbles: true })
      expect(fire(input, [next])).toEqual(['copy'])
      // eslint-disable-next-line no-await-in-loop -- each move starts from the one before.
      await nextTask()
      // One for each of the clipboard events.
      expect(listeners.count(...roots)).toEqual(roots.map((at) => (at === root ? 3 : 0)))
      expect(listeners.count(...hosts)).toEqual(hosts.map(() => 0))
    }

    unmount()
    expect(listeners.count(...roots)).toEqual([0, 0, 0])
  })

  it('hears each clipboard event once after its detached container is appended', () => {
    const container = document.createElement('div')
    const input = document.createElement('textarea')
    container.append(input)
    render(<Harness input={input} />)
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)

    document.body.append(container)
    onTestFinished(() => container.remove())
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
  })

  it('leaves alone a clipboard event that a handler stopped, also one on the root', () => {
    const { host, input } = setup()
    const stop = (event: Event) => event.stopPropagation()
    // As React's listeners, these are there before the input mounts.
    for (const target of [host, document]) {
      const controller = new AbortController()
      target.addEventListener('paste', stop, { signal: controller.signal })
      const { unmount } = render(<Harness input={input} />)

      expect(fire(input, clipboard())).toEqual(['copy', 'cut'])
      unmount()
      controller.abort()
    }
  })

  it('hears nothing until the input is mounted', () => {
    const { input } = setup()
    const { rerender } = render(<Harness input={null} />)
    expect(fire(input, clipboard())).toEqual([])

    rerender(<Harness input={input} />)
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
  })
})

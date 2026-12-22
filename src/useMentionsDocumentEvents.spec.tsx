import { act, render } from '@testing-library/react'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'

const CLIPBOARD = ['copy', 'cut', 'paste']

const heard: string[] = []
const hear = (event: Event) => {
  heard.push(event.type)
}
const hearSelection = () => {
  heard.push('selectionchange')
}

const Harness = ({ input }: { input: HTMLElement | null }) => {
  useMentionsDocumentEvents({
    input,
    onBeforeInput: hear,
    onClipboard: hear,
    onSelectionChange: hearSelection,
  })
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

const setup = (mode: ShadowRootMode | 'none' = 'none') => {
  const host = document.createElement('div')
  document.body.append(host)
  onTestFinished(() => host.remove())
  const input = document.createElement('textarea')
  const root = mode === 'none' ? host : host.attachShadow({ mode })
  root.append(input)
  return { host, input, root }
}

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

    it('hears once of each selection change, wherever the browser sends it', () => {
      const { input } = setup(mode)
      render(<Harness input={input} />)
      const selectionChange = () => new Event('selectionchange', { bubbles: true })

      expect(fire(input, [selectionChange()])).toEqual(['selectionchange'])
      expect(fire(document, [selectionChange()])).toEqual(['selectionchange'])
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

    it('hears of no beforeinput that another field gets while the input has focus', () => {
      const { input, root } = setup(mode)
      const beside = document.createElement('textarea')
      root.append(beside)
      const { input: outside } = setup()
      render(<Harness input={input} />)
      input.focus()
      const beforeInput = () =>
        new Event('beforeinput', { bubbles: true, cancelable: true, composed: true })

      expect(fire(outside, [beforeInput()])).toEqual([])
      // A closed root hides which of its fields an event came from.
      expect(fire(beside, [beforeInput()])).toEqual(mode === 'closed' ? ['beforeinput'] : [])
    })
  })

  it.each(['open', 'closed'] as const)('follows an input into another root (%s)', (mode) => {
    const { input } = setup()
    const { root } = setup(mode)
    render(<Harness input={input} />)
    root.append(input)

    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    expect(fire(input, clipboard(false))).toEqual(CLIPBOARD)
  })

  it('follows an input into another document at the next render', () => {
    const { input } = setup()
    const { rerender } = render(<Harness input={input} />)
    // Appending to another document adopts the same element.
    document.implementation.createHTMLDocument().body.append(input)
    rerender(<Harness input={input} />)

    const selectionChange = new Event('selectionchange')
    expect(fire(input, clipboard())).toEqual(CLIPBOARD)
    expect(fire(input.ownerDocument, [selectionChange])).toEqual(['selectionchange'])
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

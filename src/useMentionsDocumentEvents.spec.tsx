import { act, render } from '@testing-library/react'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'

const TYPES = ['beforeinput', 'copy', 'cut', 'paste', 'selectionchange']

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

/** Sends one event of each type to the target, and says which of them the hook heard. */
const fireAll = (target: Element): string[] => {
  heard.length = 0
  act(() => {
    for (const type of TYPES) {
      target.dispatchEvent(new Event(type, { bubbles: true, composed: true }))
    }
  })
  return [...heard]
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

describe('useMentionsDocumentEvents', () => {
  it.each(['none', 'open', 'closed'] as const)(
    'hears once of each event that starts in the input (shadow root: %s)',
    (mode) => {
      const { input, root } = setup(mode)
      const other = document.createElement('textarea')
      root.append(other)
      const { unmount } = render(<Harness input={input} />)

      expect(fireAll(input)).toEqual(TYPES)
      // A selection has no input of its own: the caller reads which one has focus.
      expect(fireAll(other)).toEqual(['selectionchange'])

      unmount()
      expect(fireAll(input)).toEqual([])
    }
  )

  it.each(['open', 'closed'] as const)('still hears of an input that moved (%s root)', (mode) => {
    const { input } = setup()
    const { root } = setup(mode)
    render(<Harness input={input} />)
    root.append(input)

    expect(fireAll(input)).toEqual(TYPES)
  })

  it('follows an input into another document at the next render', () => {
    const { input } = setup()
    const { rerender } = render(<Harness input={input} />)
    // Appending to another document adopts the same element.
    document.implementation.createHTMLDocument().body.append(input)
    rerender(<Harness input={input} />)

    expect(fireAll(input)).toEqual(TYPES)
  })

  it('leaves alone a clipboard event that a handler stopped, also one on the document', () => {
    const { host, input } = setup()
    const stop = (event: Event) => event.stopPropagation()
    // As React's listeners, these are there before the input mounts.
    for (const target of [host, document]) {
      const controller = new AbortController()
      target.addEventListener('paste', stop, { signal: controller.signal })
      const { unmount } = render(<Harness input={input} />)

      expect(fireAll(input)).toEqual(TYPES.filter((type) => type !== 'paste'))
      unmount()
      controller.abort()
    }
  })

  it('hears nothing until the input is mounted', () => {
    const { input } = setup()
    const { rerender } = render(<Harness input={null} />)
    expect(fireAll(input)).toEqual([])

    rerender(<Harness input={input} />)
    expect(fireAll(input)).toEqual(TYPES)
  })
})

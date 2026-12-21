import { act } from '@testing-library/react'
import { createRoot } from 'react-dom/client'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'

interface DocumentEventsHarnessProps {
  ownerDocument: Document | undefined
  root: Node | undefined
  onBeforeInput: (event: Event) => void
  onCopy: (event: ClipboardEvent) => void
  onCut: (event: ClipboardEvent) => void
  onPaste: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

const DocumentEventsHarness = (props: DocumentEventsHarnessProps) => {
  useMentionsDocumentEvents(props)
  return null
}

describe('useMentionsDocumentEvents', () => {
  it('subscribes on the input owner document and cleans up listeners', () => {
    const input = document.createElement('textarea')
    const onBeforeInput = vi.fn()
    const onCopy = vi.fn()
    const onCut = vi.fn()
    const onPaste = vi.fn()
    const onSelectionChange = vi.fn()
    const addEventListenerSpy = vi.spyOn(input.ownerDocument, 'addEventListener')
    const removeEventListenerSpy = vi.spyOn(input.ownerDocument, 'removeEventListener')
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(
        <DocumentEventsHarness
          ownerDocument={input.ownerDocument}
          root={input.ownerDocument}
          onBeforeInput={onBeforeInput}
          onCopy={onCopy}
          onCut={onCut}
          onPaste={onPaste}
          onSelectionChange={onSelectionChange}
        />
      )
    })

    expect(addEventListenerSpy).toHaveBeenCalledWith('beforeinput', onBeforeInput, true)
    expect(addEventListenerSpy).toHaveBeenCalledWith('copy', onCopy)
    expect(addEventListenerSpy).toHaveBeenCalledWith('cut', onCut)
    expect(addEventListenerSpy).toHaveBeenCalledWith('paste', onPaste)
    expect(addEventListenerSpy).toHaveBeenCalledWith('selectionchange', onSelectionChange)

    act(() => {
      root.unmount()
    })

    expect(removeEventListenerSpy).toHaveBeenCalledWith('beforeinput', onBeforeInput, true)
    expect(removeEventListenerSpy).toHaveBeenCalledWith('copy', onCopy)
    expect(removeEventListenerSpy).toHaveBeenCalledWith('cut', onCut)
    expect(removeEventListenerSpy).toHaveBeenCalledWith('paste', onPaste)
    expect(removeEventListenerSpy).toHaveBeenCalledWith('selectionchange', onSelectionChange)

    addEventListenerSpy.mockRestore()
    removeEventListenerSpy.mockRestore()
  })

  it('hears of a shadow root from the root, and of selections from both', () => {
    const host = document.createElement('div')
    const shadow = host.attachShadow({ mode: 'open' })
    const input = document.createElement('textarea')
    shadow.append(input)
    document.body.append(host)
    const heard: string[] = []
    const hear = (event?: Event) => heard.push(event?.type ?? 'selectionchange')
    const root = createRoot(document.createElement('div'))
    act(() => {
      root.render(
        <DocumentEventsHarness
          ownerDocument={document}
          root={input.getRootNode()}
          onBeforeInput={hear}
          onCopy={hear}
          onCut={hear}
          onPaste={hear}
          onSelectionChange={() => hear()}
        />
      )
    })
    const fire = () => {
      for (const type of ['beforeinput', 'copy', 'cut', 'paste', 'selectionchange']) {
        input.dispatchEvent(new Event(type, { bubbles: true }))
      }
      document.dispatchEvent(new Event('selectionchange'))
    }

    fire()
    expect(heard).toEqual([
      'beforeinput',
      'copy',
      'cut',
      'paste',
      'selectionchange',
      'selectionchange',
    ])

    act(() => root.unmount())
    heard.length = 0
    fire()
    expect(heard).toEqual([])
    host.remove()
  })

  it('skips subscription until the input is mounted', () => {
    const originalDocument = globalThis.document
    const container = originalDocument.createElement('div')
    const root = createRoot(container)
    const onBeforeInput = vi.fn()
    const onCopy = vi.fn()
    const onCut = vi.fn()
    const onPaste = vi.fn()
    const onSelectionChange = vi.fn()

    vi.stubGlobal('document', undefined)

    try {
      act(() => {
        root.render(
          <DocumentEventsHarness
            ownerDocument={undefined}
            root={undefined}
            onBeforeInput={onBeforeInput}
            onCopy={onCopy}
            onCut={onCut}
            onPaste={onPaste}
            onSelectionChange={onSelectionChange}
          />
        )
      })
    } finally {
      act(() => {
        root.unmount()
      })
      vi.stubGlobal('document', originalDocument)
    }

    expect(onCopy).not.toHaveBeenCalled()
    expect(onCut).not.toHaveBeenCalled()
    expect(onPaste).not.toHaveBeenCalled()
    expect(onSelectionChange).not.toHaveBeenCalled()
  })
})

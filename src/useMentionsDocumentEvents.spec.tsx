import { act } from '@testing-library/react'
import { createRoot } from 'react-dom/client'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'

interface DocumentEventsHarnessProps {
  ownerDocument: Document | undefined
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

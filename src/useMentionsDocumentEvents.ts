import { useLayoutEffect } from 'react'

interface UseMentionsDocumentEventsArgs {
  ownerDocument: Document | undefined
  onBeforeInput: (event: Event) => void
  onCopy: (event: ClipboardEvent) => void
  onCut: (event: ClipboardEvent) => void
  onPaste: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

export const useMentionsDocumentEvents = ({
  ownerDocument,
  onBeforeInput,
  onCopy,
  onCut,
  onPaste,
  onSelectionChange,
}: UseMentionsDocumentEventsArgs): void => {
  useLayoutEffect(() => {
    if (ownerDocument === undefined) {
      return undefined
    }

    ownerDocument.addEventListener('beforeinput', onBeforeInput, true)
    ownerDocument.addEventListener('copy', onCopy)
    ownerDocument.addEventListener('cut', onCut)
    ownerDocument.addEventListener('paste', onPaste)
    ownerDocument.addEventListener('selectionchange', onSelectionChange)

    return () => {
      ownerDocument.removeEventListener('beforeinput', onBeforeInput, true)
      ownerDocument.removeEventListener('copy', onCopy)
      ownerDocument.removeEventListener('cut', onCut)
      ownerDocument.removeEventListener('paste', onPaste)
      ownerDocument.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [ownerDocument, onBeforeInput, onCopy, onCut, onPaste, onSelectionChange])
}

import { useEffect } from 'react'
import type React from 'react'
import type { InputElement } from './types'

interface UseMentionsDocumentEventsArgs {
  inputElementRef: React.RefObject<InputElement | null>
  onBeforeInput: (event: Event) => void
  onCopy: (event: ClipboardEvent) => void
  onCut: (event: ClipboardEvent) => void
  onPaste: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

const getGlobalDocument = (): Document | undefined => Reflect.get(globalThis, 'document')

export const useMentionsDocumentEvents = ({
  inputElementRef,
  onBeforeInput,
  onCopy,
  onCut,
  onPaste,
  onSelectionChange,
}: UseMentionsDocumentEventsArgs): void => {
  useEffect(() => {
    const ownerDocument = inputElementRef.current?.ownerDocument ?? getGlobalDocument()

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
  }, [inputElementRef, onBeforeInput, onCopy, onCut, onPaste, onSelectionChange])
}

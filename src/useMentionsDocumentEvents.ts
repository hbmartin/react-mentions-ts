import { useLayoutEffect } from 'react'

interface UseMentionsDocumentEventsArgs {
  ownerDocument: Document | undefined
  /** The input's root: its document, or the shadow root it is in. */
  root: Node | undefined
  onBeforeInput: (event: Event) => void
  onCopy: (event: ClipboardEvent) => void
  onCut: (event: ClipboardEvent) => void
  onPaste: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

export const useMentionsDocumentEvents = ({
  ownerDocument,
  root,
  onBeforeInput,
  onCopy,
  onCut,
  onPaste,
  onSelectionChange,
}: UseMentionsDocumentEventsArgs): void => {
  useLayoutEffect(() => {
    if (ownerDocument === undefined || root === undefined) {
      return undefined
    }

    // The document sees a shadow root's host as the target of what happens inside the root.
    // Both take the same listeners.
    const target = root as Document
    // Inside a shadow root, Chromium sends `selectionchange` to the document only, and Firefox
    // and WebKit send it to the input, from which it does not leave the root.
    const selectionTargets = new Set([ownerDocument, target])
    target.addEventListener('beforeinput', onBeforeInput, true)
    target.addEventListener('copy', onCopy)
    target.addEventListener('cut', onCut)
    target.addEventListener('paste', onPaste)
    for (const each of selectionTargets) {
      each.addEventListener('selectionchange', onSelectionChange)
    }

    return () => {
      target.removeEventListener('beforeinput', onBeforeInput, true)
      target.removeEventListener('copy', onCopy)
      target.removeEventListener('cut', onCut)
      target.removeEventListener('paste', onPaste)
      for (const each of selectionTargets) {
        each.removeEventListener('selectionchange', onSelectionChange)
      }
    }
  }, [ownerDocument, root, onBeforeInput, onCopy, onCut, onPaste, onSelectionChange])
}

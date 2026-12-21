import { useLayoutEffect } from 'react'
import { isFocused } from './utils/shadowRoot'

interface UseMentionsDocumentEventsArgs {
  input: HTMLElement | null
  onBeforeInput: (event: Event) => void
  onClipboard: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

const CLIPBOARD = ['copy', 'cut', 'paste']

/**
 * Handles the input's clipboard events at its root, its document or its shadow root, after the
 * app's handlers below that root: React listens on its root container or a portal's container,
 * or on the root itself, added before this. A handler outside a shadow root runs afterwards.
 */
export const useMentionsDocumentEvents = ({
  input,
  onBeforeInput,
  onClipboard,
  onSelectionChange,
}: UseMentionsDocumentEventsArgs): void => {
  // An input that moves to another document, such as an iframe's, stays the same element.
  const ownerDocument = input?.ownerDocument

  useLayoutEffect(() => {
    if (!input || !ownerDocument) {
      return undefined
    }

    // At its root, an event's target is the input itself, also in a closed shadow root.
    const handleClipboard = (event: Event): void => {
      // `cancelBubble` says whether a handler stopped the event. One on the root itself, as
      // when React renders all of it, does not keep the event from this listener.
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- only setting it is replaced, by stopPropagation(); nothing else reads that flag.
      if (event.target === input && !event.cancelBubble) {
        onClipboard(event as ClipboardEvent)
      }
    }
    type Method = 'addEventListener' | 'removeEventListener'
    let root: Node | undefined
    const listenOnRoot = (method: Method): void => {
      for (const type of CLIPBOARD) {
        root?.[method](type, handleClipboard)
      }
    }
    // An input that moved to another root takes the listener along before its event gets there.
    const followRoot = (): void => {
      if (root !== input.getRootNode()) {
        listenOnRoot('removeEventListener')
        root = input.getRootNode()
        listenOnRoot('addEventListener')
      }
    }
    // Before an ancestor can stop it. The input's own listener takes the event that does not
    // reach the document, such as one that stays in a shadow root.
    const captureEarly = (event: Event): void => {
      if (event.target === input || isFocused(input)) {
        onBeforeInput(event)
      }
    }
    // Inside a shadow root, Chromium sends `selectionchange` to the document only, and Firefox
    // and WebKit send it to the input, from which it does not leave the root. Outside of one,
    // theirs reaches both.
    const handleSelectionChange = (event: Event): void => {
      if (event.target !== input) {
        onSelectionChange()
      }
    }
    const listen = (method: Method): void => {
      ownerDocument[method]('beforeinput', captureEarly, true)
      input[method]('beforeinput', onBeforeInput, true)
      input[method]('selectionchange', onSelectionChange)
      ownerDocument[method]('selectionchange', handleSelectionChange)
      for (const type of CLIPBOARD) {
        input[method](type, followRoot, true)
      }
    }

    followRoot()
    listen('addEventListener')
    return () => {
      listen('removeEventListener')
      listenOnRoot('removeEventListener')
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

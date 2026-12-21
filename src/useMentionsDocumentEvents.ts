import { useLayoutEffect } from 'react'

interface UseMentionsDocumentEventsArgs {
  input: HTMLElement | null
  onBeforeInput: (event: Event) => void
  onClipboard: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

/**
 * Handles the input's clipboard events on its document, after the app's own handlers: React's
 * listeners are below the document, or were added to it first.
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

    // The document sees a shadow root's host as the target of what happens inside the root, so
    // the input itself notes the events that start in it. It can also move to another root.
    const noted = new WeakSet<Event>()
    const note = (event: Event): void => {
      noted.add(event)
    }
    const handleClipboard = (event: Event): void => {
      // `cancelBubble` says whether a handler stopped the event. One on the document itself,
      // as when React renders all of it, does not keep the event from this listener.
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- only setting it is replaced, by stopPropagation(); nothing else reads that flag.
      if (noted.has(event) && !event.cancelBubble) {
        onClipboard(event as ClipboardEvent)
      }
    }
    // Inside a shadow root, Chromium sends `selectionchange` to the document only, and Firefox
    // and WebKit send it to the input, from which it does not leave the root. Outside of one,
    // theirs reaches both.
    const handleSelectionChange = (event: Event): void => {
      if (!noted.has(event)) {
        noted.add(event)
        onSelectionChange()
      }
    }

    const listeners: Array<[EventTarget, string, (event: Event) => void, boolean?]> = [
      [input, 'beforeinput', onBeforeInput, true],
      [input, 'selectionchange', handleSelectionChange],
      [ownerDocument, 'selectionchange', handleSelectionChange],
    ]
    for (const type of ['copy', 'cut', 'paste']) {
      listeners.push([input, type, note, true], [ownerDocument, type, handleClipboard])
    }
    for (const [target, type, listener, capture] of listeners) {
      target.addEventListener(type, listener, capture)
    }

    return () => {
      for (const [target, type, listener, capture] of listeners) {
        target.removeEventListener(type, listener, capture)
      }
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

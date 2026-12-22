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
 * or on the root itself, added before this. A native listener above a shadow root that the event
 * bubbles to runs afterwards, and so does another React root's.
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
    // One root at a time hears of the input's clipboard events. An old root can still be on an
    // event's way and see the input as its target, and would handle it again: a container that
    // is appended later, or a shadow root whose host's slot the input went into.
    let root: Node | undefined
    // An input that moved to another root takes the listener along before its event gets there.
    // An event that an ancestor moved it on does not go to the new root but ends at the old one,
    // and the listener moves at the next. Moved into a root that the event does go to, such as
    // out of a shadow root into its host's, the input is not the target there: that one event is
    // not handled.
    const followRoot = (event?: Event): void => {
      const current = input.getRootNode()
      if (root !== current && (!event || event.composedPath().includes(current))) {
        for (const type of CLIPBOARD) {
          root?.removeEventListener(type, handleClipboard)
          current.addEventListener(type, handleClipboard)
        }
        root = current
      }
    }
    // Where an event that started at the input starts, as the document sees it: at the input, or
    // at the host of the outermost closed shadow root around it. An open root hides nothing. Only
    // a shadow root's `host` is followed, not an app's own on another root, such as a container.
    const seenFrom = (node: Node = input, seen = node): Node => {
      const shadow = node.getRootNode() as Partial<ShadowRoot>
      // Of the roots, only a shadow root is a fragment, node type 11, with a host.
      return shadow.nodeType === 11 && shadow.host
        ? seenFrom(shadow.host, shadow.mode === 'closed' ? shadow.host : seen)
        : seen
    }
    // Before an ancestor can stop it. The input's own listener takes the event that does not
    // reach the document, such as one that stays in a shadow root. A closed root hides which of
    // its fields an event came from, so its host counts while the input has focus: only the
    // focused field gets the browser's `beforeinput`. Where the input was when the event started
    // is not kept: one that a capture listener moves out of a closed root on the way is not heard
    // here, and an ancestor can then stop it.
    const captureEarly = (event: Event): void => {
      const seen = seenFrom()
      if (event.composedPath()[0] === seen && (seen === input || isFocused(input))) {
        onBeforeInput(event)
      }
    }
    // Inside a shadow root, Chromium sends `selectionchange` to the document only, and Firefox
    // and WebKit send it to the input, from which it does not leave the root. Outside of one,
    // theirs reaches both, and the input's own listener already had it.
    const handleSelectionChange = (event: Event): void => {
      if (event.composedPath()[0] !== seenFrom()) {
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
        root?.[method](type, handleClipboard)
      }
    }

    followRoot()
    listen('addEventListener')
    return () => {
      listen('removeEventListener')
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

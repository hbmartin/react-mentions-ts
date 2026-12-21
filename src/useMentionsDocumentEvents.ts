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
 * bubbles to runs afterwards.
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
    // Each root the input has been in keeps its listener until unmount, since an event that was
    // on its way when an ancestor moved the input still goes there. Only the root the input was
    // in when the event started sees the input as its target.
    const roots = new Set<Node>()
    const listenOnRoots = (method: Method): void => {
      for (const root of roots) {
        for (const type of CLIPBOARD) {
          root[method](type, handleClipboard)
        }
      }
    }
    // An input that moved to another root takes a listener along before its next event gets
    // there. Adding a listener that is already there does nothing.
    const followRoot = (): void => {
      roots.add(input.getRootNode())
      listenOnRoots('addEventListener')
    }
    // Where the event started, as far as the document can tell: at the input, or at the host of a
    // shadow root around it, which is all that a closed root shows. Undefined for anywhere else.
    const origin = (event: Event): Node | undefined => {
      const [first] = event.composedPath()
      let node: Node | undefined = input
      while (node && node !== first) {
        const root = node.getRootNode() as Partial<ShadowRoot>
        // 11 is a document fragment, which a shadow root is.
        node = root.nodeType === 11 ? root.host : undefined
      }
      return node
    }
    // Before an ancestor can stop it. The input's own listener takes the event that does not
    // reach the document, such as one that stays in a shadow root. A closed root hides which of
    // its fields an event came from, so its host counts while the input has focus: only the
    // focused field gets the browser's `beforeinput`.
    const captureEarly = (event: Event): void => {
      const from = origin(event)
      if (from && (from === input || isFocused(input))) {
        onBeforeInput(event)
      }
    }
    // Inside a shadow root, Chromium sends `selectionchange` to the document only, and Firefox
    // and WebKit send it to the input, from which it does not leave the root. Outside of one,
    // theirs reaches both, and the input's own listener already had it.
    const handleSelectionChange = (event: Event): void => {
      if (!origin(event)) {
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
      listenOnRoots('removeEventListener')
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

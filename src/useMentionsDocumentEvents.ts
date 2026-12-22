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
 * Handles the input's clipboard events at the root it was in when the event started, its
 * document or its shadow root, after the app's handlers below that root: React listens on its
 * root container or a portal's container, or on the root itself, added before this. A native
 * listener above a shadow root that the event bubbles to runs afterwards, and so does another
 * React root's.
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

    type Method = 'addEventListener' | 'removeEventListener'
    // Also for a shadow root from another window, and not for an app's own fragment with a `host`.
    const isShadowRoot = (node: unknown): node is ShadowRoot =>
      String(node) === '[object ShadowRoot]'
    // The root that the input was in when the event started, read from the way the event takes,
    // since an ancestor can move the input before the event gets there: the first shadow root that
    // the event leaves for its host, past any that it entered through a slot, or else the document
    // or the top of a detached tree. The root sees the input as the event's target, and no root
    // after it does. A node moved on the way whose old parent was a slot, holding it as fallback
    // content, would read as slotted.
    const startRoot = (event: Event): Node => {
      let depth = 0
      let last: Node = input
      for (const node of event.composedPath() as Node[]) {
        if (isShadowRoot(node) && !depth--) {
          return node
        }
        if ((node as Element).localName === 'slot' && last.parentNode !== node) {
          depth++
        }
        // The window, after the document, is not a node.
        if (node.nodeType) {
          last = node
        }
      }
      return last
    }
    // Every root the input has been in listens until unmount, as an event can still be on its way
    // to one. Only the root that the input was in when the event started handles it, after the
    // app's handlers below it: an older root on the way, such as a container that was appended
    // later, also sees the input as the target.
    const roots = new Set<Node>([input.getRootNode()])
    const handleClipboard = (event: Event): void => {
      // `cancelBubble` says whether a handler stopped the event. One on the root itself, as
      // when React renders all of it, does not keep the event from this listener.
      if (
        event.target === input &&
        startRoot(event) === event.currentTarget &&
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- only setting it is replaced, by stopPropagation(); nothing else reads that flag.
        !event.cancelBubble
      ) {
        onClipboard(event as ClipboardEvent)
      }
    }
    // Before the event gets to the root that it started in. Adding a listener that is already
    // there does nothing.
    const followRoot = (event: Event): void => {
      roots.add(startRoot(event))
      listen('addEventListener')
    }
    // What the document sees of the input: the input, or the host of the outermost closed shadow
    // root around it. An open root hides nothing.
    const seenFrom = (node: Node = input, seen = node): Node => {
      const shadow = node.getRootNode()
      return isShadowRoot(shadow)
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
      const [first] = event.composedPath()
      if (first === input || (first === seenFrom() && isFocused(input))) {
        onBeforeInput(event)
      }
    }
    // Inside a shadow root, Chromium sends `selectionchange` to the document only, and Firefox
    // and WebKit send it to the input, from which it does not leave the root. Outside of one,
    // theirs reaches both, and the input's own listener already had it.
    const handleSelectionChange = (event: Event): void => {
      if (event.target === ownerDocument) {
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
        for (const root of roots) {
          root[method](type, handleClipboard)
        }
      }
    }

    listen('addEventListener')
    return () => {
      listen('removeEventListener')
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

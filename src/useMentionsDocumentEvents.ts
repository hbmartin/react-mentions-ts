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
    // Read without turning the node into a string, which a form's field named `toString` would
    // break, and also for a shadow root from another window.
    const isShadowRoot = (node: unknown): node is ShadowRoot =>
      Object.prototype.toString.call(node) === '[object ShadowRoot]'
    // For a root that did not listen yet, where the input was when the event started, read from
    // the way the event takes: the first shadow root that the event leaves for its host, past any
    // that it entered through a slot, or else the document or the top of a detached tree. A node
    // that a capture listener moves into or out of a slot's fallback content on the way reads as
    // the other.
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
    // Each event is handled at one root, chosen once per dispatch: the root that the input was in
    // when it started. That root is the last on the way to see the input as the target, so the
    // app's handlers below it run first. A move on the way changes no node's target, which the
    // browser sets when the event starts: going in, the first listening root to see the input
    // as the target is that root. A container that the input was rendered in, and that is now
    // inside another root, does not count.
    const seen = new WeakMap<Event, Node>()
    const starts = new WeakMap<Event, Node>()
    const decide = (event: Event): void => {
      const root = event.currentTarget as Node
      if (event.target === input && !root.parentNode && !seen.has(event)) {
        seen.set(event, root)
      }
    }
    const handleClipboard = (event: Event): void => {
      if (
        event.target === input &&
        starts.get(event) === event.currentTarget &&
        // `cancelBubble` says whether a handler stopped the event. One on the root itself, as
        // when React renders all of it, does not keep the event from this listener.
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- only setting it is replaced, by stopPropagation(); nothing else reads that flag.
        !event.cancelBubble
      ) {
        onClipboard(event as ClipboardEvent)
      }
    }
    const listenOn = (root: Node, method: Method): void => {
      for (const type of CLIPBOARD) {
        root[method](type, decide, true)
        root[method](type, handleClipboard)
      }
    }
    // The document and the input's root listen, and so does the root of each event that is still
    // on its way, as one that a handler sent can be dispatched inside another. A root is added
    // when it is first needed, and dropped at the next event once nothing needs it.
    let pending: Array<[Event, Node]> = []
    let listening = new Set<Node>()
    const follow = (): void => {
      pending = pending.filter(([event]) => event.eventPhase)
      const needed = new Set<Node>([ownerDocument, input.getRootNode()])
      for (const [, root] of pending) {
        needed.add(root)
      }
      for (const root of listening) {
        if (!needed.has(root)) {
          listenOn(root, 'removeEventListener')
        }
      }
      for (const root of needed) {
        if (!listening.has(root)) {
          listenOn(root, 'addEventListener')
        }
      }
      listening = needed
    }
    // At the input, before the event gets to the root that it started in.
    const followRoot = (event: Event): void => {
      const root = seen.get(event) ?? startRoot(event)
      starts.set(event, root)
      seen.delete(event)
      pending.push([event, root])
      follow()
    }
    // What the document sees of the input: the input, or the host of the outermost closed shadow
    // root around it. An open root hides nothing.
    const seenFrom = (node: Node = input, shown = node): Node => {
      const shadow = node.getRootNode()
      return isShadowRoot(shadow)
        ? seenFrom(shadow.host, shadow.mode === 'closed' ? shadow.host : shown)
        : shown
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
      }
    }

    listen('addEventListener')
    follow()
    return () => {
      listen('removeEventListener')
      for (const root of listening) {
        listenOn(root, 'removeEventListener')
      }
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

import { useLayoutEffect, useRef } from 'react'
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
  // The root that handles each clipboard event still on its way. This outlives the effect, which
  // starts again when a handler moves the input to another document and renders.
  const routesRef = useRef(new Map<Event, Node>())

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
    const startRoot = (path: EventTarget[]): Node => {
      let depth = 0
      let last: Node = input
      for (const node of path as Node[]) {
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
    // browser sets when the event starts: going in, the first listening node to see the input as
    // the target is that root, unless that node is an element with more of the way outside it.
    // Then it is the host of a shadow root that the event only passes through, by its slot, or a
    // container that is now inside another root, and the root did not listen yet.
    const routes = routesRef.current
    // Also of an event that an ancestor stopped: an app can stop each one before the input.
    const forgetEnded = (): void => {
      for (const event of routes.keys()) {
        if (!event.eventPhase) {
          routes.delete(event)
        }
      }
    }
    const choose = (event: Event): void => {
      forgetEnded()
      const node = event.currentTarget as Node
      const path = event.composedPath()
      // Going in, each node is nearer to the input than the one before. A choice of this node, of
      // a nearer one or of one that is not on the way is from an earlier dispatch of the event.
      // The input, the nearest of all, stands for no choice.
      if (path.indexOf(routes.get(event) as Node) <= path.indexOf(node)) {
        routes.set(event, event.target === input ? node : input)
      }
      // Before the event gets back to the root that it started in.
      if (node === input) {
        const root = routes.get(event) as Node
        if (root.nodeType === 1 && root !== path.at(-1)) {
          routes.set(event, startRoot(path))
        }
        follow()
      }
    }
    const handleClipboard = (event: Event): void => {
      if (
        event.target === input &&
        routes.get(event) === event.currentTarget &&
        // `cancelBubble` says whether a handler stopped the event. One on the root itself, as
        // when React renders all of it, does not keep the event from this listener.
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- only setting it is replaced, by stopPropagation(); nothing else reads that flag.
        !event.cancelBubble
      ) {
        onClipboard(event as ClipboardEvent)
      }
    }
    const listenOn = (node: Node, method: Method): void => {
      for (const type of CLIPBOARD) {
        node[method](type, choose, true)
        node[method](type, handleClipboard)
      }
    }
    // The document and the input's root listen, and so does the root of each event that is still
    // on its way, as one that a handler sent can be dispatched inside another. The host of each
    // shadow root listens too, to tell whether an event started in that root. A node is added
    // when it is first needed, and dropped at the next event once nothing needs it.
    let listening = new Set<Node>()
    const follow = (): void => {
      forgetEnded()
      const needed = new Set<Node>([input, input.getRootNode(), ownerDocument, ...routes.values()])
      for (const node of needed) {
        if (isShadowRoot(node)) {
          needed.add(node.host)
        }
        if (!listening.has(node)) {
          listenOn(node, 'addEventListener')
        }
      }
      for (const node of listening) {
        if (!needed.has(node)) {
          listenOn(node, 'removeEventListener')
        }
      }
      listening = needed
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
    }

    listen('addEventListener')
    follow()
    return () => {
      listen('removeEventListener')
      for (const node of listening) {
        listenOn(node, 'removeEventListener')
      }
    }
  }, [input, ownerDocument, onBeforeInput, onClipboard, onSelectionChange])
}

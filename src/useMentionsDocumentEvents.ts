import { useLayoutEffect, useState } from 'react'
import { isFocused } from './utils/shadowRoot'

interface UseMentionsDocumentEventsArgs {
  input: HTMLElement | null
  onBeforeInput: (event: Event) => void
  onClipboard: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

type Method = 'addEventListener' | 'removeEventListener'

const CLIPBOARD = ['copy', 'cut', 'paste']

// What the browser made the node, also in another window, whatever the page names or adds: a form's
// field named `toString` stands in for the form's own, and an app can give a node a new property.
const kindOf = (node: unknown): string => Object.prototype.toString.call(node)
const isShadowRoot = (node: unknown): node is ShadowRoot => kindOf(node) === '[object ShadowRoot]'

/**
 * The root that the input was in when the event started, read at the input from the way that the
 * event takes: the first shadow root that it leaves for its host, past any that it entered through
 * a slot, or else the document or the top of a detached tree. Of the nodes on the way, only the
 * slot is asked for its place, as a form's fields can stand in for the form's own properties. A
 * node that a capture listener moves into or out of a slot's fallback content reads as the other.
 */
const startRoot = (event: Event): Node => {
  let depth = 0
  let last = event.currentTarget as Node
  for (const node of event.composedPath() as Node[]) {
    // The window, after the document, is not a node, and an element's id is a property of it.
    if (kindOf(node) === '[object Window]') {
      break
    }
    if (isShadowRoot(node) && !depth--) {
      return node
    }
    if ((node as Element).localName === 'slot' && !node.contains(last)) {
      depth++
    }
    last = node
  }
  return last
}

/**
 * Sends each clipboard event of the input to one root, chosen at the input, before the event gets
 * back out to it: the root that the input was in when the event started, wherever a handler moves
 * it on the way. That is the last root to see the input as the target, so the app's handlers below
 * it run first.
 *
 * This outlives the effect that starts it, which can start again while an event is on its way, as
 * when a handler hides and shows the editor in an `<Activity>`: a listener that is removed and
 * added again misses the event that its node is handling.
 */
const createClipboardRouter = () => {
  // None while the editor is hidden or gone.
  let input: HTMLElement | null = null
  let onClipboard: (event: ClipboardEvent) => void
  // The root of each event that can still be on its way. There can be more than one, as a handler
  // can send an event while it handles another.
  const routes = new Map<Event, Node>()
  const listening = new Set<Node>()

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
  const listenOn = (root: Node): void => {
    if (!listening.has(root)) {
      listening.add(root)
      for (const type of CLIPBOARD) {
        root.addEventListener(type, handleClipboard)
      }
    }
  }
  /** Listens on the input's document, its root and the root of each event, and on nothing else. */
  const follow = (): void => {
    const roots = new Set(routes.values())
    if (input) {
      roots.add(input.ownerDocument).add(input.getRootNode())
    }
    for (const root of roots) {
      listenOn(root)
    }
    for (const root of listening) {
      if (!roots.has(root)) {
        listening.delete(root)
        for (const type of CLIPBOARD) {
          root.removeEventListener(type, handleClipboard)
        }
      }
    }
  }
  const route = (event: Event): void => {
    if (routes.size === 0) {
      // By the next task all of these events are over, also those that a handler stopped.
      setTimeout(() => {
        routes.clear()
        follow()
      })
    }
    const root = startRoot(event)
    routes.set(event, root)
    listenOn(root)
  }

  const start = (element: HTMLElement, handler: typeof onClipboard) => {
    input = element
    onClipboard = handler
    // The cleanup leaves these on the element, which takes them along when it goes. Without them,
    // an event that starts the effect again in an earlier listener on the element has no route.
    for (const type of CLIPBOARD) {
      element.addEventListener(type, route, true)
    }
    follow()
    return () => {
      input = null
      follow()
    }
  }
  return { follow, start }
}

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
  const [clipboard] = useState(createClipboardRouter)

  // This does not start again when the input moves to another document, as a handler can move it
  // there and render while an event is on its way.
  useLayoutEffect(
    () => (input ? clipboard.start(input, onClipboard) : undefined),
    [clipboard, input, onClipboard]
  )

  useLayoutEffect(() => {
    if (!input || !ownerDocument) {
      return undefined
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
    // The clipboard's listeners move to this document too.
    clipboard.follow()
    return () => {
      listen('removeEventListener')
    }
  }, [clipboard, input, ownerDocument, onBeforeInput, onSelectionChange])
}

import React, { useEffect, useInsertionEffect, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'
import { listen } from './utils/listen'
import { isFocused } from './utils/shadowRoot'

interface UseMentionsDocumentEventsArgs {
  input: HTMLElement | null
  inputRef?: RefObject<HTMLElement | null>
  onBeforeInput: (event: Event) => void
  onClipboard: (event: ClipboardEvent) => void
  onSelectionChange: () => void
}

const CLIPBOARD = ['copy', 'cut', 'paste']

// The browser's own answers, also for a node of another window: a form's field or a page's form
// named `nodeType` stands in for the property, and an app can give a node any property or tag.
const typeOf = (node: Node): unknown => Reflect.get(Node.prototype, 'nodeType', node)

/**
 * The root that the input was in when the event started, read from the way that the event takes:
 * the first shadow root that it leaves for its host, past any that it entered through a slot, or
 * else the document or the top of a detached tree. Of the nodes on the way, only the slot is asked
 * for its place, as a form's fields can stand in for the form's own properties. A node that a
 * listener moves into or out of a slot's fallback content before this reads as the other.
 */
const startRoot = (event: Event): Node => {
  const path = event.composedPath() as Node[]
  let depth = 0
  let [last] = path
  for (const node of path) {
    const type = typeOf(node)
    // A document, which leaves out the window after it: that is not a node. Or a shadow root, or
    // the fragment at the top of a detached tree.
    if (type === 9 || (type === 11 && !depth--)) {
      return node
    }
    if (
      type === 1 &&
      Reflect.get(Element.prototype, 'localName', node) === 'slot' &&
      !Node.prototype.contains.call(node, last)
    ) {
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
  // Kept while the editor is hidden, until it unmounts or gets another input.
  let input: HTMLElement | null = null
  // None while the editor is hidden or gone.
  let onClipboard: ((event: ClipboardEvent) => void) | null = null
  // What stops the listeners on the input.
  let stops: Array<() => void> = []
  // The root of each event that can still be on its way. There can be more than one, as a handler
  // can send an event while it handles another.
  const routes = new Map<Event, Node>()
  // Each root that has the listeners, with what stops them.
  const listening = new Map<Node, () => void>()
  // Task scheduled to drop routes and roots that only in-flight events needed.
  let timer: ReturnType<typeof setTimeout> | null = null

  const handleClipboard = (event: Event): void => {
    if (
      onClipboard &&
      event.target === input &&
      // There is no route for an event that a handler past the input first shows the editor on.
      (routes.get(event) ?? startRoot(event)) === event.currentTarget &&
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
      listening.set(root, listen(root, CLIPBOARD, handleClipboard))
    }
  }
  /**
   * Listens on the root of each event and, unless the editor is hidden, on the input's document
   * and its root, and on nothing else.
   */
  const follow = (): void => {
    const roots = new Set(routes.values())
    if (input && onClipboard) {
      roots.add(input.ownerDocument).add(input.getRootNode())
    }
    for (const root of roots) {
      listenOn(root)
    }
    for (const [root, stop] of listening) {
      if (!roots.has(root)) {
        stop()
        listening.delete(root)
      }
    }
  }
  const route = (event: Event): void => {
    if (timer === null) {
      // By the next task all of these events are over, also those that a handler stopped.
      timer = setTimeout(() => {
        timer = null
        routes.clear()
        follow()
      })
    }
    const root = startRoot(event)
    routes.set(event, root)
    listenOn(root)
  }
  // Only the event that an earlier listener on the input first shows the editor on: that one is
  // past `route`, which hears all of the later ones.
  const routeMissed = (event: Event): void => {
    if (!routes.has(event)) {
      route(event)
    }
  }

  /** Leaves the input, its pending routes and timer, and (unless swapping inputs) its roots. */
  const release = (leaveRoots = true): void => {
    for (const stop of stops) {
      stop()
    }
    stops = []
    input = null
    routes.clear()
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (leaveRoots) {
      follow()
    }
  }
  const start = (element: HTMLElement, handler: typeof onClipboard) => {
    if (element !== input) {
      release(false)
      input = element
      stops = [listen(element, CLIPBOARD, route, true), listen(element, CLIPBOARD, routeMissed)]
    }
    onClipboard = handler
    follow()
    // The input keeps its listeners. Without them, an event that starts the effect again in an
    // earlier listener on the input has a route only after the app's other listeners there.
    return () => {
      onClipboard = null
      follow()
    }
  }
  return { follow, release, start }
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
  inputRef,
  onBeforeInput,
  onClipboard,
  onSelectionChange,
}: UseMentionsDocumentEventsArgs): void => {
  // An input that moves to another document, such as an iframe's, stays the same element.
  const ownerDocument = input?.ownerDocument
  const [clipboard] = useState(createClipboardRouter)

  // React 19.2+ runs insertion cleanups when a hidden `<Activity>` or `<Suspense>` unmounts, and
  // not when `<Activity>` hides it. React 19.0/19.1 has no `<Activity>` and skips insertion
  // cleanups on suspended unmounts, where passive cleanups still run.
  useInsertionEffect(() => clipboard.release, [clipboard])
  useEffect(() => {
    const activity: unknown = Reflect.get(React, 'Activity')
    return activity === undefined ? clipboard.release : undefined
  }, [clipboard])

  // This does not start again when the input moves to another document, as a handler can move it
  // there and render while an event is on its way.
  useLayoutEffect(() => {
    if (input) {
      return clipboard.start(input, onClipboard)
    }
    // Release a retired input when it clears to null, except during the first commit of an
    // `<Activity>` reveal where the ref has already reattached before state catches up.
    if (!inputRef?.current) {
      clipboard.release()
    }
    return undefined
  }, [clipboard, input, inputRef, onClipboard])

  useLayoutEffect(() => {
    if (!input || !ownerDocument) {
      return undefined
    }

    // What the document sees of the input: the input, or the host of the outermost closed shadow
    // root around it. An open root hides nothing.
    const seenFrom = (node: Node = input, shown = node): Node => {
      const root = node.getRootNode()
      // Only a shadow root has another root around it.
      if (root === node.getRootNode({ composed: true })) {
        return shown
      }
      const { host, mode } = root as ShadowRoot
      return seenFrom(host, mode === 'closed' ? host : shown)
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
    const stops = [
      listen(ownerDocument, ['beforeinput'], captureEarly, true),
      listen(input, ['beforeinput'], onBeforeInput, true),
      listen(input, ['selectionchange'], onSelectionChange),
      listen(ownerDocument, ['selectionchange'], handleSelectionChange),
    ]
    // The clipboard's listeners move to this document too.
    clipboard.follow()
    return () => {
      for (const stop of stops) {
        stop()
      }
    }
  }, [clipboard, input, ownerDocument, onBeforeInput, onSelectionChange])
}

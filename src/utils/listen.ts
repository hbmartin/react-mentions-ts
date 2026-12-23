/**
 * Listens on a node, and returns what stops it. These are the browser's own methods, as a form can
 * stand in for them: `document.addEventListener` is the page's form with that name, and a form's
 * is its field with that name. They are read from `Node`, which comes from the same DOM as the node:
 * with jsdom, the global `EventTarget` can still be Node.js's own, which refuses the node.
 */
export const listen = (
  node: Node,
  types: readonly string[],
  listener: (event: Event) => void,
  capture = false
): (() => void) => {
  const each = (method: 'addEventListener' | 'removeEventListener'): void => {
    for (const type of types) {
      Node.prototype[method].call(node, type, listener, capture)
    }
  }
  each('addEventListener')
  return () => {
    each('removeEventListener')
  }
}

/**
 * Listens on an event target, and returns what stops it. These are the browser's own methods, as a
 * form can stand in for them: `document.addEventListener` is the page's form with that name, and a
 * form's is its field with that name.
 */
export const listen = (
  target: EventTarget,
  types: readonly string[],
  listener: (event: Event) => void,
  capture = false
): (() => void) => {
  const each = (method: 'addEventListener' | 'removeEventListener'): void => {
    for (const type of types) {
      EventTarget.prototype[method].call(target, type, listener, capture)
    }
  }
  each('addEventListener')
  return () => {
    each('removeEventListener')
  }
}

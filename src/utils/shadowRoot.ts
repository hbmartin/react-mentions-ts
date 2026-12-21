// `document` sees a shadow root's host in place of what is inside it, both as its active
// element and as the target of the events that leave the root.

/** Whether the element has focus, also inside a shadow root. */
export const isFocused = (element: Element): boolean =>
  (element.getRootNode() as Node & Partial<DocumentOrShadowRoot>).activeElement === element

/** Whether the event started at the element, also inside an open shadow root. */
export const startedAt = (event: Event, element: Element | null): boolean =>
  event.composedPath()[0] === element

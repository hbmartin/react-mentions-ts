/**
 * Whether the element has focus, also inside a shadow root, where the document's active element
 * is the root's host.
 */
export const isFocused = (element: Element): boolean =>
  (element.getRootNode() as Node & Partial<DocumentOrShadowRoot>).activeElement === element

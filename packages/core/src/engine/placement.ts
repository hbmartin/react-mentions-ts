import type { SuggestionsPosition } from '../types'

// Geometry is in viewport CSS pixels until the final conversion into the list's
// containing block. A portal can have a different scale from the editor.
export interface Measurement {
  left: number
  bottom: number
  /** Scaled CSS margins that the browser adds to `position.left` and `position.top`. */
  marginLeft: number
  marginTop: number
  caretHeight: number
  listHeight: number
  desiredWidth: number
  /** The list's own CSS width limits, which win over the width it is given here. */
  minWidth: number
  maxWidth: number
  viewportHeight: number
  viewportWidth: number
  containerWidth: number
  portal: boolean
  pinned: boolean
  placement: 'auto' | 'above' | 'below'
  target: { x: number; y: number; scaleX: number; scaleY: number }
}

export function place(measurement: Measurement): SuggestionsPosition {
  const {
    left,
    bottom,
    marginLeft,
    marginTop,
    listHeight,
    caretHeight,
    desiredWidth,
    viewportWidth,
    containerWidth,
    portal,
    pinned,
    target,
  } = measurement
  const above = bottom - listHeight - caretHeight
  const flip =
    measurement.placement === 'above' ||
    (measurement.placement === 'auto' &&
      bottom + listHeight > measurement.viewportHeight &&
      above > 0)
  const y = flip ? (portal ? Math.max(0, above) : above) : bottom
  const width = Math.min(desiredWidth, portal ? viewportWidth : containerWidth)
  // How wide the list is on screen, which is what has to stay in view.
  const rendered = Math.max(Math.min(width, measurement.maxWidth), measurement.minWidth)
  const position: SuggestionsPosition = {
    width: width / target.scaleX,
    top: (y - marginTop - target.y) / target.scaleY,
  }
  // Inside its container, a list that would pass the edge ends at it instead.
  const edge = target.x + containerWidth
  const flush = !portal && !pinned && left + rendered > edge
  const start = flush ? edge - rendered : left
  let inView = start
  if (portal || rendered > containerWidth) {
    // A portaled list is kept in the viewport. So is a list wider than its container, which no
    // place in the container fits. A list wider than the viewport keeps its start in view.
    inView = Math.max(0, Math.min(viewportWidth - rendered, start))
  } else if (pinned) {
    // A pinned list that fits its container moves left only by what it is wider than its
    // control, and only within the container: past that, a panel that scrolls could cut off its
    // start. A list as wide as its control stays at it, also where both run past the viewport.
    const end = Math.max(viewportWidth, left + desiredWidth)
    inView = Math.min(left, Math.max(0, target.x, end - rendered))
  }
  if (portal) {
    position.position = 'fixed'
  }
  if (flush && inView === start) {
    position.right = 0
  } else {
    position.left = (inView - marginLeft - target.x) / target.scaleX
  }
  return position
}

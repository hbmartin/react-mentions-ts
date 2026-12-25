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
  /** The list's own CSS minimum width, which wins over the width it is given here. */
  minWidth: number
  viewportHeight: number
  viewportWidth: number
  containerWidth: number
  portal: boolean
  pinned: boolean
  placement: 'auto' | 'above' | 'below'
  target: { x: number; y: number; scaleX: number; scaleY: number }
}

export function place(measurement: Measurement): SuggestionsPosition {
  const { left, bottom, marginLeft, marginTop, listHeight, caretHeight, portal, target } =
    measurement
  const above = bottom - listHeight - caretHeight
  const flip =
    measurement.placement === 'above' ||
    (measurement.placement === 'auto' &&
      bottom + listHeight > measurement.viewportHeight &&
      above > 0)
  const y = flip ? (portal ? Math.max(0, above) : above) : bottom
  const width = Math.min(
    measurement.desiredWidth,
    portal ? measurement.viewportWidth : measurement.containerWidth
  )
  // How wide the list is on screen, which is what has to stay in view.
  const rendered = Math.max(width, measurement.minWidth)
  const position: SuggestionsPosition = {
    width: width / target.scaleX,
    top: (y - marginTop - target.y) / target.scaleY,
  }
  // Inside its container, a list that would pass the edge ends at it instead.
  const edge = target.x + measurement.containerWidth
  const flush = !portal && !measurement.pinned && left + rendered > edge
  const start = flush ? edge - rendered : left
  // A portaled list is kept in the viewport. So is a list wider than its container, which no
  // place in the container fits, or a pinned inline list that passes the viewport. A list wider
  // than the viewport keeps its start in view.
  const inView =
    portal ||
    rendered > measurement.containerWidth ||
    (measurement.pinned &&
      measurement.viewportWidth > 0 &&
      left + rendered > measurement.viewportWidth)
      ? Math.max(0, Math.min(measurement.viewportWidth - rendered, start))
      : start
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

import type { SuggestionsPosition } from '../types'

// Geometry is in viewport CSS pixels until the final conversion into the list's
// containing block. A portal can have a different scale from the editor.
export interface Measurement {
  left: number
  bottom: number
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
  const { left, bottom, listHeight, caretHeight, portal, target } = measurement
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
    top: (y - target.y) / target.scaleY,
  }
  if (portal) {
    position.position = 'fixed'
  }
  // No place in the container fits a list wider than it, so that list is kept in the viewport
  // as a portaled one is. A list wider than the viewport keeps its start in view.
  if (portal || rendered > measurement.containerWidth) {
    position.left =
      (Math.max(0, Math.min(measurement.viewportWidth - rendered, left)) - target.x) / target.scaleX
  } else if (!measurement.pinned && left + rendered > target.x + measurement.containerWidth) {
    position.right = 0
  } else {
    position.left = (left - target.x) / target.scaleX
  }
  return position
}

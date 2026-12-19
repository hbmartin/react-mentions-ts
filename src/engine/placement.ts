import type { SuggestionsPosition } from '../types'

// Geometry is in viewport CSS pixels until the final conversion into the list's
// containing block. A portal can have a different scale from the editor.
export interface Measurement {
  left: number
  bottom: number
  caretHeight: number
  listHeight: number
  desiredWidth: number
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
  const position: SuggestionsPosition = {
    width: width / target.scaleX,
    top: (y - target.y) / target.scaleY,
  }
  if (portal) {
    position.position = 'fixed'
    position.left =
      (Math.min(measurement.viewportWidth - width, Math.max(0, left)) - target.x) / target.scaleX
  } else if (!measurement.pinned && left + width > target.x + measurement.containerWidth) {
    position.right = 0
  } else {
    position.left = (left - target.x) / target.scaleX
  }
  return position
}

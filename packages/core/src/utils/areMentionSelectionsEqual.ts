import type { MentionSelection } from '../types'
export const areMentionSelectionsEqual = (
  left: readonly MentionSelection[],
  right: readonly MentionSelection[]
) =>
  left.length === right.length &&
  left.every((item, index) => {
    const next = right[index]
    return (
      item.kind === next.kind &&
      item.id === next.id &&
      item.selection === next.selection &&
      item.display === next.display &&
      item.editing === next.editing &&
      item.stored.start === next.stored.start &&
      item.stored.end === next.stored.end &&
      item.plain.start === next.plain.start &&
      item.plain.end === next.plain.end
    )
  })

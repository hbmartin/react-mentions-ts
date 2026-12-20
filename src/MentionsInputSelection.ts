import type { MentionSelection, MentionSelectionState } from './types'
import type { Occurrence } from './engine/document'
import { mentionFor } from './engine/adapter'
export const getMentionSelectionKey = (childIndex: number, plainTextIndex: number): string =>
  `${childIndex}:${plainTextIndex}`

const getCollapsedMentionSelectionState = (
  cursor: number,
  mentionStart: number,
  mentionEnd: number
): MentionSelectionState | null => {
  if (cursor > mentionStart && cursor < mentionEnd) {
    return 'inside'
  }

  if (cursor === mentionStart || cursor === mentionEnd) {
    return 'boundary'
  }

  return null
}

const getRangeMentionSelectionState = (
  start: number,
  end: number,
  mentionStart: number,
  mentionEnd: number
): MentionSelectionState | null => {
  if (start >= mentionEnd || end <= mentionStart) {
    return null
  }

  return start <= mentionStart && end >= mentionEnd ? 'full' : 'partial'
}

export const computeMentionSelectionDetails = (
  mentions: readonly Occurrence[],
  selectionStart: number | null,
  selectionEnd: number | null
): { selections: MentionSelection[]; selectionMap: Record<string, MentionSelectionState> } => {
  if (selectionStart === null || selectionEnd === null || mentions.length === 0) {
    return { selections: [], selectionMap: {} }
  }

  const start = Math.min(selectionStart, selectionEnd)
  const end = Math.max(selectionStart, selectionEnd)
  const isCollapsed = start === end
  const selections: MentionSelection[] = []
  const selectionMap: Record<string, MentionSelectionState> = {}

  for (const mention of mentions) {
    const mentionStart = mention.plain.start
    const mentionEnd = mentionStart + mention.display.length
    const selectionState = isCollapsed
      ? getCollapsedMentionSelectionState(start, mentionStart, mentionEnd)
      : getRangeMentionSelectionState(start, end, mentionStart, mentionEnd)

    if (selectionState === null) {
      continue
    }

    selections.push({ ...mentionFor(mention), selection: selectionState })
    selectionMap[getMentionSelectionKey(mention.childIndex, mention.plain.start)] = selectionState
  }

  return { selections, selectionMap }
}

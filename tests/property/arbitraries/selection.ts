import type { MentionSelectionState } from '../../../src/types'
import type { ExpectedMention } from './value'

/**
 * The selection state the contract gives a mention (README "Caret-Driven
 * Styling Hooks", types.ts MentionSelectionState), or null when the selection
 * does not reach it. `start` must not be after `end`.
 */
export const mentionSelectionState = (
  mention: ExpectedMention,
  start: number,
  end: number
): MentionSelectionState | null => {
  const mentionStart = mention.plainTextIndex
  const mentionEnd = mention.plainTextIndex + mention.display.length
  if (start === end) {
    if (mentionStart < start && start < mentionEnd) {
      return 'inside'
    }
    return start === mentionStart || start === mentionEnd ? 'boundary' : null
  }
  if (end <= mentionStart || start >= mentionEnd) {
    return null
  }
  return start <= mentionStart && mentionEnd <= end ? 'full' : 'partial'
}

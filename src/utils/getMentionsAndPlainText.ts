import type { MentionChildConfig, MentionOccurrence } from '../types'
import isStoredAsShown from './isStoredAsShown'
import iterateMentionsMarkup from './iterateMentionsMarkup'

const getMentionsAndPlainText = <Extra extends Record<string, unknown> = Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): {
  mentions: MentionOccurrence<Extra>[]
  plainText: string
  idValue: string
  /** The `index` of each mention stored exactly as it is shown, such as a plain-text `@alice` */
  storedAsShown: Set<number>
} => {
  const mentions: MentionOccurrence<Extra>[] = []
  const storedAsShown = new Set<number>()
  let plainText = ''
  let idValue = ''

  iterateMentionsMarkup(
    value,
    config,
    (markup, index, plainTextIndex, id, display, childIndex, _lastMentionEndIndex) => {
      if (isStoredAsShown(markup, display)) {
        storedAsShown.add(index)
      }
      mentions.push({
        id,
        display,
        childIndex,
        index,
        plainTextIndex,
      })
      plainText += display
      idValue += id
    },
    (text) => {
      plainText += text
      idValue += text
    }
  )

  return { mentions, plainText, idValue, storedAsShown }
}

export default getMentionsAndPlainText

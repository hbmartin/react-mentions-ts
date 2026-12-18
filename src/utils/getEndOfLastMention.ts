import type { MentionChildConfig } from '../types'
import isStoredAsShown from './isStoredAsShown'
import iterateMentionsMarkup from './iterateMentionsMarkup'

/**
 * Where the text a suggestion query may read begins: the plain-text end of the last mention,
 * not counting mentions stored as shown, which a query may read through.
 */
const getEndOfLastMention = <Extra extends Record<string, unknown> = Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): number => {
  let end = 0
  iterateMentionsMarkup(value, config, (markup, _index, plainTextIndex, _id, display) => {
    if (!isStoredAsShown(markup, display)) {
      end = plainTextIndex + display.length
    }
  })
  return end
}

export default getEndOfLastMention

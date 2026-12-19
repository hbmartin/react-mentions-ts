import type {
  MentionChildConfig,
  MentionIdentifier,
  MentionOccurrence,
  MentionSelectionChangeEvent,
} from './types'
import { getMentionsAndPlainText } from './utils'

import type { Document } from './engine/document'
export type MentionValueSnapshot<Extra extends Record<string, unknown> = Record<string, unknown>> =
  Document<Extra>

export const deriveMentionValueSnapshot = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): MentionValueSnapshot<Extra> => getMentionsAndPlainText<Extra>(value, config)

/**
 * The mention stored as shown that has `plainTextPosition` strictly inside it, such as the
 * caret in `@al|ice`, if there is one.
 */
export const findStoredAsShownMentionAround = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>,
  plainTextPosition: number
): MentionOccurrence<Extra> | undefined =>
  snapshot.storedAsShown.size === 0
    ? undefined
    : snapshot.mentions.find(
        (mention) =>
          snapshot.storedAsShown.has(mention.index) &&
          mention.plainTextIndex < plainTextPosition &&
          plainTextPosition < mention.plainTextIndex + mention.display.length
      )

export const createMentionSelectionContext = <Extra extends Record<string, unknown>>(
  value: string,
  snapshot: MentionValueSnapshot<Extra>,
  mentionIds: MentionIdentifier[]
): MentionSelectionChangeEvent<Extra> => ({
  value,
  plainTextValue: snapshot.plainText,
  idValue: snapshot.idValue,
  mentions: snapshot.mentions,
  mentionIds,
  mentionId: mentionIds.length === 1 ? mentionIds[0] : undefined,
})

import type {
  MentionChildConfig,
  MentionIdentifier,
  MentionOccurrence,
  MentionSelectionChangeEvent,
  QueryInfo,
} from './types'
import { getMentionsAndPlainText } from './utils'

export interface MentionValueSnapshot<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> {
  mentions: MentionOccurrence<Extra>[]
  plainText: string
  idValue: string
  /** The `index` of each mention stored exactly as it is shown; these are edited as text. */
  storedAsShown: ReadonlySet<number>
}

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

/**
 * The mention stored as shown that a pick for `queryInfo` replaces whole: the child's own
 * mention, its query starting where the mention starts and ending inside it (`@al|ice`).
 */
export const findReplacedMention = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>,
  { childIndex, querySequenceStart, querySequenceEnd }: QueryInfo
): MentionOccurrence<Extra> | undefined => {
  const mention = findStoredAsShownMentionAround(snapshot, querySequenceEnd)
  return mention?.childIndex === childIndex && mention.plainTextIndex === querySequenceStart
    ? mention
    : undefined
}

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

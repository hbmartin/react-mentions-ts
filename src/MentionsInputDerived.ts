import type {
  MentionChildConfig,
  MentionIdentifier,
  MentionOccurrence,
  MentionSelectionChangeEvent,
  QueryInfo,
} from './types'
import { getMentionsAndPlainText, iterateMentionsMarkup } from './utils'
import type { AtomicRanges } from './utils/controlText'
import { holdsHiddenLineBreaks, toTextRange } from './utils/controlText'
import isStoredAsShown from './utils/isStoredAsShown'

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

/** Where the mentions edited as a whole are in the plain text: all but those stored as shown. */
export const getAtomicRanges = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>
): AtomicRanges =>
  snapshot.mentions
    .filter((mention) => !snapshot.storedAsShown.has(mention.index))
    .map((mention) => [mention.plainTextIndex, mention.plainTextIndex + mention.display.length])

/**
 * A selection in the control, in the plain text's own offsets. Where the control holds some
 * line breaks of it otherwise, a selection end that shows at a mention's edge is at that
 * edge, not inside it.
 */
export const toPlainTextSelection = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>,
  selectionStart: number | null,
  selectionEnd: number | null,
  singleLine: boolean
): [number | null, number | null] =>
  holdsHiddenLineBreaks(snapshot.plainText, singleLine)
    ? toTextRange(
        snapshot.plainText,
        selectionStart,
        selectionEnd,
        singleLine,
        getAtomicRanges(snapshot)
      )
    : [selectionStart, selectionEnd]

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

/**
 * What a pick inserted at `start` of `value` reads as: the id of the mention of `childIndex`
 * whose stored text lies entirely inside `[start, mentionEnd)`, if any rather than one running
 * into the text after it, and where the caret goes after everything inserted up to
 * `insertEnd` (a serializer's suffix, the appended space). That is the plain-text index at
 * `insertEnd`; inside a mention stored as shown, which maps one to one, the same; inside any
 * other mention, its end.
 */
export const readInsertedMention = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  childIndex: number,
  start: number,
  mentionEnd: number,
  insertEnd: number
): { id: string; caret: number } | undefined => {
  let id: string | undefined
  let caret: number | undefined
  iterateMentionsMarkup(
    value,
    config,
    (markup, index, plainTextIndex, mentionId, display, mentionChildIndex) => {
      if (
        id === undefined &&
        mentionChildIndex === childIndex &&
        index >= start &&
        index + markup.length <= mentionEnd
      ) {
        id = mentionId
      }
      if (caret === undefined && index < insertEnd && insertEnd <= index + markup.length) {
        caret =
          plainTextIndex + (isStoredAsShown(markup, display) ? insertEnd - index : display.length)
      }
    },
    (text, index, plainTextIndex) => {
      if (caret === undefined && index <= insertEnd && insertEnd <= index + text.length) {
        caret = plainTextIndex + insertEnd - index
      }
    }
  )
  return id === undefined || caret === undefined ? undefined : { id, caret }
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

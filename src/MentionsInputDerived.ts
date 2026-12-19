import type {
  MentionChildConfig,
  MentionIdentifier,
  MentionOccurrence,
  MentionSelectionChangeEvent,
  QueryInfo,
} from './types'
import { getMentionsAndPlainText } from './utils'
import type { AtomicRanges } from './utils/controlText'
import { holdsHiddenLineBreaks, toTextOffset } from './utils/controlText'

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

/** Where the mentions edited as a whole are in the plain text: all but those stored as shown. */
export const getAtomicRanges = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>
): AtomicRanges =>
  snapshot.mentions
    .filter((mention) => !snapshot.storedAsShown.has(mention.index))
    .map((mention) => [mention.plainTextIndex, mention.plainTextIndex + mention.display.length])

/**
 * A caret in the control, in the plain text's own offsets: in an input, before the line breaks
 * it dropped there (`'before'`), as a query reads the text up to it, or after them. One that
 * shows at a mention's edge is at that edge.
 */
const toPlainTextOffset = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>,
  offset: number,
  singleLine: boolean,
  bias: 'before' | 'after'
): number =>
  holdsHiddenLineBreaks(snapshot.plainText, singleLine)
    ? toTextOffset(snapshot.plainText, offset, singleLine, bias, getAtomicRanges(snapshot))
    : offset

/**
 * Where a query reads the text up to for a caret in the control: each place in the plain text
 * the control shows there, from before the line breaks an input dropped to after them, for a
 * trigger that needs some of them. Each trigger reads at the first where it reads.
 */
export const getQueryCarets = <Extra extends Record<string, unknown>>(
  snapshot: MentionValueSnapshot<Extra>,
  controlCaret: number,
  singleLine: boolean
): readonly number[] => {
  const before = toPlainTextOffset(snapshot, controlCaret, singleLine, 'before')
  const after = toPlainTextOffset(snapshot, controlCaret, singleLine, 'after')
  return Array.from({ length: Math.max(0, after - before) + 1 }, (_slot, index) => before + index)
}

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

import type {
  MentionChildConfig,
  MentionIdentifier,
  MentionOccurrence,
  MentionSelectionChangeEvent,
  QueryInfo,
} from './types'
import { getMentionsAndPlainText, iterateMentionsMarkup } from './utils'
import type { AtomicRanges } from './utils/controlText'
import { holdsHiddenLineBreaks, toTextOffset, toTextRange } from './utils/controlText'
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
 * Iteratees that find the plain-text index at `markupIndex` while the value is iterated, read
 * with `get` afterwards: inside a mention stored as shown, which maps one to one, the same
 * place in it; inside any other mention, its end.
 */
const findPlainTextIndexAt = (markupIndex: number) => {
  let found: number | undefined
  return {
    markup: (
      markup: string,
      index: number,
      plainTextIndex: number,
      _id: string,
      display: string
    ): void => {
      if (found === undefined && index < markupIndex && markupIndex <= index + markup.length) {
        found =
          plainTextIndex + (isStoredAsShown(markup, display) ? markupIndex - index : display.length)
      }
    },
    text: (text: string, index: number, plainTextIndex: number): void => {
      if (found === undefined && index <= markupIndex && markupIndex <= index + text.length) {
        found = plainTextIndex + markupIndex - index
      }
    },
    // Only an empty value has no part to find it in.
    get: (): number => found ?? 0,
  }
}

/** The plain-text index at `markupIndex` of `value`, as `findPlainTextIndexAt` finds it. */
export const getPlainTextIndexAt = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  markupIndex: number
): number => {
  const finder = findPlainTextIndexAt(markupIndex)
  iterateMentionsMarkup(value, config, finder.markup, finder.text)
  return finder.get()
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

/**
 * What a pick inserted at `start` of `value` reads as: the id of the mention of `childIndex`
 * whose stored text lies entirely inside `[start, mentionEnd)`, if any rather than one running
 * into the text after it, and where the caret goes after everything inserted up to
 * `insertEnd` (a serializer's suffix, the appended space).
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
  const caret = findPlainTextIndexAt(insertEnd)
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
      caret.markup(markup, index, plainTextIndex, mentionId, display)
    },
    caret.text
  )
  return id === undefined ? undefined : { id, caret: caret.get() }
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

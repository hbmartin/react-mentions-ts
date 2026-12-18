import type { MentionSerializer } from '../types'
import createInternalRegExp from './createInternalRegExp'

// What the library's own serializers put in their ids. Traits are read from the id, so they
// survive an app wrapping a serializer as `{ ...serializer, insert }`.
const MARKUP_ID_PREFIX = '["markup",'
const PLAIN_TEXT_ID_PREFIX = '["plain-text",'

// A plain-text mention starts at the start of the text, after white space, or after an
// opening bracket or quote, as in `(@alice)`.
export const MENTION_START = String.raw`(?<=^|[\s\p{Ps}\p{Pi}"'])`

let mentionStartCheck: RegExp | undefined

// A serializer written in plain JavaScript may leave its id out.
const hasIdPrefix = (serializer: MentionSerializer, prefix: string): boolean =>
  (serializer.id as string | undefined)?.startsWith(prefix) === true

/**
 * The template a serializer writes, which tells `Mention`s that share it apart in a stored
 * value. A markup serializer with patterns has them in its id as well.
 */
export const getSerializerTemplate = (serializer: MentionSerializer): string =>
  hasIdPrefix(serializer, MARKUP_ID_PREFIX)
    ? String((JSON.parse(serializer.id) as unknown[])[1])
    : serializer.id

/** Whether a mention the serializer reads could start at `index` of `value`. */
export const canSerializerStartAt = (
  serializer: MentionSerializer,
  value: string,
  index: number
): boolean => {
  if (!hasIdPrefix(serializer, PLAIN_TEXT_ID_PREFIX)) {
    return true
  }
  mentionStartCheck ??= createInternalRegExp(MENTION_START, 'uy')
  mentionStartCheck.lastIndex = index
  return mentionStartCheck.test(value)
}

import type { MentionSerializer } from '../types'
import createInternalRegExp from './createInternalRegExp'

/** What the library's own serializers know about themselves, beyond the public interface. */
interface SerializerTraits {
  /** The template a markup serializer writes, which tells `Mention`s that share it apart. */
  readonly template?: string
  /** A plain-text mention starts only where `MENTION_START` allows. */
  readonly plainTextStart?: true
}

// Kept under a symbol: object spread copies it, so an app wrapping a serializer as
// `{ ...serializer, insert }` keeps its traits, while ids and JSON stay as the app sees them.
// A registered symbol is the same in the ESM and CommonJS builds, which an app may load both
// of; the version changes if the traits' shape does.
const TRAITS = Symbol.for('react-mentions-ts/serializer-traits@1')

type WithTraits = MentionSerializer & { readonly [TRAITS]?: SerializerTraits }

export const withSerializerTraits = (
  serializer: MentionSerializer,
  traits: SerializerTraits
): MentionSerializer => ({ ...serializer, [TRAITS]: traits }) as WithTraits

// A plain-text mention starts at the start of the text, after white space, or after an
// opening bracket or quote, as in `(@alice)`.
export const MENTION_START = String.raw`(?<=^|[\s\p{Ps}\p{Pi}"'])`

let mentionStartCheck: RegExp | undefined

/**
 * The template a serializer writes, which tells `Mention`s that share it apart in a stored
 * value. A serializer the library didn't make goes by its id.
 */
export const getSerializerTemplate = (serializer: MentionSerializer): string =>
  (serializer as WithTraits)[TRAITS]?.template ?? serializer.id

/** Whether a mention the serializer reads could start at `index` of `value`. */
export const canSerializerStartAt = (
  serializer: MentionSerializer,
  value: string,
  index: number
): boolean => {
  if ((serializer as WithTraits)[TRAITS]?.plainTextStart !== true) {
    return true
  }
  mentionStartCheck ??= createInternalRegExp(MENTION_START, 'uy')
  mentionStartCheck.lastIndex = index
  return mentionStartCheck.test(value)
}

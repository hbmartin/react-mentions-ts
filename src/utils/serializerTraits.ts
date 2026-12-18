import type { MentionSerializer } from '../types'

interface SerializerTraits {
  /**
   * What decides how the serializer reads a value. Two serializers with the same `id` can
   * differ here, as a template read with other patterns does; a change re-reads the value.
   */
  readonly identity?: string
  /** Whether a mention this serializer reads could start at `index` of `value`. */
  readonly canStartAt?: (value: string, index: number) => boolean
}

// Kept beside the serializer rather than on it, so the public serializer type stays
// `{ id, insert, findAll }`. Serializers written by apps have no traits.
const traitsBySerializer = new WeakMap<MentionSerializer, SerializerTraits>()

export const withSerializerTraits = (
  serializer: MentionSerializer,
  traits: SerializerTraits
): MentionSerializer => {
  traitsBySerializer.set(serializer, traits)
  return serializer
}

export const getSerializerIdentity = (serializer: MentionSerializer): string =>
  traitsBySerializer.get(serializer)?.identity ?? serializer.id

export const canSerializerStartAt = (
  serializer: MentionSerializer,
  value: string,
  index: number
): boolean => traitsBySerializer.get(serializer)?.canStartAt?.(value, index) ?? true

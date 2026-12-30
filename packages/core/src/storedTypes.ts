// The types of the stored text: what a mention is called, how it is written and read, and
// where it stands. Nothing here refers to React, so the `markup` entry's types don't either.

export type MentionTrigger = string | RegExp
export type MentionIdentifier = string | number

export interface MentionDefinition {
  readonly kind: string
  readonly serializer: MentionSerializer
  readonly displayTransform?: DisplayTransform
}

export interface MentionSerializerMatch {
  markup: string
  index: number
  id: string
  display?: string | null
}

export interface MentionInsertion {
  readonly markup: string
  readonly mention: { readonly start: number; readonly end: number }
  readonly expectedId: string
}
export interface MentionSerializer {
  /** Pure display before displayTransform for an inline pick. Defaults to the provider label. */
  preview?: (input: { id: MentionIdentifier; display: string }) => string
  canStart?: (value: string, index: number) => boolean
  insert: (input: { id: MentionIdentifier; display: string }) => MentionInsertion
  findAll: (value: string) => MentionSerializerMatch[]
}

export type DisplayTransform = (id: MentionIdentifier, display?: string | null) => string

export interface MentionRange {
  readonly start: number
  readonly end: number
}
export interface MentionOccurrence {
  readonly id: string
  readonly display: string
  readonly kind: string
  readonly editing: 'atomic' | 'text'
  readonly stored: MentionRange
  readonly plain: MentionRange
}

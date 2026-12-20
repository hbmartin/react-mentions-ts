import type { MentionChildConfig } from './types'
import { parse, type Document } from './engine/document'
export type MentionValueSnapshot<Extra extends Record<string, unknown> = Record<string, unknown>> =
  Document<Extra>
export const deriveMentionValueSnapshot = <Extra extends Record<string, unknown>>(
  value: string,
  config: readonly MentionChildConfig<Extra>[]
) => parse(value, config)
export const findStoredAsShownMentionAround = (snapshot: Document, point: number) =>
  snapshot.occurrences.find(
    (item) => item.editing === 'text' && item.plain.start < point && point < item.plain.end
  )

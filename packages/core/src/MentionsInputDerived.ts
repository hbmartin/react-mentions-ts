import type { MentionChildConfig } from './types'
import { parse, type Document } from './engine/document'
export type MentionValueSnapshot = Document
export const deriveMentionValueSnapshot = <Extra extends Record<string, unknown>>(
  value: string,
  config: readonly MentionChildConfig<Extra>[]
) => parse(value, config)

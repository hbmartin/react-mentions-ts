// The parts that read and write the stored text, with no import of React: for code that runs
// without it, such as a server that finds whom a saved text mentions.
export { parseMentionsMarkup } from './parseMentionsMarkup'
export type {
  MentionsTextMention,
  MentionsTextSegment,
  ParseMentionsMarkupOptions,
} from './parseMentionsMarkup'
export type {
  DisplayTransform,
  MentionDefinition,
  MentionIdentifier,
  MentionInsertion,
  MentionOccurrence,
  MentionRange,
  MentionSerializer,
  MentionSerializerMatch,
  MentionTrigger,
} from './storedTypes'
export { default as createMarkupSerializer } from './utils/createMarkupSerializer'
export { default as createPlainTextSerializer } from './utils/createPlainTextSerializer'
export { makeTriggerRegex } from './utils/makeTriggerRegex'
export { default as getSubstringIndex } from './utils/getSubstringIndex'

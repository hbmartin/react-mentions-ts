import type { MentionSerializer, MentionSerializerMatch } from '../storedTypes'
import createInternalRegExp from './createInternalRegExp'
import escapeRegex from './escapeRegex'
import { DEFAULT_TRAILING_PLACEHOLDER_PATTERN, WORD_CHARACTER_CLASS } from './markupToRegex'
import toPlaceholderGroup from './toPlaceholderGroup'

const MENTION_START = String.raw`(?<=^|[\s\p{Ps}\p{Pi}"'])`
interface PlainTextSerializerOptions {
  /**
   * What an id may contain, e.g. `/[A-Za-z0-9_]{1,25}/`. Runs in Unicode mode and must not
   * contain capturing groups or match an empty string. Defaults to a word in any script:
   * letters, combining marks, Unicode numbers (`7`, `²`, `½`), connector punctuation such as
   * `_`, and the zero-width non-joiner and joiner.
   */
  readonly idPattern?: RegExp
}

/**
 * A serializer that stores a mention as exactly what the person sees: the trigger and the
 * id, such as `@alice`, with nothing hidden around it. `findAll` reports the whole mention
 * as its display, so the input shows `@alice` without a custom `displayTransform`.
 */
const createPlainTextSerializer = (
  trigger: string,
  { idPattern }: PlainTextSerializerOptions = {}
): MentionSerializer => {
  if (trigger.length === 0) {
    throw new Error('createPlainTextSerializer needs a non-empty trigger')
  }

  const idGroup =
    idPattern === undefined
      ? `(${DEFAULT_TRAILING_PLACEHOLDER_PATTERN})`
      : toPlaceholderGroup('idPattern', idPattern)
  const source = `${MENTION_START}${escapeRegex(trigger)}${idGroup}(?!${WORD_CHARACTER_CLASS})`
  // Built eagerly, so a pattern that is invalid in Unicode mode fails where it is written.
  createInternalRegExp(source, 'u')

  const findAll: MentionSerializer['findAll'] = (value) => {
    const matches: MentionSerializerMatch[] = []

    for (const match of value.matchAll(createInternalRegExp(source, 'gu'))) {
      // A pattern that only looks around (`(?=!)`) can capture nothing; that is no id.
      if (match[1].length === 0) {
        continue
      }
      matches.push({
        markup: match[0],
        index: match.index,
        id: match[1],
        display: match[0],
      })
    }

    return matches
  }

  const format: NonNullable<MentionSerializer['preview']> = ({ id }) => `${trigger}${String(id)}`
  const insert: MentionSerializer['insert'] = (choice) => {
    const { id } = choice
    const text = format(choice)
    // Stored only if it reads back as one mention with the same id: `@john doe` would read
    // back as `john`, and with /a|a-b/ `@a-b` reads back as `a`.
    const readBack = findAll(text).at(0)
    if (readBack?.index !== 0 || readBack.markup !== text || readBack.id !== String(id)) {
      throw new TypeError(
        `createPlainTextSerializer('${trigger}') can't store the id ${JSON.stringify(String(id))}: ${JSON.stringify(text)} doesn't read back as one mention with that id.`
      )
    }
    return { markup: text, mention: { start: 0, end: text.length }, expectedId: String(id) }
  }

  // Plain text tells the input where a mention can start.
  const start = createInternalRegExp(MENTION_START, 'uy')
  const serializer: MentionSerializer = {
    insert,
    preview(this: MentionSerializer | undefined, choice) {
      // The formatter belongs to this serializer. A spread copy can
      // reuse it only while it keeps the same writer.
      return this === undefined || this === serializer || this.insert === insert
        ? format(choice)
        : choice.display
    },
    findAll,
    canStart(value, index) {
      start.lastIndex = index
      return start.test(value)
    },
  }
  return serializer
}

export default createPlainTextSerializer

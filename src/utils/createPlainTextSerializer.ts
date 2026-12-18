import type { MentionSerializer, MentionSerializerMatch } from '../types'
import createInternalRegExp from './createInternalRegExp'
import escapeRegex from './escapeRegex'
import { DEFAULT_TRAILING_PLACEHOLDER_PATTERN, WORD_CHARACTER_CLASS } from './markupToRegex'
import toPlaceholderGroup from './toPlaceholderGroup'

interface PlainTextSerializerOptions {
  /**
   * What an id may contain, e.g. `/[A-Za-z0-9_]{1,25}/`. Runs in Unicode mode and must not
   * contain capturing groups or match an empty string. Defaults to a word in any script:
   * letters, combining marks, digits and connector punctuation such as `_`.
   */
  readonly idPattern?: RegExp
}

// A mention starts at the start of the text, after white space, or after an opening
// bracket or quote, as in `(@alice)`. So `bob@example.com` and `bob+@example.com` are not
// mentions. It ends where its word does.
const MENTION_START = String.raw`(?<=^|[\s\p{Ps}\p{Pi}"'])`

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
  const wholeId = createInternalRegExp(
    `^(?:${idPattern?.source ?? DEFAULT_TRAILING_PLACEHOLDER_PATTERN})$`,
    'u'
  )
  createInternalRegExp(source, 'u')

  const insert: MentionSerializer['insert'] = ({ id }) => {
    const text = String(id)
    // An id the pattern can't read back whole would be stored as one mention and read as
    // another (`@john doe` reads back as `john`).
    if (!wholeId.test(text)) {
      throw new TypeError(
        `createPlainTextSerializer('${trigger}') can't store the id ${JSON.stringify(text)}: it doesn't match /${wholeId.source}/.`
      )
    }
    return `${trigger}${text}`
  }

  const findAll: MentionSerializer['findAll'] = (value) => {
    const matches: MentionSerializerMatch[] = []

    for (const match of value.matchAll(createInternalRegExp(source, 'gu'))) {
      matches.push({
        markup: match[0],
        index: match.index,
        id: match[1],
        display: match[0],
      })
    }

    return matches
  }

  return {
    id: JSON.stringify(['plain-text', trigger, idPattern?.source ?? null]),
    insert,
    findAll,
  }
}

export default createPlainTextSerializer

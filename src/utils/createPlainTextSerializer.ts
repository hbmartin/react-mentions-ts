import type { MentionSerializer, MentionSerializerMatch } from '../types'
import createInternalRegExp from './createInternalRegExp'
import escapeRegex from './escapeRegex'
import { DEFAULT_TRAILING_PLACEHOLDER_PATTERN } from './markupToRegex'
import toPlaceholderGroup from './toPlaceholderGroup'

interface PlainTextSerializerOptions {
  /**
   * What an id may contain, e.g. `/[A-Za-z0-9_]{1,25}/`. Runs in Unicode mode and must not
   * contain capturing groups. Defaults to letters, digits and underscores in any script.
   */
  readonly idPattern?: RegExp
}

// A trigger right after a letter, digit or underscore is part of a word (bob@example.com),
// and a mention ends where its word does.
const WORD_CHARACTER = String.raw`[\p{L}\p{N}_]`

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
  const source = `(?<!${WORD_CHARACTER})${escapeRegex(trigger)}${idGroup}(?!${WORD_CHARACTER})`
  // Validate eagerly, so a pattern that is invalid in Unicode mode fails where it is written.
  createInternalRegExp(source, 'u')

  const insert: MentionSerializer['insert'] = ({ id }) => `${trigger}${String(id)}`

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
    id: `plain-text:${trigger}:${idPattern === undefined ? '' : idPattern.source}`,
    insert,
    findAll,
  }
}

export default createPlainTextSerializer

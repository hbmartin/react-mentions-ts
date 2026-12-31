import type { MentionSerializer, MentionSerializerMatch } from '../storedTypes'
import createInternalRegExp from '../utils/createInternalRegExp'
import findPositionOfCapturingGroup from '../utils/findPositionOfCapturingGroup'
import makeMentionsMarkup from '../utils/makeMentionsMarkup'
import markupToRegex from '../utils/markupToRegex'
import PLACEHOLDERS from '../utils/placeholders'
import toPlaceholderGroup from '../utils/toPlaceholderGroup'

interface MarkupSerializerOptions {
  /**
   * What an id may contain, e.g. `/[A-Za-z0-9_]{1,25}/`. Runs in Unicode mode and must not
   * contain capturing groups. Defaults to everything up to the character that follows the
   * placeholder in the markup, or, when nothing follows it, to one word in any script: letters,
   * combining marks, Unicode numbers (`7`, `²`, `½`), connector punctuation such as `_`, and
   * the zero-width non-joiner and joiner. A placeholder that stands between an opening text
   * and a multi-character separator before the other placeholder, with distinct opening and
   * closing characters (the character right before and the one right after it, as `[` and `]`
   * in `@[__display__](__id__)` or `[[__display__]](__id__)`), may also hold those two
   * characters in pairs, one level deep, as in `Price [USD]`. It then holds no `]` that closes
   * no `[`, no `[` left open, and no pair followed by what follows the closing bracket in the
   * template (such as `(` in `](` or `](user:`).
   */
  readonly idPattern?: RegExp
  /**
   * What a display may contain; same rules and default as `idPattern`. The default takes
   * line breaks, which `.` does not: write `[\s\S]` for any character.
   */
  readonly displayPattern?: RegExp
}

interface SerializerMatcher {
  displayGroupIndex: number | null
  idGroupIndex: number
  regex: RegExp
}

const DUPLICATE_SERIALIZER_SUFFIX_PATTERN = /\|\d+$/u

interface PlaceholderGroups {
  readonly idPattern?: string
  readonly displayPattern?: string
}

const createSerializerMatcher = (
  markup: string,
  patterns: PlaceholderGroups = {}
): SerializerMatcher => {
  const hasDisplayPlaceholder = markup.includes(PLACEHOLDERS.display)

  return {
    displayGroupIndex: hasDisplayPlaceholder
      ? 1 + findPositionOfCapturingGroup(markup, 'display')
      : null,
    idGroupIndex: 1 + findPositionOfCapturingGroup(markup, 'id'),
    regex: markupToRegex(markup, patterns),
  }
}

const createLegacyDuplicateMatcher = (
  markup: string,
  patterns: PlaceholderGroups
): SerializerMatcher | null => {
  const suffixMatch = markup.match(DUPLICATE_SERIALIZER_SUFFIX_PATTERN)
  if (!suffixMatch || !markup.includes(PLACEHOLDERS.id)) {
    return null
  }

  const suffix = suffixMatch[0]
  const baseMarkup = markup.slice(0, -suffix.length)
  if (!baseMarkup.includes(PLACEHOLDERS.id)) {
    return null
  }

  // Accept legacy duplicate-trigger markup like @[Display](id|0) while keeping
  // the newer emitted format as @[Display](id)|0.
  const legacyMarkup = baseMarkup.replace(PLACEHOLDERS.id, `${PLACEHOLDERS.id}${suffix}`)

  return createSerializerMatcher(legacyMarkup, {
    idPattern: patterns.idPattern ?? '([^)]*?)',
    displayPattern: patterns.displayPattern,
  })
}

const createMarkupSerializer = (
  markup: string,
  options: MarkupSerializerOptions = {}
): MentionSerializer => {
  const patterns: PlaceholderGroups = {
    idPattern:
      options.idPattern === undefined
        ? undefined
        : toPlaceholderGroup('idPattern', options.idPattern),
    displayPattern:
      options.displayPattern === undefined
        ? undefined
        : toPlaceholderGroup('displayPattern', options.displayPattern),
  }
  const matchers = [createSerializerMatcher(markup, patterns)]
  const legacyDuplicateMatcher = createLegacyDuplicateMatcher(markup, patterns)
  if (legacyDuplicateMatcher !== null) {
    matchers.push(legacyDuplicateMatcher)
  }

  const insert: MentionSerializer['insert'] = ({ id, display }) => {
    const text = makeMentionsMarkup(markup, id, display)
    return {
      markup: text,
      mention: { start: 0, end: text.length },
      expectedId: markup.includes(PLACEHOLDERS.id) ? String(id) : display,
    }
  }

  const findAll: MentionSerializer['findAll'] = (value) => {
    const matches: MentionSerializerMatch[] = []
    const seenMatches = new Set<string>()

    for (const { displayGroupIndex, idGroupIndex, regex } of matchers) {
      // matchAll steps past an empty match instead of finding it again forever.
      for (const match of value.matchAll(createInternalRegExp(regex.source, 'gu'))) {
        const matchedMarkup = match[0]
        const idMatch = match[idGroupIndex]

        // A pattern that only looks around (`(?=\.)`) can capture nothing; that is no id.
        if (matchedMarkup.length === 0 || typeof idMatch !== 'string' || idMatch.length === 0) {
          continue
        }

        const matchKey = `${match.index}:${matchedMarkup}`
        if (seenMatches.has(matchKey)) {
          continue
        }
        seenMatches.add(matchKey)

        const displayMatch =
          displayGroupIndex === null
            ? null
            : (match[displayGroupIndex] as string | undefined | null)
        if (displayMatch === '') {
          continue
        }

        matches.push({
          markup: matchedMarkup,
          index: match.index,
          id: idMatch,
          display: displayMatch ?? null,
        })
      }
    }

    return matches.toSorted(
      (left, right) => left.index - right.index || right.markup.length - left.markup.length
    )
  }

  return { insert, findAll }
}

export default createMarkupSerializer

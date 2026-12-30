import type { MentionChildConfig } from '../types'

export const kindOf = (rule: { definition?: { kind?: string }; trigger?: string | RegExp }) =>
  rule.definition?.kind ?? String(rule.trigger ?? '@')

type MarkupIteratee = (
  match: string,
  index: number,
  plainTextIndex: number,
  id: string,
  display: string,
  childIndex: number,
  lastMentionEndIndex: number
) => void

type TextIteratee = (substring: string, index: number, substrPlainTextIndex: number) => void

const emptyFn: TextIteratee = () => {}

// Finds all occurrences of the markup in the value and calls the `markupIteratee` callback for each of them.
// The optional `textIteratee` callback is called for each plain text ranges in between these markup occurrences.
const iterateMentionsMarkup = <Extra extends Record<string, unknown> = Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  markupIteratee: MarkupIteratee,
  textIteratee: TextIteratee = emptyFn
): void => {
  const collectedMatches = config.flatMap((childConfig, childIndex) => {
    return childConfig.serializer.findAll(value).map((match) => ({
      match,
      childIndex,
    }))
  })

  // eslint-disable-next-line code-complete/enforce-meaningful-names
  collectedMatches.sort((a, b) => {
    if (a.match.index === b.match.index) {
      if (a.match.markup.length === b.match.markup.length) {
        const left = kindOf(config[a.childIndex])
        const right = kindOf(config[b.childIndex])
        if (left !== right) {
          return left < right ? -1 : 1
        }
        return a.childIndex - b.childIndex
      }
      return b.match.markup.length - a.match.markup.length
    }
    return a.match.index - b.match.index
  })

  const seen = new Set<string>()
  let start = 0
  let currentPlainTextIndex = 0

  for (const { match, childIndex } of collectedMatches) {
    if (
      !Number.isInteger(match.index) ||
      match.index < 0 ||
      match.markup.length === 0 ||
      typeof match.id !== 'string' ||
      match.id.length === 0 ||
      !value.startsWith(match.markup, match.index)
    ) {
      throw new TypeError('Serializer returned an invalid mention range or id')
    }
    const key = `${match.index}:${match.markup}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)

    if (match.index < start) {
      continue
    }

    const { displayTransform } = config[childIndex]
    const display = displayTransform(match.id, match.display ?? match.id)

    const substr = value.slice(start, match.index)
    textIteratee(substr, start, currentPlainTextIndex)
    currentPlainTextIndex += substr.length

    markupIteratee(
      match.markup,
      match.index,
      currentPlainTextIndex,
      match.id,
      display,
      childIndex,
      start
    )
    currentPlainTextIndex += display.length
    start = match.index + match.markup.length
  }

  if (start < value.length) {
    textIteratee(value.slice(Math.max(0, start)), start, currentPlainTextIndex)
  }
}

export default iterateMentionsMarkup

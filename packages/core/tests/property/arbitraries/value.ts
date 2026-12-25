import * as fc from 'fast-check'
import type { ConfigCase } from './config'
import { ID } from './markup'
import type { MarkupTemplate } from './markup'
import { startsWithWordCharacter, stringAvoiding, wordAvoiding } from './text'

export type Segment =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'mention'
      readonly childIndex: number
      readonly id: string
      /** The display stored in the markup (or the id for an id-only template). */
      readonly rawDisplay: string
      /** What the input shows: `displayTransform(id, rawDisplay)`. */
      readonly shown: string
      readonly markup: string
    }

export interface ExpectedMention {
  readonly id: string
  readonly display: string
  readonly childIndex: number
  readonly index: number
  readonly plainTextIndex: number
}

export interface ValueModel {
  readonly configCase: ConfigCase
  readonly segments: ReadonlyArray<Segment>
  readonly value: string
  readonly plain: string
  readonly mentions: ReadonlyArray<ExpectedMention>
  /** Compact form for counterexamples. */
  readonly [fc.toStringMethod]?: () => string
}

/** Fills a template in one pass, so neither value can be read as a placeholder or a pattern. */
export const fillTemplate = (markup: string, id: string, display: string): string =>
  markup.replaceAll(/__id__|__display__/g, (placeholder) => (placeholder === ID ? id : display))

export const createMentionSegment = (
  configCase: ConfigCase,
  childIndex: number,
  id: string,
  display: string
): Segment => {
  const template = configCase.templates[childIndex]
  const rawDisplay = template.hasDisplay ? display : id
  const { displayTransform } = configCase.config[childIndex]
  return {
    kind: 'mention',
    childIndex,
    id,
    rawDisplay,
    shown: displayTransform(id, rawDisplay),
    markup: fillTemplate(template.markup, id, display),
  }
}

/** Joins adjacent text segments and drops empty ones. */
export const normalizeSegments = (segments: ReadonlyArray<Segment>): Segment[] =>
  segments.reduce<Segment[]>((merged, segment) => {
    if (segment.kind === 'text') {
      if (segment.text === '') {
        return merged
      }
      const last = merged.at(-1)
      if (last?.kind === 'text') {
        merged[merged.length - 1] = { kind: 'text', text: last.text + segment.text }
        return merged
      }
    }
    merged.push(segment)
    return merged
  }, [])

export const buildValueModel = (
  configCase: ConfigCase,
  rawSegments: ReadonlyArray<Segment>
): ValueModel => {
  const segments = normalizeSegments(rawSegments)
  let value = ''
  let plain = ''
  const mentions: ExpectedMention[] = []
  for (const segment of segments) {
    if (segment.kind === 'text') {
      value += segment.text
      plain += segment.text
      continue
    }
    mentions.push({
      id: segment.id,
      display: segment.shown,
      childIndex: segment.childIndex,
      index: value.length,
      plainTextIndex: plain.length,
    })
    value += segment.markup
    plain += segment.shown
  }
  return {
    configCase,
    segments,
    value,
    plain,
    mentions,
    [fc.toStringMethod]: () =>
      `ValueModel(${configCase.label}, value=${JSON.stringify(value)}, plain=${JSON.stringify(plain)})`,
  }
}

/** Characters an id or display must avoid so the template reads it back whole. */
export const terminatorsOf = (template: MarkupTemplate): string[] =>
  [template.idTerminator, template.displayTerminator].filter((char) => char !== '')

export interface MentionContentOptions {
  /** Extra characters ids and displays must avoid. */
  readonly avoid?: ReadonlySet<string>
  readonly maxLength?: number
}

/**
 * An id or display that cannot end its placeholder early: it avoids the
 * template's literal characters and every character in `avoid`.
 */
export const mentionContent = (
  configCase: ConfigCase,
  options: MentionContentOptions = {},
  terminator = 'x'
): fc.Arbitrary<string> => {
  const avoid = new Set([...configCase.literalChars, ...(options.avoid ?? [])])
  const constraints = { minLength: 1, maxLength: options.maxLength ?? 6 }
  // v7 reads a placeholder that ends its template as one word (markupToRegex.ts).
  return terminator === '' ? wordAvoiding(avoid, constraints) : stringAvoiding(avoid, constraints)
}

/** Text that cannot form or extend markup: it avoids every template literal character. */
export const safeText = (
  configCase: ConfigCase,
  options: MentionContentOptions & { minLength?: number } = {}
): fc.Arbitrary<string> =>
  stringAvoiding(new Set([...configCase.literalChars, ...(options.avoid ?? [])]), {
    minLength: options.minLength ?? 0,
    maxLength: options.maxLength ?? 8,
  })

export const mentionSegment = (
  configCase: ConfigCase,
  options: MentionContentOptions = {}
): fc.Arbitrary<Segment> =>
  fc
    .nat({ max: configCase.config.length - 1 })
    .chain((childIndex) => {
      const template = configCase.templates[childIndex]
      return fc.record({
        childIndex: fc.constant(childIndex),
        id: fc.oneof(
          { weight: 4, arbitrary: mentionContent(configCase, options, template.idTerminator) },
          fc.nat({ max: 99_999 }).map(String)
        ),
        display: mentionContent(
          configCase,
          options,
          template.hasDisplay ? template.displayTerminator : 'x'
        ),
      })
    })
    .map(({ childIndex, id, display }) => createMentionSegment(configCase, childIndex, id, display))

/** The text a segment starts with, as it is stored. */
const storedText = (segment: Segment): string =>
  segment.kind === 'text' ? segment.text : segment.markup

/**
 * Whether a mention whose template ends in a placeholder runs into a following word, which
 * would read as part of its id or display: `:alice` then `bob` stores `:alicebob`.
 */
const extendsTrailingPlaceholder = (
  configCase: ConfigCase,
  segments: ReadonlyArray<Segment>
): boolean =>
  segments.some((segment, index) => {
    if (segment.kind !== 'mention') {
      return false
    }
    const template = configCase.templates[segment.childIndex]
    const trailing = /__(?:id|display)__$/.test(template.markup)
    const next = segments.at(index + 1)
    return trailing && next !== undefined && startsWithWordCharacter(storedText(next))
  })

export const valueModel = (
  configCase: ConfigCase,
  options: MentionContentOptions & { maxSegments?: number } = {}
): fc.Arbitrary<ValueModel> =>
  fc
    .array(
      fc.oneof(
        safeText(configCase, { ...options, minLength: 1 }).map((text): Segment => ({
          kind: 'text',
          text,
        })),
        mentionSegment(configCase, options)
      ),
      { maxLength: options.maxSegments ?? 6 }
    )
    .map((segments) => normalizeSegments(segments))
    .filter((segments) => !extendsTrailingPlaceholder(configCase, segments))
    .map((segments) => buildValueModel(configCase, segments))

import * as fc from 'fast-check'
import type { ConfigCase } from './config'
import { ID } from './markup'
import type { MarkupTemplate } from './markup'
import { stringAvoiding } from './text'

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
  options: MentionContentOptions = {}
): fc.Arbitrary<string> =>
  stringAvoiding(new Set([...configCase.literalChars, ...(options.avoid ?? [])]), {
    minLength: 1,
    maxLength: options.maxLength ?? 6,
  })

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
    .record({
      childIndex: fc.nat({ max: configCase.config.length - 1 }),
      id: fc.oneof(
        { weight: 4, arbitrary: mentionContent(configCase, options) },
        fc.nat({ max: 99_999 }).map(String)
      ),
      display: mentionContent(configCase, options),
    })
    .map(({ childIndex, id, display }) => createMentionSegment(configCase, childIndex, id, display))

export const valueModel = (
  configCase: ConfigCase,
  options: MentionContentOptions & { maxSegments?: number } = {}
): fc.Arbitrary<ValueModel> =>
  fc
    .array(
      fc.oneof(
        safeText(configCase, { ...options, minLength: 1 }).map(
          (text): Segment => ({ kind: 'text', text })
        ),
        mentionSegment(configCase, options)
      ),
      { maxLength: options.maxSegments ?? 6 }
    )
    .map((segments) => buildValueModel(configCase, segments))

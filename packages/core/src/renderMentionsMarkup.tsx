import { Fragment, type ReactNode } from 'react'
import { DEFAULT_MENTION_PROPS } from './MentionDefaultProps'
import type { MentionChildConfig, MentionDefinition, MentionOccurrence } from './types'
import createMarkupSerializer from './utils/createMarkupSerializer'
import { parse } from './engine/document'
import { mentionFor } from './engine/adapter'

export interface MentionsTextMention extends MentionOccurrence {
  index: number
  plainTextIndex: number
}
export type MentionsTextSegment =
  | { type: 'text'; text: string; index: number; plainTextIndex: number }
  | ({ type: 'mention'; markup: string } & MentionsTextMention)
export interface ParseMentionsMarkupOptions {
  definitions?: readonly MentionDefinition[]
}

function buildRenderConfig({
  definitions = [{ kind: '@', serializer: createMarkupSerializer(DEFAULT_MENTION_PROPS.markup) }],
}: ParseMentionsMarkupOptions): MentionChildConfig[] {
  if (
    new Set(definitions.map((item) => item.kind)).size !== definitions.length ||
    definitions.some((item) => item.kind.trim().length === 0)
  ) {
    throw new TypeError('Expected distinct nonempty mention kinds')
  }
  // The types require a serializer here, which a JavaScript caller can still leave out.
  const bare = definitions.find(
    (item: { serializer?: MentionDefinition['serializer'] }) => item.serializer === undefined
  )
  if (bare) {
    throw new TypeError(
      `Saved text has no trigger to take a default from, so the ${JSON.stringify(bare.kind)} definition needs a serializer`
    )
  }
  return definitions.map((definition) => ({
    definition,
    data: [],
    serializer: definition.serializer,
    displayTransform: definition.displayTransform ?? DEFAULT_MENTION_PROPS.displayTransform,
  }))
}

/**
 * Parses a stored markup value (e.g. `Hi @[Walter](walter)!`) into an ordered list of
 * text and mention segments, for rendering saved values outside of `MentionsInput`.
 */
export const parseMentionsMarkup = (
  value: string,
  options: ParseMentionsMarkupOptions = {}
): MentionsTextSegment[] => {
  const config = buildRenderConfig(options)
  return parse(value, config).spans.map((span): MentionsTextSegment => {
    const index = span.stored.start
    const plainTextIndex = span.plain.start
    const markup = value.slice(index, span.stored.end)
    if (span.type === 'text') {
      return { type: 'text', text: markup, index, plainTextIndex }
    }
    return {
      type: 'mention',
      index,
      plainTextIndex,
      markup,
      ...mentionFor(span),
    }
  })
}

export interface RenderMentionsOptions extends ParseMentionsMarkupOptions {
  /** Custom renderer for each mention; the default renders `<strong data-mention-id>` */
  renderMention?: (mention: MentionsTextMention) => ReactNode
  /** Class applied to the default mention element (ignored when `renderMention` is set) */
  mentionClassName?: string
}

/**
 * Renders a stored markup value to an array of React nodes, replacing each mention
 * with a styled element (or the result of `renderMention`).
 */
export const renderMentionsToReact = (
  value: string,
  options: RenderMentionsOptions = {}
): ReactNode[] => {
  const { renderMention, mentionClassName, ...parseOptions } = options

  const counts = new Map<string, number>()
  return parseMentionsMarkup(value, parseOptions).map((segment) => {
    if (segment.type === 'text') {
      return segment.text
    }

    const { type: _type, markup: _markup, ...mention } = segment
    const identity = JSON.stringify([segment.kind, segment.id])
    const ordinal = counts.get(identity) ?? 0
    counts.set(identity, ordinal + 1)
    const key = `${identity}-${String(ordinal)}`

    if (renderMention) {
      return <Fragment key={key}>{renderMention(mention)}</Fragment>
    }

    return (
      <strong key={key} data-mention-id={segment.id} className={mentionClassName}>
        {segment.display}
      </strong>
    )
  })
}

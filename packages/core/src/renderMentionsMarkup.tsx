import { Fragment, type ReactNode } from 'react'
import {
  parseMentionsMarkup,
  type MentionsTextMention,
  type ParseMentionsMarkupOptions,
} from './parseMentionsMarkup'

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

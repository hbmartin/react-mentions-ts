import type { ReactElement } from 'react'
import type { RenderMentionsOptions } from './renderMentionsMarkup'
import { renderMentionsToReact } from './renderMentionsMarkup'

export interface MentionsTextProps extends RenderMentionsOptions {
  /** The stored markup value produced by `MentionsInput` */
  value: string
  className?: string
}

/**
 * Displays a stored markup value with mentions highlighted — the read-only counterpart
 * to `MentionsInput` for rendering saved messages. It adds no class of its own: to keep the
 * value's line breaks, give it one that sets `white-space: pre-wrap`, or import the base
 * stylesheet, which sets it.
 */
const MentionsText = ({ value, className, ...options }: MentionsTextProps): ReactElement => (
  <span className={className} data-slot="mentions-text">
    {renderMentionsToReact(value, options)}
  </span>
)

export default MentionsText

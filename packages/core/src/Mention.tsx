import type { CSSProperties } from 'react'
import { mentionStructuralStyle, withStructuralStyle } from './structuralStyles'
import type { MentionComponentProps } from './types'

export type MentionProps<Extra extends Record<string, unknown> = Record<string, unknown>> =
  MentionComponentProps<Extra> & {
    readonly display?: string
    readonly className?: string
    readonly style?: CSSProperties
  }

export default function Mention<Extra extends Record<string, unknown> = Record<string, unknown>>({
  display,
  className,
  style,
  selectionState,
}: Readonly<MentionProps<Extra>>) {
  return (
    <span
      className={className}
      style={withStructuralStyle(mentionStructuralStyle, style)}
      data-slot="mention"
      data-mention-selection={selectionState ?? undefined}
    >
      {display}
    </span>
  )
}

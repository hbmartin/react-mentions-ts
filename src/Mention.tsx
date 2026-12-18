import type { CSSProperties } from 'react'
import { mentionStructuralStyle, withStructuralStyle } from './structuralStyles'
import cn from './utils/cn'
import type { MentionComponentProps } from './types'

export interface MentionProps<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> extends MentionComponentProps<Extra> {
  readonly display?: string
  readonly className?: string
  readonly style?: CSSProperties
}

const mentionBaseClass = 'rounded-md bg-primary/20'

export default function Mention<Extra extends Record<string, unknown> = Record<string, unknown>>({
  display,
  className,
  style,
  selectionState,
}: Readonly<MentionProps<Extra>>) {
  return (
    <span
      className={cn(mentionBaseClass, className)}
      style={withStructuralStyle(mentionStructuralStyle, style)}
      data-slot="mention"
      data-mention-selection={selectionState ?? undefined}
    >
      {display}
    </span>
  )
}

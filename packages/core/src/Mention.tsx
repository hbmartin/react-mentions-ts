import type { CSSProperties } from 'react'
import { mentionStructuralStyle, withStructuralStyle } from './structuralStyles'
import type { MentionComponentProps, SlotClassName } from './types'
import { resolveSlotClassName } from './utils/slotClassName'

export type MentionProps<Extra extends Record<string, unknown> = Record<string, unknown>> =
  MentionComponentProps<Extra> & {
    /** The id of the mention this is rendered for. The input sets it, as it does `display`. */
    readonly id?: string
    readonly display?: string
    /**
     * The class of each mention in the text: a string, or a function of the mention that
     * returns its class, such as one that marks only the ids the app knows.
     */
    readonly className?: SlotClassName<{ readonly id: string; readonly display: string }>
    readonly style?: CSSProperties
  }

export default function Mention<Extra extends Record<string, unknown> = Record<string, unknown>>({
  id = '',
  display = '',
  className,
  style,
  selectionState,
}: Readonly<MentionProps<Extra>>) {
  return (
    <span
      className={resolveSlotClassName(className, { id, display })}
      style={withStructuralStyle(mentionStructuralStyle, style)}
      data-slot="mention"
      data-mention-selection={selectionState ?? undefined}
    >
      {display}
    </span>
  )
}

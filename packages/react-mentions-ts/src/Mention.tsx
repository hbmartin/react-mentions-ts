import { use } from 'react'
import { Mention as CoreMention } from 'react-mentions-ts-core'
import type { MentionProps } from 'react-mentions-ts-core'
import { ClassMergerContext } from './classMerger'
import { mentionClassName, mergeSlotClassNames } from './defaultClassNames'

/**
 * The core `Mention` with this package's default mention classes, combined with `className`
 * by the class merger of the `MentionsInput` that renders it.
 */
export default function Mention<Extra extends Record<string, unknown> = Record<string, unknown>>(
  props: Readonly<MentionProps<Extra>>
) {
  const mergeClassNames = use(ClassMergerContext)
  const { id = '', display = '', className } = props

  return (
    <CoreMention<Extra>
      {...props}
      className={mergeSlotClassNames(
        mergeClassNames,
        mentionClassName,
        typeof className === 'function' ? className({ id, display }) : className
      )}
    />
  )
}

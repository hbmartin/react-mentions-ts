import type { ReactElement } from 'react'
import { MentionsText as CoreMentionsText } from 'react-mentions-ts-core'
import type { MentionsTextProps as CoreMentionsTextProps } from 'react-mentions-ts-core'
import { joinClassNames } from './classMerger'
import type { ClassMerger } from './classMerger'
import { mentionsTextClassName, mergeSlotClassNames } from './defaultClassNames'

export interface MentionsTextProps extends CoreMentionsTextProps {
  /**
   * Combines the default class, which keeps the value's line breaks, with `className`. By
   * default they are joined in order. Pass `twMerge` from tailwind-merge for your class to
   * win over a conflicting default.
   */
  mergeClassNames?: ClassMerger
}

/** The core `MentionsText` with this package's default class. */
const MentionsText = ({
  mergeClassNames = joinClassNames,
  className,
  ...props
}: MentionsTextProps): ReactElement => (
  <CoreMentionsText
    {...props}
    className={mergeSlotClassNames(mergeClassNames, mentionsTextClassName, className)}
  />
)

export default MentionsText

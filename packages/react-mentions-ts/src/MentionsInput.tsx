import { useMemo } from 'react'
import type { ReactElement, Ref } from 'react'
import { MentionsInput as CoreMentionsInput } from 'react-mentions-ts-core'
import type {
  MentionsInputHandle,
  MentionsInputProps as CoreMentionsInputProps,
} from 'react-mentions-ts-core'
import { ClassMergerContext, joinClassNames } from './classMerger'
import type { ClassMerger } from './classMerger'
import { buildClassNames, mergeSlotClassNames, rootClassName } from './defaultClassNames'

export interface MentionsInputProps<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> extends CoreMentionsInputProps<Extra> {
  /**
   * Combines each slot's default classes with the classes you pass, for this input and the
   * mentions it renders. By default they are joined in order, so which of two conflicting
   * Tailwind classes wins is up to your stylesheet. Pass `twMerge` from tailwind-merge for
   * your class to win. Pass the same function on every render.
   */
  mergeClassNames?: ClassMerger
}

type MentionsInputComponentProps<Extra extends Record<string, unknown>> =
  MentionsInputProps<Extra> & {
    ref?: Ref<MentionsInputHandle>
  }

/** The core `MentionsInput` with this package's default classes on every slot. */
const MentionsInput = <Extra extends Record<string, unknown> = Record<string, unknown>>({
  mergeClassNames = joinClassNames,
  className,
  classNames,
  ...props
}: MentionsInputComponentProps<Extra>): ReactElement | null => {
  const mergedRootClassName = useMemo(
    () => mergeSlotClassNames(mergeClassNames, rootClassName, className),
    [mergeClassNames, className]
  )
  const mergedClassNames = useMemo(
    () => buildClassNames(mergeClassNames, classNames),
    [mergeClassNames, classNames]
  )

  return (
    <ClassMergerContext value={mergeClassNames}>
      <CoreMentionsInput<Extra>
        {...props}
        className={mergedRootClassName}
        classNames={mergedClassNames}
      />
    </ClassMergerContext>
  )
}

export default MentionsInput

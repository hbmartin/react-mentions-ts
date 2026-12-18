import type { CSSProperties, ReactNode } from 'react'
import { cva } from 'class-variance-authority'
import type { InlineSuggestionDetails } from './MentionsInputSelectors'
import {
  inlineSuggestionStructuralStyle,
  inlineSuggestionSuffixStructuralStyle,
  inlineSuggestionTextStructuralStyle,
  visuallyHiddenStyle,
} from './structuralStyles'
import type { MentionsInputClassNames } from './types'
import { cn } from './utils'

const inlineSuggestionStyles = cva('[color:inherit] opacity-80')
const inlineSuggestionTextStyles = 'items-baseline text-muted-foreground'
const inlineSuggestionPrefixStyles = ''
const inlineSuggestionSuffixStyles = 'text-muted-foreground'

interface MentionsInputInlineSuggestionProps<Extra extends Record<string, unknown>> {
  readonly inlineSuggestion: InlineSuggestionDetails<Extra> | null
  readonly inlineSuggestionPosition: CSSProperties | null
  readonly classNames?: MentionsInputClassNames
}

interface MentionsInputInlineLiveRegionProps {
  readonly id?: string
  readonly announcement: ReactNode
}

const getSlotClassName = (
  classNames: MentionsInputClassNames | undefined,
  slot: keyof MentionsInputClassNames,
  baseClass: string
): string => cn(baseClass, classNames?.[slot])

export const MentionsInputInlineSuggestion = <Extra extends Record<string, unknown>>({
  inlineSuggestion,
  inlineSuggestionPosition,
  classNames,
}: MentionsInputInlineSuggestionProps<Extra>) => {
  if (!inlineSuggestion || !inlineSuggestionPosition) {
    return null
  }

  const wrapperClassName = getSlotClassName(
    classNames,
    'inlineSuggestion',
    inlineSuggestionStyles()
  )
  const textWrapperClassName = getSlotClassName(
    classNames,
    'inlineSuggestionText',
    inlineSuggestionTextStyles
  )
  const prefixClassName = getSlotClassName(
    classNames,
    'inlineSuggestionPrefix',
    inlineSuggestionPrefixStyles
  )
  const suffixClassName = getSlotClassName(
    classNames,
    'inlineSuggestionSuffix',
    inlineSuggestionSuffixStyles
  )

  return (
    <div
      aria-hidden="true"
      className={wrapperClassName}
      data-slot="inline-suggestion"
      // eslint-disable-next-line react-perf/jsx-no-new-object-as-prop -- the position changes with the caret, so this element re-renders with it anyway.
      style={{ ...inlineSuggestionStructuralStyle, ...inlineSuggestionPosition }}
    >
      <span
        className={textWrapperClassName}
        style={inlineSuggestionTextStructuralStyle}
        data-slot="inline-suggestion-text"
      >
        {inlineSuggestion.hiddenPrefix ? (
          <span
            className={prefixClassName}
            style={visuallyHiddenStyle}
            aria-hidden="true"
            data-slot="inline-suggestion-prefix"
          >
            {inlineSuggestion.hiddenPrefix}
          </span>
        ) : null}
        <span
          className={suffixClassName}
          style={inlineSuggestionSuffixStructuralStyle}
          data-slot="inline-suggestion-suffix"
        >
          {inlineSuggestion.visibleText}
        </span>
      </span>
    </div>
  )
}

export const MentionsInputInlineLiveRegion = ({
  id,
  announcement,
}: MentionsInputInlineLiveRegionProps) => (
  <div
    id={id}
    role="status"
    aria-live="polite"
    aria-atomic="true"
    style={visuallyHiddenStyle}
    data-slot="inline-suggestion-live-region"
  >
    {announcement}
  </div>
)

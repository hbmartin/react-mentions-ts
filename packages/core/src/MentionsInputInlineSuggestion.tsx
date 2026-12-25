import type { CSSProperties, ReactNode } from 'react'
import type { InlineSuggestionDetails } from './MentionsInputSelectors'
import {
  inlineSuggestionStructuralStyle,
  inlineSuggestionSuffixStructuralStyle,
  inlineSuggestionTextStructuralStyle,
  visuallyHiddenStyle,
} from './structuralStyles'
import type { MentionsInputClassNames } from './types'

interface MentionsInputInlineSuggestionProps<Extra extends Record<string, unknown>> {
  readonly inlineSuggestion: InlineSuggestionDetails<Extra> | null
  readonly inlineSuggestionPosition: CSSProperties | null
  readonly classNames?: MentionsInputClassNames
}

interface MentionsInputInlineLiveRegionProps {
  readonly id?: string
  readonly announcement: ReactNode
}

export const MentionsInputInlineSuggestion = <Extra extends Record<string, unknown>>({
  inlineSuggestion,
  inlineSuggestionPosition,
  classNames,
}: MentionsInputInlineSuggestionProps<Extra>) => {
  if (!inlineSuggestion || !inlineSuggestionPosition) {
    return null
  }

  return (
    <div
      aria-hidden="true"
      className={classNames?.inlineSuggestion}
      data-slot="inline-suggestion"
      // eslint-disable-next-line react-perf/jsx-no-new-object-as-prop -- the position changes with the caret, so this element re-renders with it anyway.
      style={{ ...inlineSuggestionStructuralStyle, ...inlineSuggestionPosition }}
    >
      <span
        className={classNames?.inlineSuggestionText}
        style={inlineSuggestionTextStructuralStyle}
        data-slot="inline-suggestion-text"
      >
        {inlineSuggestion.hiddenPrefix ? (
          <span
            className={classNames?.inlineSuggestionPrefix}
            style={visuallyHiddenStyle}
            aria-hidden="true"
            data-slot="inline-suggestion-prefix"
          >
            {inlineSuggestion.hiddenPrefix}
          </span>
        ) : null}
        <span
          className={classNames?.inlineSuggestionSuffix}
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

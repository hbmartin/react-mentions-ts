import React from 'react'
import type { MentionRenderSuggestion, QueryInfo, SuggestionDataItem } from './types'
import { joinClassNames } from './utils/slotClassName'
import { useEventCallback } from './utils/useEventCallback'

interface SuggestionProps<Extra extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string
  readonly focused?: boolean
  readonly focusedRef?: React.RefCallback<HTMLLIElement>
  readonly index: number
  readonly onSelect: (suggestion: SuggestionDataItem<Extra>, queryInfo: QueryInfo) => void
  readonly onMouseEnter: (index: number, event: React.MouseEvent<HTMLLIElement>) => void
  readonly queryInfo: QueryInfo
  readonly query: string
  readonly renderSuggestion?: MentionRenderSuggestion<Extra> | null
  readonly suggestion: SuggestionDataItem<Extra>
  readonly className?: string
  readonly focusedClassName?: string
  readonly displayClassName?: string
  readonly highlightClassName?: string
}

function SuggestionComponent<Extra extends Record<string, unknown> = Record<string, unknown>>({
  id,
  focused,
  focusedRef,
  index,
  onMouseEnter,
  onSelect,
  queryInfo,
  query,
  renderSuggestion,
  suggestion,
  className,
  focusedClassName,
  displayClassName,
  highlightClassName,
}: SuggestionProps<Extra>) {
  const isFocused = focused === true
  const itemClassName = joinClassNames(className, isFocused ? focusedClassName : undefined)

  // The DOM node survives same-ID refreshes. Validate the identity that
  // received the press, even when the click sees newer React props.
  const press = React.useRef<{ suggestion: typeof suggestion; queryInfo: QueryInfo } | null>(null)
  const rememberPress = useEventCallback(() => {
    press.current = { suggestion, queryInfo }
  })
  const rememberMousePress = useEventCallback(() => {
    // A compatibility mousedown follows pointerdown on modern browsers.
    if (!press.current) {
      rememberPress()
    }
  })
  const cancelPress = useEventCallback(() => {
    press.current = null
  })
  const handleClick = useEventCallback((): void => {
    const row = press.current
    cancelPress()
    if (!row || (row.queryInfo === queryInfo && row.suggestion === suggestion)) {
      onSelect(suggestion, queryInfo)
    }
  })

  const handleKeyDown = useEventCallback((event: React.KeyboardEvent<HTMLLIElement>): void => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return
    }

    event.preventDefault()
    onSelect(suggestion, queryInfo)
  })

  const handleMouseEnter = useEventCallback((event: React.MouseEvent<HTMLLIElement>): void => {
    onMouseEnter(index, event)
  })

  const getDisplay = (): string => {
    const { id: suggestionId, display } = suggestion

    if (typeof display === 'string' && display.length > 0) {
      return display
    }

    return String(suggestionId)
  }

  const renderHighlightedDisplay = (display: string): React.ReactNode => {
    const highlights = suggestion.highlights

    return highlights === undefined || highlights.length === 0 ? (
      <span className={displayClassName} data-slot="suggestion-display">
        {display}
      </span>
    ) : (
      <span
        className={displayClassName}
        data-slot="suggestion-display"
        key={`highlighted-display-${id}`}
      >
        {highlights.map((highlight, position) => (
          <React.Fragment key={`highlight-${highlight.start}-${highlight.end}`}>
            {display.slice(position > 0 ? highlights[position - 1].end : 0, highlight.start)}
            <b className={highlightClassName} data-slot="suggestion-highlight">
              {display.slice(highlight.start, highlight.end)}
            </b>
          </React.Fragment>
        ))}
        {display.slice(highlights.at(-1)?.end ?? 0)}
      </span>
    )
  }

  const renderContent = (): React.ReactNode => {
    const display = getDisplay()
    const highlightedDisplay = renderHighlightedDisplay(display)

    return renderSuggestion
      ? renderSuggestion(suggestion, query, highlightedDisplay, index, isFocused)
      : highlightedDisplay
  }

  return (
    <li
      ref={isFocused ? focusedRef : undefined}
      id={id}
      role="option"
      aria-selected={isFocused}
      className={itemClassName}
      data-slot="suggestion-item"
      data-focused={isFocused ? 'true' : undefined}
      onPointerDown={rememberPress}
      onPointerCancel={cancelPress}
      onMouseDown={rememberMousePress}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={handleMouseEnter}
    >
      {renderContent()}
    </li>
  )
}

const Suggestion = React.memo(SuggestionComponent) as typeof SuggestionComponent

export default Suggestion

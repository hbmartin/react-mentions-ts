import React from 'react'
import { cn } from './utils'
import type { MentionRenderSuggestion, QueryInfo, SuggestionDataItem } from './types'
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

const suggestionItemBase =
  'cursor-pointer select-none text-sm text-muted-foreground transition-colors hover:bg-muted data-[focused=true]:bg-primary/10 data-[focused=true]:text-primary'
const suggestionDisplayStyles = 'inline-block'
const suggestionHighlightStyles = 'font-semibold text-primary'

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
  const itemClassName = cn(suggestionItemBase, className, isFocused ? focusedClassName : undefined)
  const displayClassNameResolved = cn(suggestionDisplayStyles, displayClassName)
  const highlightClassNameResolved = cn(suggestionHighlightStyles, highlightClassName)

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
      <span className={displayClassNameResolved}>{display}</span>
    ) : (
      <span className={displayClassNameResolved} key={`highlighted-display-${id}`}>
        {highlights.map((highlight, index) => (
          <React.Fragment key={`highlight-${highlight.start}-${highlight.end}`}>
            {display.slice(index > 0 ? highlights[index - 1].end : 0, highlight.start)}
            <b className={highlightClassNameResolved}>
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

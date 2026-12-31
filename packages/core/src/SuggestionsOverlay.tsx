import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import LoadingIndicator from './LoadingIndicator'
import { visuallyHiddenStyle } from './structuralStyles'
import { DEFAULT_MENTION_PROPS } from './MentionDefaultProps'
import Suggestion from './Suggestion'
import { getSuggestionHtmlId } from './utils'
import { resolveSlotClassName } from './utils/slotClassName'
import { useEventCallback } from './utils/useEventCallback'
import type {
  MentionComponentProps,
  MentionsInputClassNames,
  QueryInfo,
  SuggestionDataItem,
} from './types'

export interface SuggestionRow<Extra extends Record<string, unknown> = Record<string, unknown>> {
  result: SuggestionDataItem<Extra>
  queryInfo: QueryInfo
}

interface SuggestionsOverlayProps<Extra extends Record<string, unknown> = Record<string, unknown>> {
  readonly id?: string
  readonly rows: SuggestionRow<Extra>[]
  readonly onFocusedOption?: (option: HTMLLIElement | null, row: SuggestionRow<Extra>) => void
  readonly a11ySuggestionsListLabel?: string
  readonly focusIndex: number
  readonly position?: 'absolute' | 'fixed'
  readonly left?: number
  readonly right?: number
  readonly top?: number
  readonly width?: number
  readonly scrollFocusedIntoView?: boolean
  readonly isLoading?: boolean
  readonly loadingContent?: React.ReactNode
  readonly isOpened: boolean
  readonly onSelect?: (suggestion: SuggestionDataItem<Extra>, queryInfo: QueryInfo) => unknown
  readonly containerRef?: (node: HTMLDivElement | null) => void
  readonly mentionChildren: React.ReactElement<MentionComponentProps<Extra>>[]
  readonly className?: string
  readonly listClassName?: string
  readonly itemClassName?: MentionsInputClassNames['suggestionItem']
  readonly focusedItemClassName?: string
  readonly displayClassName?: string
  readonly highlightClassName?: string
  readonly loadingClassName?: string
  readonly spinnerClassName?: string
  readonly spinnerElementClassName?: string
  readonly style?: CSSProperties
  readonly customSuggestionsContainer?: (node: React.ReactElement) => React.ReactElement
  readonly onMouseDown?: React.MouseEventHandler
  readonly onMouseEnter?: (index: number) => void
  readonly onLoadMore?: () => void
  readonly statusContent?: React.ReactNode
  readonly statusClassName?: MentionsInputClassNames['suggestionsStatus']
  readonly statusType?: 'empty' | 'error' | null
}

const loadMoreThresholdPx = 48

const isNearLoadMoreThreshold = (list: HTMLUListElement): boolean => {
  const remainingScrollDistance = list.scrollHeight - list.scrollTop - list.clientHeight
  return remainingScrollDistance <= loadMoreThresholdPx
}

interface MousePosition {
  readonly clientX: number
  readonly clientY: number
}

const didMousePositionChange = (
  previousPosition: MousePosition | null,
  nextPosition: MousePosition
): boolean =>
  previousPosition === null ||
  previousPosition.clientX !== nextPosition.clientX ||
  previousPosition.clientY !== nextPosition.clientY

function SuggestionsOverlay<Extra extends Record<string, unknown> = Record<string, unknown>>({
  id,
  rows,
  onFocusedOption,
  a11ySuggestionsListLabel,
  focusIndex,
  position,
  left,
  right,
  top,
  width,
  scrollFocusedIntoView = true,
  isLoading,
  loadingContent,
  isOpened,
  onSelect,
  containerRef,
  mentionChildren,
  className,
  listClassName,
  itemClassName,
  focusedItemClassName,
  displayClassName,
  highlightClassName,
  loadingClassName,
  spinnerClassName,
  spinnerElementClassName,
  style: styleProp,
  customSuggestionsContainer,
  onMouseDown,
  onMouseEnter,
  onLoadMore,
  statusContent,
  statusClassName,
  statusType,
}: SuggestionsOverlayProps<Extra>) {
  const [ulElement, setUlElement] = useState<HTMLUListElement | null>(null)
  const lastMouseEnterPosition = useRef<MousePosition | null>(null)
  const lastMousePosition = useRef<MousePosition | null>(null)
  const suppressedMouseEnterPosition = useRef<MousePosition | null>(null)
  const pendingLoadMoreRef = useRef(false)
  // Custom containers can withhold either the list or its children.
  const focusedOption = useRef<HTMLLIElement | null>(null)
  const focusedRow = rows[focusIndex]
  // Capture the row that actually mounted, even if a custom container
  // defers its children or keeps an older version of the list.
  const mountFocused = useCallback(
    (option: HTMLLIElement | null) => {
      focusedOption.current = option
      const list = option?.closest('[role="listbox"]')
      onFocusedOption?.(list && list.id === id ? option : null, focusedRow)
    },
    [focusedRow, id, onFocusedOption]
  )

  useEffect(() => {
    if (!isOpened) {
      lastMouseEnterPosition.current = null
      lastMousePosition.current = null
      suppressedMouseEnterPosition.current = null
      pendingLoadMoreRef.current = false
    }
  }, [isOpened])

  const suppressStationaryMouseEnter = useEventCallback((): void => {
    const currentMousePosition = lastMousePosition.current ?? lastMouseEnterPosition.current

    if (currentMousePosition !== null) {
      suppressedMouseEnterPosition.current = currentMousePosition
    }
  })

  useLayoutEffect(() => {
    if (!ulElement || ulElement.offsetHeight >= ulElement.scrollHeight || !scrollFocusedIntoView) {
      return
    }

    const focusedChild = focusedOption.current
    if (!focusedChild || !ulElement.contains(focusedChild)) {
      return
    }

    const { top: topContainer } = ulElement.getBoundingClientRect()
    const childRect = focusedChild.getBoundingClientRect()
    const scrollTop = ulElement.scrollTop
    const childTop = childRect.top - topContainer + scrollTop
    const childBottom = childRect.bottom - topContainer + scrollTop

    if (childTop < scrollTop) {
      suppressStationaryMouseEnter()
      ulElement.scrollTop = childTop
    } else if (childBottom > scrollTop + ulElement.offsetHeight) {
      suppressStationaryMouseEnter()
      ulElement.scrollTop = childBottom - ulElement.offsetHeight
    }
  }, [focusIndex, scrollFocusedIntoView, suppressStationaryMouseEnter, ulElement])

  const selectSuggestion = useEventCallback(
    (suggestionItem: SuggestionDataItem<Extra>, queryInfo: QueryInfo) => {
      onSelect?.(suggestionItem, queryInfo)
    }
  )

  const handleMouseEnter = useEventCallback(
    (index: number, event: React.MouseEvent<HTMLLIElement>) => {
      const nextMousePosition = { clientX: event.clientX, clientY: event.clientY }
      lastMousePosition.current = nextMousePosition

      if (
        suppressedMouseEnterPosition.current !== null &&
        !didMousePositionChange(suppressedMouseEnterPosition.current, nextMousePosition)
      ) {
        lastMouseEnterPosition.current = nextMousePosition
        return
      }

      if (!didMousePositionChange(lastMouseEnterPosition.current, nextMousePosition)) {
        return
      }

      suppressedMouseEnterPosition.current = null
      lastMouseEnterPosition.current = nextMousePosition
      onMouseEnter?.(index)
    }
  )

  const handleListMouseLeave = useEventCallback<React.MouseEventHandler<HTMLUListElement>>(() => {
    lastMouseEnterPosition.current = null
    lastMousePosition.current = null
    suppressedMouseEnterPosition.current = null
  })

  const handleListMouseMove = useEventCallback<React.MouseEventHandler<HTMLUListElement>>(
    (event) => {
      const nextMousePosition = { clientX: event.clientX, clientY: event.clientY }

      if (
        suppressedMouseEnterPosition.current !== null &&
        didMousePositionChange(suppressedMouseEnterPosition.current, nextMousePosition)
      ) {
        suppressedMouseEnterPosition.current = null
      }

      lastMousePosition.current = nextMousePosition
    }
  )

  const flushPendingLoadMore = useEventCallback(() => {
    if (isLoading === true || !pendingLoadMoreRef.current || ulElement === null) {
      return
    }

    pendingLoadMoreRef.current = false
    if (isNearLoadMoreThreshold(ulElement)) {
      onLoadMore?.()
    }
  })

  useLayoutEffect(() => {
    flushPendingLoadMore()
  }, [flushPendingLoadMore, isLoading, ulElement])

  const handleListScroll = useEventCallback<React.UIEventHandler<HTMLUListElement>>((event) => {
    const list = event.currentTarget

    if (isLoading === true) {
      if (isNearLoadMoreThreshold(list)) {
        pendingLoadMoreRef.current = true
      }
      return
    }

    if (isNearLoadMoreThreshold(list)) {
      onLoadMore?.()
    }
  })

  const renderSuggestions = (): React.ReactElement => {
    const suggestionsToRender = (
      <ul
        ref={setUlElement}
        id={id}
        role="listbox"
        aria-label={a11ySuggestionsListLabel}
        className={listClassName}
        data-slot="suggestions-list"
        onMouseDown={onMouseDown}
        onMouseLeave={handleListMouseLeave}
        onMouseMove={handleListMouseMove}
        onScroll={handleListScroll}
      >
        {rows.map(({ result: suggestionItem, queryInfo }, index) => {
          const { childIndex, query } = queryInfo
          const renderSuggestionFromChild =
            mentionChildren.at(childIndex)?.props.renderSuggestion ??
            DEFAULT_MENTION_PROPS.renderSuggestion

          return (
            <Suggestion<Extra>
              // Resolved here so the memoized row gets a string, which stays equal between renders.
              className={resolveSlotClassName(itemClassName, { focused: index === focusIndex })}
              focusedClassName={focusedItemClassName}
              displayClassName={displayClassName}
              highlightClassName={highlightClassName}
              key={JSON.stringify([
                mentionChildren.at(childIndex)?.props.definition?.kind ??
                  String(mentionChildren.at(childIndex)?.props.trigger ?? '@'),
                suggestionItem.id,
              ])}
              id={
                id === undefined ? `suggestion-${index.toString()}` : getSuggestionHtmlId(id, index)
              }
              query={query}
              queryInfo={queryInfo}
              index={index}
              renderSuggestion={renderSuggestionFromChild}
              suggestion={suggestionItem}
              focused={index === focusIndex}
              focusedRef={index === focusIndex ? mountFocused : undefined}
              onSelect={selectSuggestion}
              onMouseEnter={handleMouseEnter}
            />
          )
        })}
      </ul>
    )

    if (customSuggestionsContainer) {
      return customSuggestionsContainer(suggestionsToRender)
    }

    return suggestionsToRender
  }

  const renderLoadingIndicator = () => {
    if (isLoading !== true) {
      return null
    }

    return (
      <LoadingIndicator
        className={loadingClassName}
        spinnerClassName={spinnerClassName}
        spinnerElementClassName={spinnerElementClassName}
        onMouseDown={onMouseDown}
        content={loadingContent}
      />
    )
  }

  const renderStatus = (): React.ReactNode => {
    if (statusContent === null || statusContent === undefined) {
      return null
    }

    // Text gets the status look; an element of the app's own brings its own.
    const plainText = typeof statusContent === 'string' || typeof statusContent === 'number'
    const statusClassNameResolved = resolveSlotClassName(statusClassName, {
      type: statusType ?? 'empty',
      plainText,
    })

    return (
      <div
        className={statusClassNameResolved}
        data-slot="suggestions-status"
        data-status-type={statusType ?? undefined}
        data-plain-text={plainText ? 'true' : undefined}
        role={statusType === 'error' ? 'alert' : 'status'}
      >
        {statusContent}
      </div>
    )
  }

  if (!isOpened) {
    return null
  }

  const status = rows.length > 0 ? renderSuggestions() : renderStatus()
  // With nothing to see, only the loading message is left, for a screen reader: an empty
  // box with the list's border would show otherwise.
  const unseen = status === null && (loadingContent === null || loadingContent === false)
  // eslint-disable-next-line react-perf/jsx-no-new-object-as-prop -- overlay div is not memoized; useMemo is unnecessary for this primitive style object.
  const mergedStyle: CSSProperties = unseen
    ? visuallyHiddenStyle
    : {
        position: position ?? 'absolute',
        ...(left === undefined ? {} : { left }),
        ...(right === undefined ? {} : { right }),
        ...(top === undefined ? {} : { top }),
        ...(width === undefined ? {} : { width }),
        ...(styleProp === undefined ? {} : styleProp),
      }

  return (
    <div
      className={className}
      data-open={unseen ? undefined : 'true'}
      data-slot="suggestions"
      aria-live="polite"
      aria-relevant="additions text"
      aria-busy={isLoading === true ? 'true' : 'false'}
      ref={containerRef}
      style={mergedStyle}
    >
      {status}
      {renderLoadingIndicator()}
    </div>
  )
}
export default SuggestionsOverlay

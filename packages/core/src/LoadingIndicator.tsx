import type { MouseEventHandler, ReactNode } from 'react'
import { LOADING_SUGGESTIONS_MESSAGE } from './MentionsInputSelectors'
import { visuallyHiddenStyle } from './structuralStyles'
import { useEventCallback } from './utils/useEventCallback'

interface LoadingIndicatorProps {
  readonly className?: string
  readonly spinnerClassName?: string
  readonly spinnerElementClassName?: string
  readonly onMouseDown?: MouseEventHandler<HTMLElement>
  /** What a Mention's `renderLoading` returned: `undefined` for the dots, `null` or `false` for nothing to see. */
  readonly content?: ReactNode
}

const dotAnimationStyles = [0, 1, 2, 3, 4].map((delay) => ({
  delay,
  style: { animationDelay: `${String(delay * 0.1)}s` },
}))

function LoadingIndicator({
  className,
  spinnerClassName,
  spinnerElementClassName,
  onMouseDown,
  content,
}: LoadingIndicatorProps) {
  const handleMouseDown = useEventCallback<MouseEventHandler<HTMLButtonElement>>((event) => {
    event.preventDefault()
    onMouseDown?.(event)
  })

  // Read out whatever shows, or doesn't, that the suggestions are loading.
  const status = (
    <span style={visuallyHiddenStyle} role="status" aria-live="polite">
      {LOADING_SUGGESTIONS_MESSAGE}
    </span>
  )
  if (content === null || content === false) {
    return status
  }

  return (
    <div className={className} data-slot="loading-indicator">
      {status}
      {content === undefined ? (
        <button
          type="button"
          data-testid="loading-indicator"
          data-slot="loading-spinner"
          className={spinnerClassName}
          tabIndex={-1}
          aria-hidden="true"
          onMouseDown={handleMouseDown}
        >
          {dotAnimationStyles.map(({ delay, style }) => (
            <span
              key={delay}
              className={spinnerElementClassName}
              data-slot="loading-spinner-element"
              style={style}
              aria-hidden="true"
            />
          ))}
        </button>
      ) : (
        content
      )}
    </div>
  )
}

export default LoadingIndicator

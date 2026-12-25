import type { MouseEventHandler } from 'react'
import { visuallyHiddenStyle } from './structuralStyles'
import { useEventCallback } from './utils/useEventCallback'

interface LoadingIndicatorProps {
  readonly className?: string
  readonly spinnerClassName?: string
  readonly spinnerElementClassName?: string
  readonly onMouseDown?: MouseEventHandler<HTMLElement>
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
}: LoadingIndicatorProps) {
  const handleMouseDown = useEventCallback<MouseEventHandler<HTMLButtonElement>>((event) => {
    event.preventDefault()
    onMouseDown?.(event)
  })

  return (
    <div className={className} data-slot="loading-indicator">
      <span style={visuallyHiddenStyle} role="status" aria-live="polite">
        Loading suggestions
      </span>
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
    </div>
  )
}

export default LoadingIndicator

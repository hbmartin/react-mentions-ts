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
    <div className={className}>
      <span style={visuallyHiddenStyle} role="status" aria-live="polite">
        Loading suggestions
      </span>
      <button
        type="button"
        data-testid="loading-indicator"
        className={spinnerClassName}
        tabIndex={-1}
        aria-hidden="true"
        onMouseDown={handleMouseDown}
      >
        {dotAnimationStyles.map(({ delay, style }) => (
          <span key={delay} className={spinnerElementClassName} style={style} aria-hidden="true" />
        ))}
      </button>
    </div>
  )
}

export default LoadingIndicator

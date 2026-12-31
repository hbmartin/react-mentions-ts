import { useLayoutEffect } from 'react'
import type { InputElement } from './types'
import type { PendingViewSync } from './MentionsInputLayout'
import { useEventCallback } from './utils/useEventCallback'

export interface MeasurementBridgeProps {
  readonly container: HTMLDivElement | null
  readonly highlighter: HTMLDivElement | null
  readonly input: InputElement | null
  readonly suggestions: HTMLDivElement | null
  readonly requestViewSync: (flags: Partial<PendingViewSync>) => unknown
}

const ALL_MEASUREMENT_FLAGS: Partial<PendingViewSync> = {
  resizeTextarea: true,
  syncScroll: true,
  measureSuggestions: true,
  measureInline: true,
}

const SUGGESTIONS_ONLY_FLAGS: Partial<PendingViewSync> = {
  measureSuggestions: true,
}

const getOwnerWindow = (...elements: Array<Element | null>): Window | undefined => {
  for (const element of elements) {
    const ownerWindow = element?.ownerDocument.defaultView
    if (ownerWindow !== undefined && ownerWindow !== null) {
      return ownerWindow
    }
  }

  const globalWindow = Reflect.get(globalThis, 'window') as Window | null | undefined
  return globalWindow ?? undefined
}

const getGlobalResizeObserver = (): typeof ResizeObserver | undefined =>
  Reflect.get(globalThis, 'ResizeObserver')

const MeasurementBridge = ({
  container,
  highlighter,
  input,
  suggestions,
  requestViewSync,
}: MeasurementBridgeProps) => {
  const requestAllMeasurements = useEventCallback(() => {
    requestViewSync(ALL_MEASUREMENT_FLAGS)
  })

  const requestSuggestionsMeasurement = useEventCallback(() => {
    requestViewSync(SUGGESTIONS_ONLY_FLAGS)
  })

  const observe = useEventCallback((element: Element | null, callback: () => void) => {
    const resizeObserverConstructor =
      element?.ownerDocument.defaultView?.ResizeObserver ?? getGlobalResizeObserver()

    if (!element || resizeObserverConstructor === undefined) {
      return undefined
    }

    let current = true
    const observer = new resizeObserverConstructor(() => {
      if (current) {
        callback()
      }
    })

    observer.observe(element)

    return () => {
      current = false
      observer.disconnect()
    }
  })

  useLayoutEffect(() => {
    requestAllMeasurements()
  }, [requestAllMeasurements])

  useLayoutEffect(
    () => observe(container, requestAllMeasurements),
    [container, observe, requestAllMeasurements]
  )
  useLayoutEffect(
    () => observe(highlighter, requestAllMeasurements),
    [highlighter, observe, requestAllMeasurements]
  )
  useLayoutEffect(
    () => observe(input, requestAllMeasurements),
    [input, observe, requestAllMeasurements]
  )
  useLayoutEffect(
    () => observe(suggestions, requestSuggestionsMeasurement),
    [suggestions, observe, requestSuggestionsMeasurement]
  )

  useLayoutEffect(() => {
    const windowObject = getOwnerWindow(input, container, highlighter, suggestions)

    if (windowObject === undefined) {
      return undefined
    }

    const handleViewportChange = () => {
      requestAllMeasurements()
    }

    windowObject.addEventListener('resize', handleViewportChange)
    windowObject.addEventListener('orientationchange', handleViewportChange)

    return () => {
      windowObject.removeEventListener('resize', handleViewportChange)
      windowObject.removeEventListener('orientationchange', handleViewportChange)
    }
  }, [container, highlighter, input, requestAllMeasurements, suggestions])

  return null
}

export default MeasurementBridge

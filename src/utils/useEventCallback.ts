import { useCallback, useInsertionEffect, useRef } from 'react'

// Publish during commit, before any layout effects can dispatch a new event.
// An interrupted render must never expose a speculative owner or query.
export function useCommittedRef<T>(value: T) {
  const ref = useRef(value)
  useInsertionEffect(() => {
    ref.current = value
  }, [value])
  return ref
}

export function useEventCallback<T extends (...args: never[]) => unknown>(handler: T): T {
  const handlerRef = useCommittedRef(handler)

  return useCallback(((...args: Parameters<T>) => handlerRef.current(...args)) as T, [handlerRef])
}

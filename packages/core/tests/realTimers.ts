import { act } from '@testing-library/react'
import { vi } from 'vitest'

/**
 * Goes back to real timers. jsdom times its frames with `setTimeout`, so one that it asks for while
 * timers are faked has to run first: otherwise it never comes, and jsdom runs no other frame for
 * the rest of the file.
 */
export const restoreRealTimers = (): void => {
  try {
    if (vi.isFakeTimers()) {
      act(() => {
        vi.runOnlyPendingTimers()
      })
    }
  } finally {
    vi.useRealTimers()
  }
}

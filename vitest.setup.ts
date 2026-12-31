import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import './packages/core/tests/property/fcConfig'
import { restoreRealTimers } from './packages/core/tests/realTimers'

afterEach(() => {
  try {
    cleanup()
  } finally {
    restoreRealTimers()
  }
})

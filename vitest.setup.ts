import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import './tests/property/fcConfig'

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

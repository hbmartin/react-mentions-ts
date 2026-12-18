import { playwright } from '@vitest/browser-playwright'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    include: ['tests/browser/**/*.test.{ts,tsx}'],
    testTimeout: 10_000,
    browser: {
      enabled: true,
      headless: true,
      // Headless Chromium hides scrollbars by default; the layout tests need them to take room.
      provider: playwright({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } }),
      instances: [{ browser: 'chromium' }],
    },
  },
})

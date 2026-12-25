import { playwright } from '@vitest/browser-playwright'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import type { BrowserCommand } from 'vitest/node'
import { PROPERTY_ENV_NAMES } from './packages/core/tests/property/env.ts'
import { workspaceResolve } from './scripts/workspaceResolve.ts'

// Browser tests cannot read process.env: forward the property-testing settings
// (run budgets, replay seeds, known-bug switches) so they reach import.meta.env.
const propertyEnv = Object.fromEntries(
  PROPERTY_ENV_NAMES.flatMap((name) => {
    const value = process.env[name]
    return value === undefined ? [] : [[name, value]]
  })
)

/**
 * Inserts text without key events, through the same DevTools call that IME
 * commits, emoji keyboards and Bombadil's TypeText use (packages/core/tests/browser/commands.d.ts).
 */
const insertText: BrowserCommand<[text: string]> = async (context, text) => {
  await context.page.keyboard.insertText(text)
}

export default defineConfig({
  plugins: [react()],
  resolve: workspaceResolve,
  // Pre-bundled up front: optimizing them on first import reloads the page mid-run.
  optimizeDeps: { include: ['fast-check'] },
  test: {
    globals: true,
    include: ['packages/*/tests/browser/**/*.test.{ts,tsx}'],
    testTimeout: 10_000,
    env: propertyEnv,
    browser: {
      enabled: true,
      headless: true,
      // Headless Chromium hides scrollbars by default; the layout tests need them to take room.
      provider: playwright({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } }),
      instances: [{ browser: 'chromium' }],
      commands: { insertText },
    },
  },
})

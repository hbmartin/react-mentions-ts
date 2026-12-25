import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { workspaceResolve } from './scripts/workspaceResolve.ts'

export default defineConfig({
  plugins: [react()],
  resolve: workspaceResolve,
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    // Type tests: what must and must not compile against the public types.
    typecheck: {
      enabled: true,
      tsconfig: './tsconfig.typetest.json',
      include: ['packages/*/tests/**/*.test-d.{ts,tsx}'],
    },
    include: [
      'packages/*/src/**/*.spec.{ts,tsx}',
      'packages/*/tests/**/*.spec.{ts,tsx}',
      'scripts/**/*.spec.{ts,tsx}',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['cobertura', 'lcov', 'text-summary'],
      reportsDirectory: './coverage',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: [
        'packages/*/src/**/*.spec.{ts,tsx}',
        'packages/*/src/**/__snapshots__/**',
        'scripts/**',
      ],
      thresholds: {
        statements: 95,
        branches: 95,
        functions: 95,
        lines: 95,
      },
    },
  },
})

// Custom browser commands from vitest.browser.config.ts.
declare module 'vitest/browser' {
  interface BrowserCommands {
    insertText: (text: string) => Promise<void>
    accessibleText: () => Promise<Array<{ text: string; within: string[] }>>
  }
}

export {}

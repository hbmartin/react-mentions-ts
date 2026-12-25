// Custom browser commands from vitest.browser.config.ts.
declare module 'vitest/browser' {
  interface BrowserCommands {
    insertText: (text: string) => Promise<void>
  }
}

export {}

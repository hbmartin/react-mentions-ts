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

interface AccessibilityNode {
  readonly nodeId: string
  readonly parentId?: string
  readonly ignored: boolean
  readonly role?: { readonly value: string }
  readonly name?: { readonly value: string }
}

interface FrameTree {
  readonly frame: { readonly id: string; readonly url: string }
  readonly childFrames?: FrameTree[]
}

const frameIdOf = (tree: FrameTree, url: string): string | undefined =>
  tree.frame.url === url
    ? tree.frame.id
    : tree.childFrames?.map((child) => frameIdOf(child, url)).find((id) => id !== undefined)

/**
 * The text that Chromium's accessibility tree has for the page under test, which is what a
 * screen reader gets: each run of text with the roles of the nodes it is inside, outermost
 * first. Playwright's own snapshot will not do: it lists a textarea's text twice when the
 * textarea has another role.
 */
const accessibleText: BrowserCommand<[]> = async (context) => {
  const session = await context.page.context().newCDPSession(context.page)
  try {
    const { frameTree } = (await session.send('Page.getFrameTree')) as { frameTree: FrameTree }
    const frame = await context.frame()
    const { nodes } = (await session.send('Accessibility.getFullAXTree', {
      frameId: frameIdOf(frameTree, frame.url()),
    })) as { nodes: AccessibilityNode[] }
    const byId = new Map(nodes.map((node) => [node.nodeId, node]))
    const rolesAbove = (node: AccessibilityNode): string[] => {
      const parent = node.parentId === undefined ? undefined : byId.get(node.parentId)
      if (parent === undefined) {
        return []
      }
      const role = parent.ignored ? undefined : parent.role?.value
      return [...rolesAbove(parent), ...(role === undefined ? [] : [role])]
    }
    return nodes
      .filter((node) => !node.ignored && node.role?.value === 'StaticText')
      .map((node) => ({ text: node.name?.value ?? '', within: rolesAbove(node) }))
  } finally {
    await session.detach()
  }
}

export default defineConfig({
  plugins: [react()],
  resolve: workspaceResolve,
  // Pre-bundled up front: optimizing them on first import reloads the page mid-run.
  optimizeDeps: { include: ['fast-check', 'react-dom/server'] },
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
      commands: { insertText, accessibleText },
    },
  },
})

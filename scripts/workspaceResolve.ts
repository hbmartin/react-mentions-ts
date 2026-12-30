import path from 'node:path'

const packagesDir = path.resolve(import.meta.dirname, '../packages')

/**
 * How Vite resolves imports for the tests and the demo.
 *
 * `alias` points the two package names, and their `markup` entries, at their sources, so
 * nothing needs a build. Each matches that name only: another path such as
 * `react-mentions-ts/styles/tailwind.css` is left to the resolver.
 *
 * `dedupe` keeps one copy of React even if a package's own install of it drifts from the
 * root's: two copies break hooks.
 */
export const workspaceResolve = {
  alias: [
    { find: /^react-mentions-ts-core$/, replacement: path.join(packagesDir, 'core/src/index.ts') },
    {
      find: /^react-mentions-ts-core\/markup$/,
      replacement: path.join(packagesDir, 'core/src/markup.ts'),
    },
    {
      find: /^react-mentions-ts$/,
      replacement: path.join(packagesDir, 'react-mentions-ts/src/index.ts'),
    },
    {
      find: /^react-mentions-ts\/markup$/,
      replacement: path.join(packagesDir, 'react-mentions-ts/src/markup.ts'),
    },
  ],
  dedupe: ['react', 'react-dom'],
}

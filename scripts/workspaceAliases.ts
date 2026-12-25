import path from 'node:path'

const packagesDir = path.resolve(import.meta.dirname, '../packages')

/**
 * Points the two package names at their sources, so the tests and the demo run without a
 * build. Each matches the bare name only: a deeper path such as
 * `react-mentions-ts/styles/tailwind.css` is left to the resolver.
 */
export const workspaceAliases = [
  { find: /^react-mentions-ts-core$/, replacement: path.join(packagesDir, 'core/src/index.ts') },
  {
    find: /^react-mentions-ts$/,
    replacement: path.join(packagesDir, 'react-mentions-ts/src/index.ts'),
  },
]

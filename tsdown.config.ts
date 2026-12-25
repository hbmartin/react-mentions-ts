import path from 'node:path'
import { defineConfig } from 'tsdown'

// Both packages build with this config, each from its own directory.
export default defineConfig({
  // Without this, paths resolve against this file's directory.
  cwd: process.cwd(),
  entry: ['src/index.ts'],
  // Not tsconfig.json: its `paths` point the package names at their sources.
  tsconfig: path.join(import.meta.dirname, 'tsconfig.build.json'),
  format: ['esm', 'cjs'],
  // eslint-disable-next-line code-complete/enforce-meaningful-names
  dts: true,
  sourcemap: false,
  outDir: 'dist',
  target: 'es2023',
  platform: 'neutral',
  clean: true,
  treeshake: true,
  minify: true,
  deps: {
    // The core stays an import in react-mentions-ts, so an app that uses both loads one copy.
    neverBundle: ['react', 'react-dom', 'react-mentions-ts-core'],
  },
})

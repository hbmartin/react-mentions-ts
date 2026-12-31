import path from 'node:path'
import { defineConfig } from 'tsdown'

// Both packages build with this config, each from its own directory.
export default defineConfig({
  // Without this, paths resolve against this file's directory.
  // eslint-disable-next-line code-complete/enforce-meaningful-names -- tsdown's name for it.
  cwd: process.cwd(),
  // `markup` is what reads and writes the stored text, for code that runs without React.
  entry: ['src/index.ts', 'src/markup.ts'],
  // Not tsconfig.json: its `paths` point the package names at their sources.
  tsconfig: path.join(import.meta.dirname, 'tsconfig.build.json'),
  format: ['esm', 'cjs'],
  // No declaration maps: they would point at sources that the packages don't ship.
  // eslint-disable-next-line code-complete/enforce-meaningful-names -- tsdown's name for it.
  dts: { sourcemap: false },
  // The builds are minified: the maps let an app's debugger and its error reports show the sources.
  sourcemap: true,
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

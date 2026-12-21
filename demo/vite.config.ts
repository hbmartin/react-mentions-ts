import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

const WDYR_FLAG = String(process.env.VITE_WDYR ?? '').toLowerCase()
const enableWhyDidYouRender = WDYR_FLAG === 'true' || WDYR_FLAG === '1'
const WDYR_IMPORT_SOURCE = '@welldone-software/why-did-you-render'

// The Bombadil runner (scripts/bombadil-run.mjs) reuses a server on this port only when its
// harness page names this checkout, so a run never tests another checkout's code or an
// unrelated page. Development server only.
const bombadilCheckout: Plugin = {
  name: 'bombadil-checkout',
  apply: 'serve',
  transformIndexHtml: (_html, { filename }) =>
    path.basename(filename) === 'bombadil.html'
      ? [
          {
            tag: 'meta',
            attrs: {
              name: 'bombadil-checkout',
              content: encodeURIComponent(path.resolve(__dirname, '..')),
            },
            injectTo: 'head',
          },
        ]
      : [],
}

export default defineConfig({
  root: __dirname,
  build: {
    sourcemap: true,
  },
  plugins: [
    bombadilCheckout,
    react({
      ...(enableWhyDidYouRender && {
        jsxImportSource: WDYR_IMPORT_SOURCE,
      }),
    }),
  ],
  ...(enableWhyDidYouRender && {
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: WDYR_IMPORT_SOURCE,
    },
  }),
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      'react-mentions': path.resolve(__dirname, '../src'),
    },
  },
  server: {
    port: 3033,
  },
})

// size-limit always leaves peer dependencies out of a bundle. This package's styling peers
// (class-variance-authority, clsx and tailwind-merge) load with every import, so they are
// counted here; only React, which every app already has, is left out. Limits are set just
// above the 6.1.0 build.
const countStylingPeers = (esbuildConfig) => ({
  ...esbuildConfig,
  external: ['react', 'react-dom'],
})

export default [
  {
    name: 'MentionsInput and Mention, with styling peers',
    path: 'dist/index.js',
    import: '{ MentionsInput, Mention }',
    modifyEsbuildConfig: countStylingPeers,
    limit: '35.6 kB',
    gzip: true,
  },
  {
    name: 'every export, with styling peers',
    path: 'dist/index.js',
    import: '*',
    modifyEsbuildConfig: countStylingPeers,
    limit: '36.4 kB',
    gzip: true,
  },
]

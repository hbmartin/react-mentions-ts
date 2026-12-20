// size-limit always leaves peer dependencies out of a bundle. This package's styling peers
// (class-variance-authority, clsx and tailwind-merge) load with every import, so they are
// counted here; only React, which every app already has, is left out. The intermediate v7 reader must coexist with the unmigrated edit and query
// consumers. Restore the release limits after the adapter migration.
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
    limit: '35.4 kB',
    gzip: true,
  },
  {
    name: 'every export, with styling peers',
    path: 'dist/index.js',
    import: '*',
    modifyEsbuildConfig: countStylingPeers,
    limit: '36.3 kB',
    gzip: true,
  },
]

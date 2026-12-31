// What an app's production bundle gains from an import: everything the package loads except
// React, which every app already has. For react-mentions-ts that includes the core it depends
// on. It is bundled as an app's bundler does for production, which removes the warnings meant
// for development. Limits are set just above the current build.
const asAnAppBundlesIt = (esbuildConfig) => ({
  ...esbuildConfig,
  external: ['react', 'react-dom'],
  define: { ...esbuildConfig.define, 'process.env.NODE_ENV': '"production"' },
})

const entries = (name, directory, limits) => [
  {
    name: `${name}: MentionsInput and Mention`,
    path: `packages/${directory}/dist/index.js`,
    import: '{ MentionsInput, Mention }',
    modifyEsbuildConfig: asAnAppBundlesIt,
    limit: limits.components,
    gzip: true,
  },
  {
    name: `${name}: every export`,
    path: `packages/${directory}/dist/index.js`,
    import: '*',
    modifyEsbuildConfig: asAnAppBundlesIt,
    limit: limits.everything,
    gzip: true,
  },
]

export default [
  ...entries('react-mentions-ts', 'react-mentions-ts', {
    components: '31.7 kB',
    everything: '32.7 kB',
  }),
  ...entries('react-mentions-ts-core', 'core', { components: '30.2 kB', everything: '31.1 kB' }),
  // What a server gains from the entry that reads and writes the stored text. React is not
  // left out of this one, so a build that imported it would be many times the limit.
  {
    name: 'react-mentions-ts-core/markup: every export',
    path: 'packages/core/dist/markup.js',
    import: '*',
    limit: '3.4 kB',
    gzip: true,
  },
]

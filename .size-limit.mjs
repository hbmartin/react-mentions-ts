// What an app's bundle gains from an import: everything the package loads except React,
// which every app already has. For react-mentions-ts that includes the core it depends on.
// Limits are set just above the current build.
const leaveOutReact = (esbuildConfig) => ({
  ...esbuildConfig,
  external: ['react', 'react-dom'],
})

const entries = (name, directory, limits) => [
  {
    name: `${name}: MentionsInput and Mention`,
    path: `packages/${directory}/dist/index.js`,
    import: '{ MentionsInput, Mention }',
    modifyEsbuildConfig: leaveOutReact,
    limit: limits.components,
    gzip: true,
  },
  {
    name: `${name}: every export`,
    path: `packages/${directory}/dist/index.js`,
    import: '*',
    modifyEsbuildConfig: leaveOutReact,
    limit: limits.everything,
    gzip: true,
  },
]

export default [
  ...entries('react-mentions-ts', 'react-mentions-ts', {
    components: '27.9 kB',
    everything: '28.9 kB',
  }),
  ...entries('react-mentions-ts-core', 'core', { components: '26.5 kB', everything: '27.3 kB' }),
]

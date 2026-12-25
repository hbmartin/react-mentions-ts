// What an app's bundle gains from an import: everything the package loads except React,
// which every app already has. Limits are set just above the current build.
const leaveOutReact = (esbuildConfig) => ({
  ...esbuildConfig,
  external: ['react', 'react-dom'],
})

export default [
  {
    name: 'MentionsInput and Mention',
    path: 'dist/index.js',
    import: '{ MentionsInput, Mention }',
    modifyEsbuildConfig: leaveOutReact,
    limit: '27.2 kB',
    gzip: true,
  },
  {
    name: 'every export',
    path: 'dist/index.js',
    import: '*',
    modifyEsbuildConfig: leaveOutReact,
    limit: '28 kB',
    gzip: true,
  },
]

// Packs both packages as npm would publish them, installs the tarballs into a scratch app and
// imports what the READMEs tell apps to import. Catches a file missing from `files` or a
// path missing from an exports map, which the in-repo build cannot see, and anything that
// breaks when an app loads both the ESM and the CommonJS build. The scratch app has React
// and nothing else, so an import also fails if a build still needs a styling package. A
// second scratch app has no React at all, and imports the `markup` entries.
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
// Build and pack with the workspace toolchain, then exercise the tarballs with the consumer's Node.
const consumerNode = process.env.REACT_MENTIONS_CONSUMER_NODE ?? process.execPath
const scratch = mkdtempSync(join(tmpdir(), 'verify-packed-exports-'))
// Not inside `scratch`: Node would find the React of the app above it.
const server = mkdtempSync(join(tmpdir(), 'verify-packed-markup-'))
const CORE = 'react-mentions-ts-core'
const STYLED = 'react-mentions-ts'
const STYLING_PACKAGES = ['class-variance-authority', 'clsx', 'tailwind-merge']
// A default class of the control slot: react-mentions-ts must ship and render it, and the
// core must not.
const DEFAULT_CLASS = 'bg-rm-card'

const rootReadme = readFileSync(join(root, 'README.md'), 'utf8')
const STYLED_README = join(root, 'packages/react-mentions-ts', 'README.md')

const readNonEmptyFile = (filePath, label) => {
  if (!existsSync(filePath)) {
    throw new Error(`${label} is missing (${filePath})`)
  }
  const content = readFileSync(filePath, 'utf8')
  if (content.trim().length === 0) {
    throw new Error(`${label} is empty (${filePath})`)
  }
  return content
}

/** Packs the package in `directory`, unpacks it into the scratch app and returns its manifest. */
const install = (directory, { clearReadmeBeforePack = false, expectedReadme } = {}) => {
  const diskReadmePath = join(root, directory, 'README.md')
  if (clearReadmeBeforePack) {
    // Remove any stale local copy so this check catches a broken `prepack` outside CI too.
    rmSync(diskReadmePath, { force: true })
  }

  // npm and tar come from the PATH the developer or the CI runner set up.
  const packArgs = ['pack', '--json', '--pack-destination', scratch]
  const packOptions = {
    cwd: join(root, directory),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }
  const packOutput = execFileSync('npm', packArgs, packOptions) // NOSONAR
  // `npm publish` reads the README for the registry from this directory once `postpack` has run.
  const diskReadme = readNonEmptyFile(
    diskReadmePath,
    `${directory}/README.md after packing (needed by npm publish)`
  )
  if (expectedReadme !== undefined && diskReadme !== expectedReadme) {
    throw new Error(`${directory}/README.md after packing does not match the root README.md`)
  }

  // npm 12 keys the report by package name; earlier versions print an array.
  const [{ filename, name }] = Object.values(JSON.parse(packOutput))

  const installed = join(scratch, 'node_modules', name)
  mkdirSync(installed, { recursive: true })
  const untarArgs = ['-xzf', join(scratch, filename), '-C', installed, '--strip-components=1']
  execFileSync('tar', untarArgs) // NOSONAR

  const packedReadme = readNonEmptyFile(join(installed, 'README.md'), `${name} tarball README.md`)
  if (expectedReadme !== undefined && packedReadme !== expectedReadme) {
    throw new Error(`${name} tarball README.md does not match the root README.md`)
  }
  readNonEmptyFile(join(installed, 'LICENSE'), `${name} tarball LICENSE`)
  readNonEmptyFile(join(installed, 'CHANGELOG.md'), `${name} tarball CHANGELOG.md`)

  return { filename, manifest: JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) }
}

const distPath = (name, file = '') => join(scratch, 'node_modules', name, 'dist', file)
const distFiles = (name, files) => files.map((file) => readFileSync(distPath(name, file), 'utf8'))
// The entries share code through other files of `dist`, so a search covers them all.
const builtFiles = (name) =>
  readdirSync(distPath(name)).filter((file) => file.endsWith('.js') || file.endsWith('.cjs'))

const inBothEntries = (name, text) =>
  distFiles(name, ['index.js', 'index.cjs']).every((content) => content.includes(text))
const inAnyDist = (name, text) =>
  distFiles(name, builtFiles(name)).some((content) => content.includes(text))

try {
  const core = install('packages/core')
  const styled = install('packages/react-mentions-ts', {
    clearReadmeBeforePack: true,
    expectedReadme: rootReadme,
  })
  const manifests = [core.manifest, styled.manifest]

  const versions = [
    core.manifest.version,
    styled.manifest.version,
    styled.manifest.dependencies?.[CORE],
  ]
  if (new Set(versions).size !== 1) {
    throw new Error(
      `${CORE} is ${versions[0]} and ${STYLED} is ${versions[1]}, which depends on ${CORE} ${versions[2]}; all three must be the same exact version.`
    )
  }

  for (const manifest of manifests) {
    const listed = STYLING_PACKAGES.filter((name) =>
      ['dependencies', 'peerDependencies', 'optionalDependencies'].some(
        (field) => manifest[field]?.[name] !== undefined
      )
    )
    if (listed.length > 0) {
      throw new Error(`${manifest.name} lists ${listed.join(', ')}`)
    }
  }

  if (!inBothEntries(STYLED, DEFAULT_CLASS)) {
    throw new Error(`${STYLED}/dist is missing the default classes, which Tailwind reads from it`)
  }
  if (inAnyDist(CORE, DEFAULT_CLASS)) {
    throw new Error(`${CORE}/dist contains a default class; the core must add no classes`)
  }

  // The builds are minified, so each chunk with code ships a map with its sources for an
  // app's debugger. Pure re-export stubs (`markup.{js,cjs}`) emit no map of their own; the
  // shared chunk they re-export is checked here too.
  for (const name of [CORE, STYLED]) {
    for (const file of builtFiles(name)) {
      const content = readFileSync(distPath(name, file), 'utf8')
      if (file.startsWith('markup.') && !content.includes('sourceMappingURL=')) {
        continue
      }
      const map = distPath(name, `${file}.map`)
      if (
        !existsSync(map) ||
        !Array.isArray(JSON.parse(readFileSync(map, 'utf8')).sourcesContent)
      ) {
        throw new Error(`${name}/dist/${file} has no source map with its sources`)
      }
    }
  }

  // The README has apps run this file from node_modules, so an import check would miss it.
  const codemod = 'codemods/v7.cjs'
  if (!existsSync(join(scratch, 'node_modules', STYLED, codemod))) {
    throw new Error(`${codemod} is not in the ${STYLED} tarball`)
  }

  // Peers come from this repository's install, so the check needs no network.
  const peers = new Set(manifests.flatMap((manifest) => Object.keys(manifest.peerDependencies)))
  for (const peer of peers) {
    const target = join(root, 'node_modules', peer)
    if (!existsSync(target)) {
      throw new Error(`Peer dependency ${peer} is not installed; run pnpm install first.`)
    }
    const link = join(scratch, 'node_modules', peer)
    mkdirSync(join(link, '..'), { recursive: true })
    symlinkSync(target, link, 'dir')
  }

  writeFileSync(join(scratch, 'package.json'), JSON.stringify({ type: 'module', private: true }))
  writeFileSync(
    join(scratch, 'check.mjs'),
    `
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const expected = ['MentionsInput', 'Mention', 'MentionsText', 'createMarkupSerializer', 'createPlainTextSerializer']
const require = createRequire(import.meta.url)

for (const name of ${JSON.stringify([CORE, STYLED])}) {
  const esm = await import(name)
  const cjs = require(name)
  for (const [format, exports] of [['import', esm], ['require', cjs]]) {
    const missing = expected.filter((key) => exports[key] === undefined)
    if (missing.length > 0) {
      throw new Error(\`\${format}('\${name}') is missing \${missing.join(', ')}\`)
    }

    // MentionsText renders data-slot="mentions-text" in both packages and whitespace-pre-wrap only in styled.
    const textHtml = renderToStaticMarkup(
      createElement(exports.MentionsText, { value: 'Hi @[Ada](ada)!' })
    )
    if (!textHtml.includes('data-slot="mentions-text"') || !textHtml.includes('Ada')) {
      throw new Error(\`\${format}('\${name}') MentionsText rendered unexpected markup: \${textHtml}\`)
    }
    const hasWhitespaceDefault = textHtml.includes('whitespace-pre-wrap')
    if (hasWhitespaceDefault !== (name === ${JSON.stringify(STYLED)})) {
      throw new Error(
        \`\${format}('\${name}') MentionsText \${hasWhitespaceDefault ? 'renders' : 'does not render'} whitespace-pre-wrap\`
      )
    }

    if (name === ${JSON.stringify(STYLED)}) {
      const replace = (_defaultClass, appClass) => appClass ?? ''
      const mergedInputHtml = renderToStaticMarkup(
        createElement(
          exports.MentionsInput,
          {
            value: '@[Ada](ada)',
            onMentionsChange: () => {},
            mergeClassNames: replace,
            classNames: { control: 'custom-control' },
          },
          createElement(exports.Mention, { trigger: '@', data: [], className: 'custom-mention' })
        )
      )
      if (
        !mergedInputHtml.includes('custom-control') ||
        mergedInputHtml.includes(${JSON.stringify(DEFAULT_CLASS)}) ||
        !mergedInputHtml.includes('custom-mention') ||
        mergedInputHtml.includes('bg-rm-primary/20')
      ) {
        throw new Error(
          \`\${format}('\${name}') mergeClassNames did not override defaults on MentionsInput/Mention: \${mergedInputHtml}\`
        )
      }

      const mergedTextHtml = renderToStaticMarkup(
        createElement(exports.MentionsText, {
          value: 'Hi @[Ada](ada)!',
          mergeClassNames: replace,
          className: 'whitespace-nowrap',
        })
      )
      if (!mergedTextHtml.includes('whitespace-nowrap') || mergedTextHtml.includes('whitespace-pre-wrap')) {
        throw new Error(
          \`\${format}('\${name}') mergeClassNames did not override MentionsText default: \${mergedTextHtml}\`
        )
      }
    }
  }

  // The other build's serializer must read the explicitly preserved v6 duplicate suffix.
  for (const [inputFormat, input, serializerFormat, serializers] of [
    ['import', esm, 'require', cjs],
    ['require', cjs, 'import', esm],
  ]) {
    const html = renderToStaticMarkup(
      createElement(
        input.MentionsInput,
        { value: '@[Ada](ada)|0', onMentionsChange: () => {} },
        createElement(input.Mention, {
          trigger: '@',
          data: [],
          definition:{kind:'person', serializer: serializers.createMarkupSerializer('@[__display__](__id__)|0', {
            idPattern: /[a-z]+/,
          })},
        }),
        createElement(input.Mention, {trigger:'@',data:[],definition:{kind:'team',serializer:serializers.createMarkupSerializer('@[__display__](__id__)|1')}})
      )
    )
    const shown = /<textarea[^>]*>([^<]*)<\\/textarea>/.exec(html)?.[1]
    if (shown !== 'Ada') {
      throw new Error(
        \`\${inputFormat}('\${name}') MentionsInput shows \${JSON.stringify(shown)} with a \${serializerFormat}('\${name}') serializer; expected "Ada".\`
      )
    }

    // Only react-mentions-ts adds classes.
    const hasDefaultClass = html.includes(${JSON.stringify(DEFAULT_CLASS)})
    if (hasDefaultClass !== (name === ${JSON.stringify(STYLED)})) {
      throw new Error(
        \`\${inputFormat}('\${name}') MentionsInput \${hasDefaultClass ? 'renders' : 'does not render'} default classes\`
      )
    }
  }
}

// Each package's stylesheet: the core's base stylesheet and the Tailwind helper.
for (const css of ${JSON.stringify([`${CORE}/styles/base.css`, `${STYLED}/styles/tailwind.css`])}) {
  for (const path of [fileURLToPath(import.meta.resolve(css)), require.resolve(css)]) {
    if (!existsSync(path)) {
      throw new Error(\`\${css} resolves to \${path}, which is not in the tarball\`)
    }
  }
}
`
  )

  execFileSync(consumerNode, ['check.mjs'], { cwd: scratch, stdio: 'inherit' })

  // The `markup` entries, in an app with no React: an import of it anywhere in what they
  // load fails here.
  for (const name of [CORE, STYLED]) {
    cpSync(join(scratch, 'node_modules', name), join(server, 'node_modules', name), {
      recursive: true,
    })
  }
  writeFileSync(join(server, 'package.json'), JSON.stringify({ type: 'module', private: true }))
  writeFileSync(
    join(server, 'check.mjs'),
    `
import { createRequire } from 'node:module'

const expected = ['parseMentionsMarkup', 'createMarkupSerializer', 'createPlainTextSerializer', 'makeTriggerRegex', 'getSubstringIndex']
const require = createRequire(import.meta.url)

for (const name of ${JSON.stringify([`${CORE}/markup`, `${STYLED}/markup`])}) {
  for (const [format, exports] of [['import', await import(name)], ['require', require(name)]]) {
    const missing = expected.filter((key) => exports[key] === undefined)
    if (missing.length > 0) {
      throw new Error(\`\${format}('\${name}') is missing \${missing.join(', ')}\`)
    }
    const member = { kind: 'member', serializer: exports.createPlainTextSerializer('@') }
    for (const [text, options] of [
      ['Thanks @[Ada](ada) and @[Grace](grace)'],
      ['Thanks @ada and @grace', { definitions: [member] }],
    ]) {
      const ids = exports.parseMentionsMarkup(text, options)
        .filter((segment) => segment.type === 'mention')
        .map((segment) => segment.id)
      if (ids.join() !== 'ada,grace') {
        throw new Error(\`\${format}('\${name}') read \${JSON.stringify(ids)} from \${text}\`)
      }
    }
  }
}
`
  )
  execFileSync(consumerNode, ['check.mjs'], { cwd: server, stdio: 'inherit' })

  console.log(
    `${core.filename} and ${styled.filename}: both packages import from their packed tarballs with only React installed, their ESM and CommonJS builds work together, both stylesheets resolve, and their markup entries load with no React.`
  )
} finally {
  rmSync(scratch, { recursive: true, force: true })
  rmSync(server, { recursive: true, force: true })
  rmSync(STYLED_README, { force: true })
}

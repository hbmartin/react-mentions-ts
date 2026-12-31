#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '..')
const reactExternals = ['react', 'react-dom', 'react/jsx-runtime']

// `sideEffects` is what each manifest must declare: only its stylesheet. The JavaScript of
// both packages is free of side effects, and that of react-mentions-ts imports the core.
const packages = [
  { directory: 'packages/core', sideEffects: ['./styles/base.css'] },
  { directory: 'packages/react-mentions-ts', sideEffects: ['./styles/tailwind.css'] },
]

// Strings rather than function names, because the builds are minified.
const ownFeatureMarkers = [
  { label: 'LoadingIndicator', value: 'Loading suggestions' },
  { label: 'SuggestionsOverlay', value: 'suggestions-list' },
  { label: 'inline suggestion UI', value: 'inline-suggestion-live-region' },
  { label: 'inline suggestion fallback', value: 'No inline suggestions available' },
]

const formatBytes = (bytes) => {
  const kib = bytes / 1024

  return `${kib.toFixed(2)} KiB`
}

const readJson = async (filePath) => JSON.parse(await readFile(filePath, 'utf8'))

const fail = (message) => {
  console.error(`tree-shake report failed: ${message}`)
  process.exit(1)
}

const readPackReport = (cwd) => {
  const output = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  // npm 12 keys the report by package name; earlier versions print an array.
  const [report] = Object.values(JSON.parse(output))

  if (report === undefined) {
    fail('npm pack --dry-run --json returned no package entries')
  }

  return report
}

const writeFixtureBundle = async ({ fixture, outDir }) => {
  const entry = join(outDir, `${fixture.name}.js`)
  const bundleDir = join(outDir, fixture.name)

  await mkdir(bundleDir, { recursive: true })
  await writeFile(entry, fixture.source)
  await build({
    logLevel: 'silent',
    build: {
      emptyOutDir: true,
      minify: false,
      outDir: bundleDir,
      lib: {
        entry,
        formats: ['es'],
        fileName: () => 'bundle.js',
      },
      rolldownOptions: {
        external: reactExternals,
      },
    },
  })

  return readFile(join(bundleDir, 'bundle.js'), 'utf8')
}

const inspectMarkers = (bundle) =>
  ownFeatureMarkers.map((marker) => ({
    ...marker,
    present: bundle.includes(marker.value),
  }))

const describeMarkers = (markers) =>
  markers.map((marker) => `${marker.label}: ${marker.present ? 'present' : 'absent'}`).join(', ')

const reportPackage = async ({ directory, sideEffects }, tmp) => {
  const packageDir = resolve(root, directory)
  const packageJson = await readJson(join(packageDir, 'package.json'))
  const distEntry = join(packageDir, 'dist/index.js')

  if (JSON.stringify(packageJson.sideEffects) !== JSON.stringify(sideEffects)) {
    fail(`${directory}/package.json must declare "sideEffects": ${JSON.stringify(sideEffects)}`)
  }

  if (!existsSync(distEntry)) {
    fail(`missing ${distEntry}; run pnpm build before this report`)
  }

  const packReport = readPackReport(packageDir)
  const distEntrySpecifier = pathToFileURL(distEntry).href
  const fixtures = [
    {
      name: 'mention-utility-only',
      description: 'Mention + utility only',
      source: `import { Mention, getSubstringIndex } from ${JSON.stringify(distEntrySpecifier)}
console.log(Mention, getSubstringIndex('abc', 'b', 0))
`,
    },
    {
      name: 'mentions-input',
      description: 'MentionsInput shell',
      source: `import { Mention, MentionsInput } from ${JSON.stringify(distEntrySpecifier)}
console.log(Mention, MentionsInput)
`,
    },
  ]
  const results = await Promise.all(
    fixtures.map(async (fixture) => {
      const bundle = await writeFixtureBundle({
        fixture,
        outDir: join(tmp, packageJson.name),
      })

      return {
        ...fixture,
        size: Buffer.byteLength(bundle),
        markers: inspectMarkers(bundle),
      }
    })
  )

  const [mentionOnly, mentionsInput] = results
  const leakedMarkers = mentionOnly.markers.filter((marker) => marker.present)

  if (leakedMarkers.length > 0) {
    fail(
      `${packageJson.name}: Mention + utility fixture retained unused feature markers: ${leakedMarkers
        .map((marker) => marker.label)
        .join(', ')}`
    )
  }

  const missingStaticMarkers = mentionsInput.markers.filter((marker) => !marker.present)

  if (missingStaticMarkers.length > 0) {
    fail(
      `${packageJson.name}: MentionsInput fixture no longer contains expected static feature markers: ${missingStaticMarkers
        .map((marker) => marker.label)
        .join(', ')}`
    )
  }

  console.log(packageJson.name)
  console.log(`sideEffects: ${JSON.stringify(packageJson.sideEffects)}`)
  console.log(
    `npm pack: ${packReport.filename}; packed ${formatBytes(packReport.size)}; unpacked ${formatBytes(packReport.unpackedSize)}; files ${packReport.entryCount}`
  )
  console.log('Consumer fixture bundles:')

  for (const result of results) {
    console.log(
      `- ${result.description}: ${formatBytes(result.size)} (${describeMarkers(result.markers)})`
    )
  }

  console.log('')
}

const main = async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'react-mentions-ts-tree-shake-'))

  try {
    console.log('SideEffects tree-shake report')
    console.log('')

    for (const entry of packages) {
      // eslint-disable-next-line no-await-in-loop -- print each package's report in order.
      await reportPackage(entry, tmp)
    }

    console.log(
      'MentionsInput still statically imports overlay, loading, and inline-suggestion code; consumers that only import Mention/utilities can shake those branches.'
    )
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

await main()

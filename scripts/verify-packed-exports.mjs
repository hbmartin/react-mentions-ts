// Packs the package as npm would publish it, installs the tarball into a scratch app and
// imports what the README tells apps to import. Catches a file missing from `files` or a
// path missing from the exports map, which the in-repo build cannot see.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const scratch = mkdtempSync(join(tmpdir(), 'verify-packed-exports-'))

try {
  // npm and tar come from the PATH the developer or the CI runner set up.
  const packArgs = ['pack', '--json', '--pack-destination', scratch]
  const packOptions = { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
  const packOutput = execFileSync('npm', packArgs, packOptions) // NOSONAR
  const [{ filename }] = JSON.parse(packOutput)

  const installed = join(scratch, 'node_modules', packageJson.name)
  mkdirSync(installed, { recursive: true })
  const untarArgs = ['-xzf', join(scratch, filename), '-C', installed, '--strip-components=1']
  execFileSync('tar', untarArgs) // NOSONAR

  // Peers come from this repository's install, so the check needs no network.
  for (const peer of Object.keys(packageJson.peerDependencies ?? {})) {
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

const name = ${JSON.stringify(packageJson.name)}
const expected = ['MentionsInput', 'Mention', 'createMarkupSerializer', 'createPlainTextSerializer']
const require = createRequire(import.meta.url)

const esm = await import(name)
const cjs = require(name)
for (const [format, exports] of [['import', esm], ['require', cjs]]) {
  const missing = expected.filter((key) => exports[key] === undefined)
  if (missing.length > 0) {
    throw new Error(\`\${format}('\${name}') is missing \${missing.join(', ')}\`)
  }
}

const css = \`\${name}/styles/tailwind.css\`
for (const path of [fileURLToPath(import.meta.resolve(css)), require.resolve(css)]) {
  if (!existsSync(path)) {
    throw new Error(\`\${css} resolves to \${path}, which is not in the tarball\`)
  }
}
`
  )

  execFileSync(process.execPath, ['check.mjs'], { cwd: scratch, stdio: 'inherit' })
  console.log(`${filename}: the package and its stylesheet import from the packed tarball.`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

// Packs the package as npm would publish it, installs the tarball into a scratch app and
// imports what the README tells apps to import. Catches a file missing from `files` or a
// path missing from the exports map, which the in-repo build cannot see, and anything that
// breaks when an app loads both the ESM and the CommonJS build.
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
  // npm 12 keys the report by package name; earlier versions print an array.
  const [{ filename }] = Object.values(JSON.parse(packOutput))

  const installed = join(scratch, 'node_modules', packageJson.name)
  mkdirSync(installed, { recursive: true })
  const untarArgs = ['-xzf', join(scratch, filename), '-C', installed, '--strip-components=1']
  execFileSync('tar', untarArgs) // NOSONAR

  // The README has apps run this file from node_modules, so an import check would miss it.
  const codemod = 'codemods/v7.cjs'
  if (!existsSync(join(installed, codemod))) {
    throw new Error(`${codemod} is not in the tarball`)
  }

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
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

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
  console.log(
    `${filename}: the package and its stylesheet import from the packed tarball, and its ESM and CommonJS builds work together.`
  )
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

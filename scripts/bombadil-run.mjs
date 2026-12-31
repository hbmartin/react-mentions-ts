#!/usr/bin/env node
// Runs Bombadil (bombadil/mentions.spec.ts) against each fixture of the
// harness page, demo/bombadil.html, and summarises the violations.
//
//   pnpm test:bombadil                      every fixture, 2 minutes each
//   pnpm test:bombadil --fixture default    one fixture (repeat the flag for more)
//   pnpm test:bombadil --smoke              bombadil/smoke.spec.ts on `default`, once it has
//                                           refused another fixture in its place
//   pnpm test:bombadil --fuzz               a fuzzing campaign per fixture instead of one run
//
// Environment:
//   BOMBADIL_TIME            time per fixture (default 2m, or 30s with --smoke)
//   BOMBADIL_RUN_TIME        with --fuzz, time per run (default 30s)
//   PBT_INCLUDE_KNOWN_BUGS=1 opens the page with &strict=1: properties check
//                            known bugs too (see the spec)
//   CHROME                   the Chrome to drive; by default Playwright's, else the system's
//
// Needs Linux (x64 or arm64) or Apple Silicon macOS: @antithesishq/bombadil ships binaries
// for those only, not for Windows or Intel macOS. Also needs a Chromium (Playwright's, or
// CHROME) and Node 24 or later, which runs the fixtures file as TypeScript.
//
// It reuses a server on port 3033 only when that server's harness page names this
// checkout (demo/vite.config.ts adds the name); otherwise it starts Vite, and stops it
// when done. Something else on the port is an error, never a page to test.
//
// Traces go to report/bombadil/<time>/, which is git-ignored. Local only: no CI
// runs this.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { parseArgs } from 'node:util'

const ROOT = path.resolve(import.meta.dirname, '..')
// Run the tools' own scripts with this Node, so nothing is looked up on PATH.
const VITE = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
const BOMBADIL = path.join(ROOT, 'node_modules', '@antithesishq', 'bombadil', 'bin', 'bombadil.js')
const PORT = 3033
// Where demo/vite.config.ts binds. `localhost` can be two servers, one on IPv4 and one on IPv6,
// and Node and Chromium need not pick the same one.
const ORIGIN = `http://127.0.0.1:${PORT}`
// The platforms @antithesishq/bombadil 0.9.0 ships a binary for (its bin/bombadil.js).
const PLATFORMS = new Set(['linux-x64', 'linux-arm64', 'darwin-arm64'])

const { values: options } = parseArgs({
  options: {
    fixture: { type: 'string', multiple: true },
    smoke: { type: 'boolean', default: false },
    fuzz: { type: 'boolean', default: false },
  },
})

/** Imports a TypeScript module of this checkout, which the tests or the harness share. */
const load = async (file) => {
  try {
    return await import(path.join(ROOT, file))
  } catch (error) {
    console.error(
      `\nbombadil-run: Cannot load ${file} (${error.message}). ` +
        'This needs a Node that runs TypeScript files (24 or later).'
    )
    process.exit(1)
  }
}
const { FIXTURES } = await load('demo/src/bombadil/fixtures.ts')
const { SMOKE_EVIDENCE, campaignFailure, checkoutOf, readTrace, runFailure, smokeFailure } =
  await load('scripts/bombadilTraces.ts')

/** Playwright's Chrome (full or headless shell), else the system's. */
const findChrome = () => {
  if (process.env.CHROME) {
    return { path: process.env.CHROME, headlessShell: process.env.CHROME.includes('headless') }
  }
  try {
    const require = createRequire(path.join(ROOT, 'package.json'))
    const full = require('playwright').chromium.executablePath()
    if (existsSync(full)) {
      return { path: full, headlessShell: false }
    }
    // The headless shell of the same revision: <cache>/chromium_headless_shell-<rev>/<dir>/chrome-headless-shell
    const revisionDirectory = full.split(path.sep).find((part) => /^chromium-\d+$/.test(part))
    const cache = full.slice(0, full.indexOf(revisionDirectory))
    const shellDirectory = path.join(
      cache,
      revisionDirectory.replace('chromium-', 'chromium_headless_shell-')
    )
    for (const entry of existsSync(shellDirectory) ? readdirSync(shellDirectory) : []) {
      const candidate = path.join(shellDirectory, entry, 'chrome-headless-shell')
      if (existsSync(candidate)) {
        return { path: candidate, headlessShell: true }
      }
    }
  } catch {
    // No Playwright: fall through to the system's Chrome.
  }
  const system = {
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    linux: '/usr/bin/google-chrome',
  }[process.platform]
  if (system && existsSync(system)) {
    return { path: system, headlessShell: false }
  }
  throw new Error('No Chrome found: set CHROME, or run `pnpm exec playwright install chromium`.')
}

/**
 * What answers at the harness page's URL: nothing, this checkout's harness, another
 * checkout's harness (its path), or something else. Something that holds the port without
 * answering counts as nothing here: Vite then fails to bind it, and says so.
 */
const probeServer = async () => {
  let html
  try {
    const response = await fetch(`${ORIGIN}/bombadil.html`, { signal: AbortSignal.timeout(5000) })
    html = response.ok ? await response.text() : ''
  } catch {
    return { kind: 'none' }
  }
  const checkout = checkoutOf(html)
  if (checkout === null) {
    return { kind: 'foreign' }
  }
  return checkout === ROOT ? { kind: 'ours' } : { kind: 'other', checkout }
}

const refuseServer = (found) =>
  new Error(
    found.kind === 'other'
      ? `${ORIGIN} serves the harness of another checkout, ${found.checkout}. ` +
          `Stop that server, or run from there.`
      : `Something other than this checkout's harness answers at ${ORIGIN}/bombadil.html. ` +
          `Stop it to free port ${PORT}.`
  )

/** Starts Vite with the demo's config unless this checkout's harness is already served. */
const startServer = async () => {
  const found = await probeServer()
  if (found.kind === 'ours') {
    console.log(`Using this checkout's harness server at ${ORIGIN}`)
    return () => {}
  }
  if (found.kind !== 'none') {
    throw refuseServer(found)
  }
  const server = spawn(
    process.execPath,
    [VITE, '--config', 'demo/vite.config.ts', '--strictPort'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
  )
  // The last of Vite's output, for the error if it never serves the page.
  let output = ''
  const keep = (chunk) => {
    output = (output + chunk).slice(-8192)
  }
  server.stdout.on('data', keep)
  server.stderr.on('data', keep)
  let exit = null
  const exited = new Promise((resolve) => {
    const record = (reason) => {
      exit = reason
      resolve(reason)
    }
    server.once('exit', (code, signal) => {
      record(signal ?? `code ${code}`)
    })
    server.once('error', (error) => {
      record(error.message)
    })
  })
  const failed = (message) => {
    const log = output.trim()
    return new Error(log === '' ? message : `${message}. Vite said:\n${log}`)
  }
  try {
    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
      if (exit !== null) {
        throw failed(`Vite (demo/vite.config.ts) exited (${exit}) before serving ${ORIGIN}`)
      }
      // eslint-disable-next-line no-await-in-loop -- poll sequentially until Vite serves the page.
      const served = await probeServer()
      if (served.kind === 'ours') {
        return () => server.kill()
      }
      if (served.kind !== 'none') {
        throw failed(refuseServer(served).message)
      }
      // eslint-disable-next-line no-await-in-loop -- wait before the next poll attempt.
      await Promise.race([
        exited,
        new Promise((resolve) => {
          setTimeout(resolve, 250)
        }),
      ])
    }
    throw failed(
      `Vite (demo/vite.config.ts) did not serve ${ORIGIN}/bombadil.html within 30 seconds`
    )
  } catch (error) {
    // Whatever went wrong, no Vite outlives it.
    server.kill()
    throw error
  }
}

const bombadil = (args, chrome) =>
  spawnSync(process.execPath, [BOMBADIL, ...args], {
    cwd: ROOT,
    // Bombadil warns on every reload it makes; RUST_LOG=warn shows those again.
    env: { RUST_LOG: 'error', ...process.env, CHROME: chrome.path },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  })

const readTraceFile = (file) => ({
  file: path.relative(ROOT, file),
  ...readTrace(
    spawnSync(process.execPath, [BOMBADIL, 'trace', file], {
      cwd: ROOT,
      // The reader only warns about a trace that was cut off.
      env: { ...process.env, RUST_LOG: 'warn' },
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    })
  ),
})

/** Runs a spec on a fixture's page. `wanted` is the fixture the spec expects there. */
const runFixture = (fixture, { spec, chrome, outputDirectory, mode, wanted = fixture.id }) => {
  const strict = process.env.PBT_INCLUDE_KNOWN_BUGS === '1'
  const url = `${ORIGIN}/bombadil.html?fixture=${fixture.id}${strict ? '&strict=1' : ''}`
  const output = path.join(outputDirectory, `${fixture.id}.bin`)
  const time =
    mode === 'control' ? '20s' : (process.env.BOMBADIL_TIME ?? (mode === 'smoke' ? '30s' : '2m'))
  const args = [
    'browser',
    ...(mode === 'fuzz'
      ? [
          'fuzz',
          // Swarm testing enables a different subset of the actions in each run.
          '--swarm',
          '--time-limit-fuzz',
          time,
          '--time-limit-run',
          process.env.BOMBADIL_RUN_TIME ?? '30s',
        ]
      : ['test', '--time-limit', time]),
    ...(mode === 'control' ? ['--exit-on-violation'] : []),
    '--headless',
    ...(chrome.headlessShell ? ['--chrome-variant', 'headless-shell'] : []),
    // `fixtureMounts` (bombadil/mount.ts) compares it with the fixture on the page.
    '--cookie',
    `bombadil-fixture=${wanted}`,
  ]
  console.log(`\n── ${fixture.id} (${time}) ${url}`)
  const result = bombadil([...args, '--output-path', output, url, spec], chrome)
  const errors = result.stderr.trim()
  if (errors !== '') {
    // The message, without the spec engine's stack frames.
    const lines = errors.split('\n').filter((line) => !/^\s*at /.test(line))
    console.log(lines.slice(0, 5).join('\n'))
  }
  const files =
    mode === 'fuzz'
      ? readdirSync(outputDirectory)
          .filter((name) => name.startsWith(`${fixture.id}-`) && name.endsWith('.bin'))
          .map((name) => path.join(outputDirectory, name))
      : [output].filter((file) => existsSync(file))
  const traces = files.map((file) => readTraceFile(file))
  const violated = [...new Set(traces.flatMap((trace) => trace.violated))].toSorted((left, right) =>
    left.localeCompare(right)
  )
  return {
    fixture,
    traces,
    // What a smoke run has to violate is no finding.
    violated: violated.filter((name) => mode !== 'smoke' || !SMOKE_EVIDENCE.has(name)),
    failure:
      (mode === 'fuzz' ? campaignFailure(result.stdout) : null) ??
      runFailure(
        result.status,
        traces,
        new Set([...SMOKE_EVIDENCE.keys(), ...Object.values(fixture.expected).flat()])
      ) ??
      (mode === 'smoke' ? smokeFailure(violated) : null),
  }
}

const verdictOf = ({ failure, surprises, violated, bugs }) => {
  if (failure !== null) {
    return `RUN FAILED: ${failure}`
  }
  if (surprises.length > 0) {
    return 'NEW VIOLATIONS'
  }
  if (violated.length > 0) {
    return `known bugs only (${bugs.join(', ')})`
  }
  return 'clean'
}

const main = async () => {
  if (options.smoke && options.fuzz) {
    // A campaign leaves some actions out of each run, and the smoke spec needs them all.
    throw new Error('--smoke is a single run, so it does not go with --fuzz.')
  }
  const platform = `${process.platform}-${process.arch}`
  if (!PLATFORMS.has(platform)) {
    throw new Error(
      `Bombadil does not run on ${platform}: @antithesishq/bombadil ships binaries for ` +
        'Linux x64, Linux arm64 and Apple Silicon macOS only.'
    )
  }
  const selected = options.smoke
    ? FIXTURES.filter(({ id }) => id === 'default')
    : options.fixture === undefined
      ? FIXTURES
      : options.fixture.map((id) => {
          const fixture = FIXTURES.find((candidate) => candidate.id === id)
          if (fixture === undefined) {
            throw new Error(
              `Unknown fixture ${id}. Fixtures: ${FIXTURES.map((f) => f.id).join(', ')}`
            )
          }
          return fixture
        })
  const spec = options.smoke ? 'bombadil/smoke.spec.ts' : 'bombadil/mentions.spec.ts'
  const chrome = findChrome()
  const outputDirectory = path.join(
    ROOT,
    'report/bombadil',
    new Date().toISOString().replaceAll(/[:.]/g, '-')
  )
  mkdirSync(outputDirectory, { recursive: true })
  console.log(`Chrome: ${chrome.path}`)
  const stopServer = await startServer()
  const results = []
  try {
    if (options.smoke) {
      // A mount check that accepts any page would make every run below, and every other, clean.
      const other = FIXTURES.find(({ id }) => id === 'async')
      const run = { spec, chrome, outputDirectory, mode: 'control', wanted: 'default' }
      const { failure, violated } = runFixture(other, run)
      if (failure !== null || !violated.includes('fixtureMounts')) {
        throw new Error(
          `${spec} did not refuse the ${other.id} fixture in place of default` +
            `${failure === null ? '' : ` (${failure})`}, so fixtureMounts checks nothing.`
        )
      }
      console.log('Refused, as it should be')
    }
    const mode = options.smoke ? 'smoke' : options.fuzz ? 'fuzz' : 'test'
    for (const fixture of selected) {
      results.push(runFixture(fixture, { spec, chrome, outputDirectory, mode }))
    }
  } finally {
    stopServer()
  }

  console.log('\nSummary')
  let unexpected = false
  for (const { fixture, traces, violated, failure } of results) {
    const expected = new Set(Object.values(fixture.expected).flat())
    const bugs = Object.keys(fixture.expected)
    const surprises = violated.filter((name) => !expected.has(name))
    const missing = [...expected].filter((name) => !violated.includes(name))
    unexpected ||= failure !== null || surprises.length > 0
    const verdict = verdictOf({ failure, surprises, violated, bugs })
    console.log(`  ${fixture.id.padEnd(20)} ${verdict}`)
    if (violated.length > 0) {
      console.log(`    violated: ${violated.join(', ')}`)
    }
    if (missing.length > 0 && !options.smoke) {
      console.log(`    expected but not seen this time: ${missing.join(', ')}`)
    }
    for (const { file } of traces.filter((trace) =>
      trace.violated.some((name) => violated.includes(name))
    )) {
      console.log(`    inspect:  pnpm exec bombadil browser inspect ${file}`)
    }
  }
  process.exitCode = unexpected ? 1 : 0
}

try {
  await main()
} catch (error) {
  // The runner's own errors explain themselves: no stack trace.
  console.error(`\nbombadil-run: ${error.message}`)
  process.exitCode = 1
}

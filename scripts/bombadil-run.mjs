#!/usr/bin/env node
// Runs Bombadil (bombadil/mentions.spec.ts) against each fixture of the
// harness page, demo/bombadil.html, and summarises the violations.
//
//   pnpm test:bombadil                      every fixture, 2 minutes each
//   pnpm test:bombadil --fixture default    one fixture (repeat the flag for more)
//   pnpm test:bombadil --smoke              bombadil/smoke.spec.ts on `default`
//   pnpm test:bombadil --fuzz               a fuzzing campaign per fixture instead of one run
//
// Environment:
//   BOMBADIL_TIME            time per fixture (default 2m)
//   BOMBADIL_RUN_TIME        with --fuzz, time per run (default 30s)
//   PBT_INCLUDE_KNOWN_BUGS=1 opens the page with &strict=1: properties check
//                            known bugs too (see the spec)
//   CHROME                   the Chrome to drive; by default Playwright's, else the system's
//
// Needs Linux (x64 or arm64) or Apple Silicon macOS: @antithesishq/bombadil ships binaries
// for those only, not for Windows or Intel macOS. Also needs a Chromium (Playwright's, or
// CHROME) and Node 22.18 or later, which runs the fixtures file as TypeScript.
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
const ORIGIN = `http://localhost:${PORT}`
// The platforms @antithesishq/bombadil 0.9.0 ships a binary for (its bin/bombadil.js).
const PLATFORMS = new Set(['linux-x64', 'linux-arm64', 'darwin-arm64'])

const { values: options } = parseArgs({
  options: {
    fixture: { type: 'string', multiple: true },
    smoke: { type: 'boolean', default: false },
    fuzz: { type: 'boolean', default: false },
  },
})

const loadFixtures = async () => {
  try {
    const { FIXTURES } = await import(path.join(ROOT, 'demo/src/bombadil/fixtures.ts'))
    return FIXTURES
  } catch (error) {
    throw new Error(
      `Cannot load demo/src/bombadil/fixtures.ts (${error.message}). ` +
        'This needs a Node that runs TypeScript files (22.18 or later).'
    )
  }
}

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
  const checkout = /<meta name="bombadil-checkout" content="([^"]*)"/.exec(html)?.[1]
  if (checkout === undefined) {
    return { kind: 'foreign' }
  }
  const served = decodeURIComponent(checkout)
  return served === ROOT ? { kind: 'ours' } : { kind: 'other', checkout: served }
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
  const exited = new Promise((resolve) => {
    server.once('exit', (code, signal) => resolve(signal ?? `code ${code}`))
    server.once('error', (error) => resolve(error.message))
  })
  let exit = null
  void exited.then((reason) => {
    exit = reason
  })
  const failed = (message) => {
    server.kill()
    const log = output.trim()
    return new Error(log === '' ? message : `${message}. Vite said:\n${log}`)
  }
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (exit !== null) {
      throw failed(`Vite (demo/vite.config.ts) exited (${exit}) before serving ${ORIGIN}`)
    }
    const served = await probeServer()
    if (served.kind === 'ours') {
      return () => server.kill()
    }
    if (served.kind !== 'none') {
      throw failed(refuseServer(served).message)
    }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 250))])
  }
  throw failed(`Vite (demo/vite.config.ts) did not serve ${ORIGIN}/bombadil.html within 30 seconds`)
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

/**
 * The names of the properties a trace (or each trace of a campaign) violates, and why a
 * trace could not be read, if one could not: a run is only as clean as its traces.
 */
const readTraces = (traces) => {
  const names = new Set()
  for (const trace of traces) {
    const result = spawnSync(process.execPath, [BOMBADIL, 'trace', trace], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    })
    if (result.error !== undefined || result.status !== 0) {
      const reason = result.error?.message ?? `it exited with ${result.status ?? result.signal}`
      const detail = (result.stderr ?? '').trim().split('\n')[0] ?? ''
      return {
        violated: [],
        traceError: `cannot read ${path.relative(ROOT, trace)}: ${reason}${detail === '' ? '' : ` (${detail})`}`,
      }
    }
    for (const match of result.stdout.matchAll(/violated: (.+)$/gm)) {
      for (const name of match[1].matchAll(/"([^"]+)"/g)) {
        names.add(name[1])
      }
    }
  }
  return {
    violated: [...names].toSorted((left, right) => left.localeCompare(right)),
    traceError: null,
  }
}

const runFixture = (fixture, spec, chrome, outputDirectory) => {
  const strict = process.env.PBT_INCLUDE_KNOWN_BUGS === '1'
  const url = `${ORIGIN}/bombadil.html?fixture=${fixture.id}${strict ? '&strict=1' : ''}`
  const output = path.join(outputDirectory, `${fixture.id}.bin`)
  const time = process.env.BOMBADIL_TIME ?? '2m'
  const browserOptions = [
    '--headless',
    ...(chrome.headlessShell ? ['--chrome-variant', 'headless-shell'] : []),
  ]
  const args = options.fuzz
    ? [
        'browser',
        'fuzz',
        ...browserOptions,
        // Swarm testing enables a different subset of the actions in each run.
        '--swarm',
        '--time-limit-fuzz',
        time,
        '--time-limit-run',
        process.env.BOMBADIL_RUN_TIME ?? '30s',
      ]
    : ['browser', 'test', ...browserOptions, '--time-limit', time]
  console.log(`\n── ${fixture.id} (${time}) ${url}`)
  const result = bombadil([...args, '--output-path', output, url, spec], chrome)
  const errors = result.stderr.trim()
  if (errors !== '') {
    // The message, without the spec engine's stack frames.
    const lines = errors.split('\n').filter((line) => !/^\s*at /.test(line))
    console.log(lines.slice(0, 5).join('\n'))
  }
  const traces = options.fuzz
    ? readdirSync(outputDirectory)
        .filter((name) => name.startsWith(`${fixture.id}-`) && name.endsWith('.bin'))
        .map((name) => path.join(outputDirectory, name))
    : [output].filter((trace) => existsSync(trace))
  return {
    fixture,
    status: result.status,
    // A page that cannot render offers nothing to do, and Bombadil stops there.
    noActions: errors.includes('no actions available'),
    traces,
    ...readTraces(traces),
  }
}

/**
 * Why a run's result can't be trusted, or null. Bombadil exits 0 when every property held,
 * 2 when one was violated, and 1 when the run itself failed. A violation is only reported
 * through its trace, so a violation without a readable trace that names it is a failed run,
 * never a clean one.
 */
const runFailure = ({ status, noActions, traces, violated, traceError }) => {
  if (status === null) {
    return 'Bombadil was stopped by a signal'
  }
  if (traceError !== null) {
    return traceError
  }
  if (!options.fuzz && traces.length === 0) {
    return 'Bombadil wrote no trace'
  }
  if (status === 2 && violated.length === 0) {
    return 'Bombadil reported a violation, but no trace names one'
  }
  // A page that cannot render: Bombadil stops with the violations it saw.
  if (status === 1 && !(noActions && violated.length > 0)) {
    return 'Bombadil exited with 1, so the run itself failed (its errors are above)'
  }
  if (![0, 1, 2].includes(status)) {
    return `Bombadil exited with ${status}`
  }
  return null
}

const main = async () => {
  const platform = `${process.platform}-${process.arch}`
  if (!PLATFORMS.has(platform)) {
    throw new Error(
      `Bombadil does not run on ${platform}: @antithesishq/bombadil ships binaries for ` +
        'Linux x64, Linux arm64 and Apple Silicon macOS only.'
    )
  }
  const fixtures = await loadFixtures()
  const selected = options.smoke
    ? fixtures.filter(({ id }) => id === 'default')
    : options.fixture === undefined
      ? fixtures
      : options.fixture.map((id) => {
          const fixture = fixtures.find((candidate) => candidate.id === id)
          if (fixture === undefined) {
            throw new Error(
              `Unknown fixture ${id}. Fixtures: ${fixtures.map((f) => f.id).join(', ')}`
            )
          }
          return fixture
        })
  const spec = options.smoke ? 'bombadil/smoke.spec.ts' : 'bombadil/mentions.spec.ts'
  const chrome = findChrome()
  const outputDirectory = path.join(
    ROOT,
    'report/bombadil',
    new Date().toISOString().replace(/[:.]/g, '-')
  )
  mkdirSync(outputDirectory, { recursive: true })
  console.log(`Chrome: ${chrome.path}`)
  const stopServer = await startServer()
  const results = []
  try {
    for (const fixture of selected) {
      results.push(runFixture(fixture, spec, chrome, outputDirectory))
    }
  } finally {
    stopServer()
  }

  console.log('\nSummary')
  let unexpected = false
  for (const result of results) {
    const { fixture, traces, violated } = result
    const expected = new Set(Object.values(fixture.expected).flat())
    const bugs = Object.keys(fixture.expected)
    const surprises = violated.filter((name) => !expected.has(name))
    const missing = [...expected].filter((name) => !violated.includes(name))
    const failure = runFailure(result)
    unexpected ||= failure !== null || surprises.length > 0
    const verdict =
      failure !== null
        ? `RUN FAILED: ${failure}`
        : surprises.length > 0
          ? 'NEW VIOLATIONS'
          : violated.length > 0
            ? `known bugs only (${bugs.join(', ')})`
            : 'clean'
    console.log(`  ${fixture.id.padEnd(20)} ${verdict}`)
    if (violated.length > 0) {
      console.log(`    violated: ${violated.join(', ')}`)
    }
    if (missing.length > 0 && !options.smoke) {
      console.log(`    expected but not seen this time: ${missing.join(', ')}`)
    }
    for (const trace of violated.length > 0 ? traces : []) {
      console.log(`    inspect:  pnpm exec bombadil browser inspect ${path.relative(ROOT, trace)}`)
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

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
      for (const name of ['chrome-headless-shell', 'chrome-headless-shell.exe']) {
        const candidate = path.join(shellDirectory, entry, name)
        if (existsSync(candidate)) {
          return { path: candidate, headlessShell: true }
        }
      }
    }
  } catch {
    // No Playwright: fall through to the system's Chrome.
  }
  const system = {
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    linux: '/usr/bin/google-chrome',
    win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  }[process.platform]
  if (system && existsSync(system)) {
    return { path: system, headlessShell: false }
  }
  throw new Error('No Chrome found: set CHROME, or run `pnpm exec playwright install chromium`.')
}

const serverResponds = async () => {
  try {
    const response = await fetch(`${ORIGIN}/bombadil.html`)
    return response.ok
  } catch {
    return false
  }
}

/** Starts `pnpm demo` unless something already serves the harness page. */
const startServer = async () => {
  if (await serverResponds()) {
    console.log(`Using the server already at ${ORIGIN}`)
    return () => {}
  }
  const server = spawn(
    process.execPath,
    [VITE, '--config', 'demo/vite.config.ts', '--strictPort'],
    { cwd: ROOT, stdio: 'ignore' }
  )
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await serverResponds()) {
      return () => server.kill()
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  server.kill()
  throw new Error(`pnpm demo did not serve ${ORIGIN}/bombadil.html within 30 seconds`)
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

/** The names of the properties a trace (or each trace of a campaign) violates. */
const violatedProperties = (traces) => {
  const names = new Set()
  for (const trace of traces) {
    const output = spawnSync(process.execPath, [BOMBADIL, 'trace', trace], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    }).stdout
    for (const match of output.matchAll(/violated: (.+)$/gm)) {
      for (const name of match[1].matchAll(/"([^"]+)"/g)) {
        names.add(name[1])
      }
    }
  }
  return [...names].toSorted((left, right) => left.localeCompare(right))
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
  // Exit 2: a property was violated; 1: the run stalled or failed.
  return {
    fixture,
    status: result.status,
    // A page that cannot render offers nothing to do, and Bombadil stops there.
    noActions: errors.includes('no actions available'),
    traces,
    violated: violatedProperties(traces),
  }
}

const main = async () => {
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
  for (const { fixture, status, noActions, traces, violated } of results) {
    const expected = new Set(Object.values(fixture.expected).flat())
    const bugs = Object.keys(fixture.expected)
    const surprises = violated.filter((name) => !expected.has(name))
    const missing = [...expected].filter((name) => !violated.includes(name))
    const failed = status === null || (status === 1 && !(noActions && violated.length > 0))
    unexpected ||= failed || surprises.length > 0
    const verdict = failed
      ? 'RUN FAILED'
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

await main()

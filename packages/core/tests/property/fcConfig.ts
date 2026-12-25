import * as fc from 'fast-check'
import { readEnv, readInteger } from './env'

// Shared fast-check settings for every property suite (jsdom and browser).
//
// FC_NUM_RUNS   runs per property (default 100; `pnpm test:property:deep` uses 5000)
// FC_SEED       replay a reported failure: copy the seed from the failure message
// FC_PATH       replay a reported failure: copy the path from the failure message. It fits
//               only the property that printed it, so select that one with
//               `-t '<failing test>'`; any other can fail with "Unable to replay"
// FC_REPLAY_PATH  replay an `fc.commands` failure (not the async scheduler property, which
//               has no command path): copy the replayPath from the `/*replayPath="…"*/`
//               comment after its command list; with FC_SEED and FC_PATH it replays the
//               minimised sequence on the first run
// FC_VERBOSE    1 or 2 for fast-check's verbose failure reports
// FC_BROWSER_NUM_RUNS  runs per browser-mode property (default 25)

const DEFAULT_NUM_RUNS = 100
export const NUM_RUNS = readInteger('FC_NUM_RUNS') ?? DEFAULT_NUM_RUNS

// Vitest's default test timeout, and the one `pnpm test:property:deep` sets with
// --testTimeout: a run budget above the default gets the deep one.
const TEST_TIMEOUT = NUM_RUNS > DEFAULT_NUM_RUNS ? 60_000 : 5000

const seed = readInteger('FC_SEED')
const path = readEnv('FC_PATH')
const verbose = readInteger('FC_VERBOSE')

fc.configureGlobal({
  numRuns: NUM_RUNS,
  ...(seed === undefined ? {} : { seed }),
  ...(path === undefined ? {} : { path }),
  ...(verbose === undefined ? {} : { verbose }),
})

const replayPath = readEnv('FC_REPLAY_PATH')

/**
 * Constraints for `fc.commands`, with FC_REPLAY_PATH forwarded: a seed and path alone
 * cannot replay a shrunk command sequence (fast-check reports "Unable to replay").
 */
export const commandsConstraints = (constraints: fc.CommandsContraints): fc.CommandsContraints =>
  replayPath === undefined ? constraints : { ...constraints, replayPath }

/** Scales a run budget for expensive properties (rendering, model runs). */
export const scaledRuns = (fraction: number, minimum = 10): number =>
  Math.max(minimum, Math.round(NUM_RUNS * fraction))

/**
 * A Vitest timeout that grows with the run budget, for properties whose runs are
 * slow (model runs, rendering): `msPerRun` is a generous estimate of one run. It is
 * never shorter than the timeout every other test gets, so an estimate cannot make a
 * slow property's budget tighter than the default's.
 */
export const propertyTimeout = (msPerRun: number): number =>
  Math.max(TEST_TIMEOUT, Math.round(NUM_RUNS * msPerRun))

/** The run budget for properties in Vitest browser mode, where every run drives a real page. */
export const BROWSER_NUM_RUNS = readInteger('FC_BROWSER_NUM_RUNS') ?? 25

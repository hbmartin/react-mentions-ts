// What the Bombadil runner (bombadil-run.mjs) reads: whose harness a server serves, and
// whether a run's traces make its result one to trust. Kept apart so that tests reach it.

/** The checkout whose harness page this is (demo/vite.config.ts names it), or null. */
export const checkoutOf = (page: string): string | null => {
  const marker = /<meta name="bombadil-checkout" content="([^"]*)"/.exec(page)?.[1]
  try {
    return marker === undefined ? null : decodeURIComponent(marker)
  } catch {
    // Malformed, so our config did not write it.
    return null
  }
}

/** How `bombadil trace` ended, and what it printed. */
export interface ReaderResult {
  readonly status: number | null
  readonly signal: string | null
  readonly error?: Error
  readonly stdout: string
  readonly stderr: string
}

export interface TraceReport {
  /** The names of the properties the run violated. */
  readonly violated: readonly string[]
  /** The error that ended the run, if one did. */
  readonly runError: string | null
  /** Why the trace does not hold a whole run, or null. */
  readonly incomplete: string | null
}

const incompleteReason = ({
  status,
  signal,
  error,
  stdout,
  stderr,
}: ReaderResult): string | null => {
  const failure = error?.message ?? (status === 0 ? null : `it exited with ${status ?? signal}`)
  if (failure !== null) {
    const detail = stderr.trim().split('\n')[0]
    const suffix = detail === '' ? '' : ` (${detail})`
    return `the reader failed: ${failure}${suffix}`
  }
  if (stderr.includes('trace was not finished')) {
    return 'it was cut off before its end'
  }
  return /^#\d+\s/m.test(stdout) ? null : 'it holds no state'
}

const runErrorOf = (stdout: string): string | null => {
  for (const line of stdout.split(/\r?\n/)) {
    if (!/^end[ \t]/.test(line)) {
      continue
    }
    // After an action that no state followed, the line names that action first.
    const match = /[ \t]the run errored: (.+)$/.exec(line)
    if (match !== null) {
      return match[1]
    }
  }
  return null
}

/**
 * Reads one trace's report. The reader exits 0 on a trace that was cut off, and only warns, so
 * its log level must show warnings. (A fuzz run that reached its time limit has no `end` line,
 * so a missing one says nothing.)
 */
export const readTrace = (result: ReaderResult): TraceReport => {
  const { stdout } = result
  const names = new Set<string>()
  for (const [, list] of stdout.matchAll(/violated: (.+)$/gm)) {
    for (const [, name] of list.matchAll(/"([^"]+)"/g)) {
      names.add(name)
    }
  }
  return {
    violated: [...names].toSorted((left, right) => left.localeCompare(right)),
    runError: runErrorOf(stdout),
    incomplete: incompleteReason(result),
  }
}

/**
 * Why a fuzzing campaign stopped early, from what it printed, or null when it reached its time
 * limit with every worker. A worker that can't start a browser leaves no trace of it, and the exit status still
 * tells only whether the runs before it saw a violation.
 */
export const campaignFailure = (stdout: string): string | null =>
  /^Session initialization failed: .+$/m.exec(stdout)?.[0] ??
  /^Fuzzing stopped .+$/m.exec(stdout)?.[0] ??
  (stdout.includes('Fuzzing finished after time limit')
    ? null
    : 'the campaign did not reach its time limit')

/**
 * The properties of bombadil/smoke.spec.ts that a smoke run has to violate, and what each
 * violation shows to work. A run that never reached the editor, or ended before it could,
 * violates nothing, just as a run that found nothing wrong.
 */
export const SMOKE_EVIDENCE: ReadonlyMap<string, string> = new Map([
  ['typingNeverWorks', 'typing'],
  ['arrowLeftNeverWorks', 'ArrowLeft'],
  ['arrowDownNeverWorks', 'ArrowDown'],
])

/** Which interactions a smoke run did not see work in the editor, or null. */
export const smokeFailure = (violated: readonly string[]): string | null => {
  const unseen = [...SMOKE_EVIDENCE].filter(([name]) => !violated.includes(name))
  return unseen.length === 0
    ? null
    : `the run never saw ${unseen.map(([, interaction]) => interaction).join(', ')} work`
}

/**
 * Why a run's result can't be trusted, or null. Bombadil exits 0 when every property held,
 * 2 when one was violated, and 1 when the run itself failed. A violation is only reported
 * through its trace, so a violation without a trace that names it is a failed run, never a
 * clean one. A campaign with a violation exits 2 even when some of its runs failed. `expected`
 * names the violations that do not fail a run by themselves.
 */
export const runFailure = (
  status: number | null,
  traces: ReadonlyArray<TraceReport & { readonly file: string }>,
  expected: ReadonlySet<string> = new Set()
): string | null => {
  if (status === null) {
    return 'Bombadil was stopped by a signal'
  }
  if (traces.length === 0) {
    return 'Bombadil wrote no trace'
  }
  const incomplete = traces.find((trace) => trace.incomplete !== null)
  if (incomplete !== undefined) {
    return `cannot trust ${incomplete.file}: ${incomplete.incomplete}`
  }
  // A page that cannot render offers nothing to do, and Bombadil stops with what it saw. That
  // is excused only beside a violation that fails the run anyway.
  const stopped = ({ runError, violated }: TraceReport) =>
    runError === 'no actions available' && violated.some((name) => !expected.has(name))
  const failed = traces.filter((trace) => trace.runError !== null && !stopped(trace))
  if (failed.length > 0) {
    return `${failed.length} of ${traces.length} run(s) failed: ${failed[0].runError}`
  }
  if (status === 2 && traces.every(({ violated }) => violated.length === 0)) {
    return 'Bombadil reported a violation, but no trace names one'
  }
  if (status === 1 && !traces.some((trace) => stopped(trace))) {
    return 'Bombadil exited with 1, so the run itself failed (its errors are above)'
  }
  return [0, 1, 2].includes(status) ? null : `Bombadil exited with ${status}`
}

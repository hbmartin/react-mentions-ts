import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseJsonc } from 'jsonc-parser'

interface HealthFindingItem {
  readonly rule: string
  readonly severity?: string
  readonly location: { readonly path: string; readonly line: number }
  readonly details?: {
    readonly name?: string
    readonly cyclomatic?: number
    readonly cognitive?: number
    readonly problem?: string
    readonly token?: string
  }
}

interface ThresholdOverrideMatch {
  readonly status?: string
  readonly override_index: number
  readonly path?: string
  readonly function?: string
  readonly configured_thresholds?: {
    readonly max_cyclomatic?: number
    readonly max_cognitive?: number
  }
  readonly metrics?: {
    readonly cyclomatic?: number
    readonly cognitive?: number
  }
}

interface HealthSummary {
  readonly functions_analyzed: number
  readonly max_cyclomatic_threshold: number
  readonly max_cognitive_threshold: number
}

interface HealthReportPayload {
  readonly findings: ReadonlyArray<HealthFindingItem>
  readonly summary: HealthSummary
  readonly threshold_overrides?: ReadonlyArray<ThresholdOverrideMatch>
}

interface HealthEvaluationOptions {
  readonly status: 0 | 1
  readonly stderr: string
  readonly expectedOverridesCount: number
}

interface HealthEvaluationResult {
  readonly exitCode: 0 | 1
  readonly stdout: string | null
  readonly stderr: string
  readonly problems: string[]
}

const MEASURES = [
  {
    threshold: 'max_cyclomatic',
    summaryThreshold: 'max_cyclomatic_threshold',
    metric: 'cyclomatic',
    setting: 'maxCyclomatic',
  },
  {
    threshold: 'max_cognitive',
    summaryThreshold: 'max_cognitive_threshold',
    metric: 'cognitive',
    setting: 'maxCognitive',
  },
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isHealthReport = (value: unknown): value is HealthReportPayload => {
  if (!isRecord(value) || !Array.isArray(value.findings) || !isRecord(value.summary)) {
    return false
  }
  const { summary } = value
  return (
    typeof summary.functions_analyzed === 'number' &&
    typeof summary.max_cyclomatic_threshold === 'number' &&
    typeof summary.max_cognitive_threshold === 'number'
  )
}

const formatHealthFinding = ({ rule, location, details }: HealthFindingItem): string => {
  const prefix = `${location.path}:${String(location.line)}`
  if (details?.cyclomatic !== undefined || details?.cognitive !== undefined) {
    const name = details.name ?? '<anonymous>'
    return (
      `${prefix} ${name}: ${rule} ` +
      `(cyclomatic ${String(details.cyclomatic)}, cognitive ${String(details.cognitive)})`
    )
  }
  if (details?.problem !== undefined) {
    const token = details.token !== undefined && details.token !== '' ? ` (${details.token})` : ''
    return `${prefix} ${rule}: ${details.problem}${token}`
  }
  return `${prefix} ${rule}`
}

const groupByOverrideIndex = (
  matches: ReadonlyArray<ThresholdOverrideMatch>
): Map<number, ThresholdOverrideMatch[]> => {
  const groups = new Map<number, ThresholdOverrideMatch[]>()
  for (const match of matches) {
    const existing = groups.get(match.override_index)
    if (existing === undefined) {
      groups.set(match.override_index, [match])
    } else {
      existing.push(match)
    }
  }
  return groups
}

const evaluateOverrideGroup = (
  covered: ReadonlyArray<ThresholdOverrideMatch>,
  summary: HealthSummary,
  status: 0 | 1
): string[] => {
  const matched = covered.filter((row) => row.status !== 'no_match' && row.metrics !== undefined)
  if (matched.length === 0) {
    return []
  }
  // When every matched row is stale and fallow exited 1, fallow's failOnStaleThresholdOverride
  // gate already printed "Fix: remove the entry." on stderr.
  if (status === 1 && matched.every((row) => row.status === 'stale')) {
    return []
  }

  const [{ configured_thresholds: configured, path: filePath = '<unknown>', function: name }] =
    matched
  const target = name !== undefined && name !== '' ? `${filePath} ${name}` : filePath
  const evaluated = MEASURES.flatMap(({ threshold, summaryThreshold, metric, setting }) => {
    const ceiling = configured?.[threshold]
    if (ceiling === undefined) {
      return []
    }
    const measured = Math.max(...matched.map((row) => row.metrics?.[metric] ?? 0))
    return [{ setting, ceiling, measured, isNeeded: measured > summary[summaryThreshold] }]
  })

  if (evaluated.length > 0 && evaluated.every((item) => !item.isNeeded)) {
    return [`${target}: remove thresholdOverrides entry in .fallowrc.jsonc`]
  }

  const problems: string[] = []
  for (const { setting, ceiling, measured, isNeeded } of evaluated) {
    if (ceiling > measured) {
      const fix = isNeeded
        ? `lower ${setting} from ${String(ceiling)} to ${String(measured)}`
        : `remove ${setting}`
      problems.push(`${target}: ${fix} in .fallowrc.jsonc`)
    }
  }
  return problems
}

export const countConfiguredThresholdOverrides = (configText: string): number => {
  const parsed: unknown = parseJsonc(configText)
  if (!isRecord(parsed) || !isRecord(parsed.health)) {
    return 0
  }
  return Array.isArray(parsed.health.thresholdOverrides)
    ? parsed.health.thresholdOverrides.length
    : 0
}

export const evaluateHealthReport = (
  report: unknown,
  options: HealthEvaluationOptions
): HealthEvaluationResult => {
  if (!isHealthReport(report)) {
    throw new Error('fallow health returned an unexpected JSON shape. Has its JSON format changed?')
  }

  const matches = report.threshold_overrides ?? []
  if (options.expectedOverridesCount > 0 && matches.length === 0) {
    throw new Error('fallow health matched no threshold override. Has its JSON format changed?')
  }

  const findingProblems = report.findings
    .filter((finding) => finding.severity === undefined || finding.severity === 'error')
    .map((finding) => formatHealthFinding(finding))

  const ceilingProblems: string[] = []
  for (const covered of groupByOverrideIndex(matches).values()) {
    ceilingProblems.push(...evaluateOverrideGroup(covered, report.summary, options.status))
  }

  const problems = [...findingProblems, ...ceilingProblems]
  const failed = options.status === 1 || problems.length > 0
  return {
    exitCode: failed ? 1 : 0,
    stdout: failed
      ? null
      : `No function is over its complexity limit (${String(report.summary.functions_analyzed)} analyzed)\n`,
    stderr: options.status === 1 ? options.stderr : '',
    problems,
  }
}

export const runFallowComplexityCli = (
  rootDir = fileURLToPath(new URL('..', import.meta.url))
): 0 | 1 => {
  // The fallow this repository installs, whatever the PATH holds.
  const fallow = path.join(rootDir, 'node_modules', 'fallow', 'bin', 'fallow')
  const configPath = path.join(rootDir, '.fallowrc.jsonc')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- rooted at repository config path
  const expectedOverridesCount = countConfiguredThresholdOverrides(readFileSync(configPath, 'utf8'))
  const result = spawnSync(
    process.execPath,
    [fallow, 'health', '--complexity', '--format', 'json', '--quiet'],
    {
      // eslint-disable-next-line code-complete/enforce-meaningful-names -- Node child_process option name.
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }
  )
  if (result.error) {
    throw result.error
  }
  // 0 and 1 are verdicts. Anything else is a run that failed, such as one on an invalid config.
  if (result.status !== 0 && result.status !== 1) {
    const exitInfo = `status=${String(result.status)} signal=${String(result.signal)}`
    const output = (result.stderr || result.stdout).trim()
    throw new Error(`fallow health failed (${exitInfo})${output ? `: ${output}` : ''}`)
  }

  const parsed: unknown = JSON.parse(result.stdout)
  const evaluation = evaluateHealthReport(parsed, {
    status: result.status,
    stderr: result.stderr,
    expectedOverridesCount,
  })

  if (evaluation.stderr !== '') {
    process.stderr.write(evaluation.stderr)
  }
  for (const problem of evaluation.problems) {
    process.stderr.write(`${problem}\n`)
  }
  if (evaluation.stdout !== null) {
    process.stdout.write(evaluation.stdout)
  }
  return evaluation.exitCode
}

#!/usr/bin/env node

// The complexity half of `pnpm fallow`. It runs `fallow health`, prints only what fails, without
// the long report that comes with it, and adds one check: a ceiling in .fallowrc.jsonc's
// `health.thresholdOverrides` may not be higher than the functions it covers need. fallow itself
// fails only once a ceiling is not needed at all.

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const MEASURES = [
  { threshold: 'max_cyclomatic', metric: 'cyclomatic', setting: 'maxCyclomatic' },
  { threshold: 'max_cognitive', metric: 'cognitive', setting: 'maxCognitive' },
]

// The fallow this repository installs, whatever the PATH holds.
const fallow = fileURLToPath(new URL('../node_modules/fallow/bin/fallow', import.meta.url))
const result = spawnSync(process.execPath, [fallow, 'health', '--format', 'json', '--quiet'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
if (result.error) {
  throw result.error
}
// 0 and 1 are verdicts. Anything else is a run that failed, such as one on an invalid config.
if (result.status !== 0 && result.status !== 1) {
  throw new Error(`fallow health failed: ${result.stderr || result.stdout}`)
}

const { findings, summary, threshold_overrides: matches = [] } = JSON.parse(result.stdout)
if (matches.length === 0) {
  throw new Error('fallow health matched no threshold override. Has its JSON format changed?')
}

const problems = findings.map(
  ({ rule, location, details }) =>
    `${location.path}:${location.line} ${details.name}: ${rule} ` +
    `(cyclomatic ${details.cyclomatic}, cognitive ${details.cognitive})`
)

// An override covers every function in its files that has its name.
for (const covered of Map.groupBy(matches, (match) => match.override_index).values()) {
  const [{ configured_thresholds: configured, path, function: name }] = covered
  for (const { threshold, metric, setting } of MEASURES) {
    const ceiling = configured?.[threshold]
    const measured = Math.max(...covered.map((match) => match.metrics?.[metric] ?? 0))
    if (ceiling !== undefined && ceiling > measured) {
      const isNeeded = measured > summary[`${threshold}_threshold`]
      const fix = isNeeded ? `lower ${setting} from ${ceiling} to ${measured}` : `remove ${setting}`
      problems.push(`${path} ${name}: ${fix} in .fallowrc.jsonc`)
    }
  }
}

if (result.status === 1) {
  process.stderr.write(result.stderr)
}
for (const problem of problems) {
  console.error(problem)
}
if (result.status === 1 || problems.length > 0) {
  process.exitCode = 1
} else {
  console.log(`No function is over its complexity limit (${summary.functions_analyzed} analyzed)`)
}

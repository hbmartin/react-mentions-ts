import { describe, expect, it } from 'vitest'
import { countConfiguredThresholdOverrides, evaluateHealthReport } from './fallowComplexity'

const baseSummary = {
  functions_analyzed: 420,
  max_cyclomatic_threshold: 20,
  max_cognitive_threshold: 15,
}

describe('countConfiguredThresholdOverrides', () => {
  it('counts thresholdOverrides in JSONC with comments and trailing commas', () => {
    const config = `{
      // comment
      "health": {
        "thresholdOverrides": [
          { "files": ["a.ts"], "functions": ["f"], "maxCognitive": 18, },
          { "files": ["b.ts"], "functions": ["g"], "maxCyclomatic": 22, },
        ],
      },
    }`
    expect(countConfiguredThresholdOverrides(config)).toBe(2)
  })

  it('returns 0 when health or thresholdOverrides is absent or empty', () => {
    expect(countConfiguredThresholdOverrides('{}')).toBe(0)
    expect(countConfiguredThresholdOverrides('{"health": {"thresholdOverrides": []}}')).toBe(0)
  })
})

describe('evaluateHealthReport', () => {
  it('passes when all overrides are tight and there are no findings', () => {
    const result = evaluateHealthReport(
      {
        findings: [],
        summary: baseSummary,
        threshold_overrides: [
          {
            status: 'active',
            override_index: 0,
            path: 'packages/core/src/Highlighter.tsx',
            function: 'findCaret',
            configured_thresholds: { max_cognitive: 17 },
            metrics: { cyclomatic: 14, cognitive: 17 },
          },
        ],
      },
      { status: 0, stderr: '', expectedOverridesCount: 1 }
    )

    expect(result).toEqual({
      exitCode: 0,
      stdout: 'No function is over its complexity limit (420 analyzed)\n',
      stderr: '',
      problems: [],
    })
  })

  it('passes cleanly when no thresholdOverrides are configured', () => {
    const result = evaluateHealthReport(
      { findings: [], summary: baseSummary, threshold_overrides: [] },
      { status: 0, stderr: '', expectedOverridesCount: 0 }
    )

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe('No function is over its complexity limit (420 analyzed)\n')
  })

  it('throws on unexpected schema or missing matches when overrides are configured', () => {
    expect(() =>
      evaluateHealthReport({}, { status: 0, stderr: '', expectedOverridesCount: 0 })
    ).toThrow(/unexpected JSON shape/)

    expect(() =>
      evaluateHealthReport(
        { findings: [], summary: baseSummary, threshold_overrides: [] },
        { status: 0, stderr: '', expectedOverridesCount: 1 }
      )
    ).toThrow(/matched no threshold override/)
  })

  it('formats complexity, invalid-threshold-override, and generic findings without undefined', () => {
    const result = evaluateHealthReport(
      {
        findings: [
          {
            rule: 'high-cyclomatic-complexity',
            severity: 'error',
            location: { path: 'packages/core/src/a.ts', line: 10 },
            details: { name: 'parse', cyclomatic: 24, cognitive: 12 },
          },
          {
            rule: 'invalid-threshold-override',
            severity: 'error',
            location: { path: 'packages/core/src/b.ts', line: 4 },
            details: { problem: 'disabled', token: 'maxCognitive=40' },
          },
          {
            rule: 'long-file',
            severity: 'warn',
            location: { path: 'packages/core/src/c.ts', line: 1 },
          },
          {
            rule: 'custom-error-rule',
            severity: 'error',
            location: { path: 'packages/core/src/d.ts', line: 7 },
          },
        ],
        summary: baseSummary,
        threshold_overrides: [],
      },
      { status: 1, stderr: 'fallow stderr\n', expectedOverridesCount: 0 }
    )

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toBe('fallow stderr\n')
    expect(result.problems).toEqual([
      'packages/core/src/a.ts:10 parse: high-cyclomatic-complexity (cyclomatic 24, cognitive 12)',
      'packages/core/src/b.ts:4 invalid-threshold-override: disabled (maxCognitive=40)',
      'packages/core/src/d.ts:7 custom-error-rule',
    ])
  })

  it('does not fail on warning-only findings when fallow exits 0', () => {
    const result = evaluateHealthReport(
      {
        findings: [
          {
            rule: 'long-file',
            severity: 'warn',
            location: { path: 'packages/core/src/c.ts', line: 1 },
          },
        ],
        summary: baseSummary,
        threshold_overrides: [],
      },
      { status: 0, stderr: '', expectedOverridesCount: 0 }
    )

    expect(result.exitCode).toBe(0)
    expect(result.problems).toEqual([])
  })

  it('skips no_match overrides instead of emitting undefined paths', () => {
    const result = evaluateHealthReport(
      {
        findings: [],
        summary: baseSummary,
        threshold_overrides: [
          {
            status: 'no_match',
            override_index: 0,
            configured_thresholds: { max_cyclomatic: 25 },
          },
        ],
      },
      {
        status: 1,
        stderr: 'thresholdOverrides[0] matches no analyzed file or function.\n',
        expectedOverridesCount: 1,
      }
    )

    expect(result.exitCode).toBe(1)
    expect(result.problems).toEqual([])
    expect(result.stderr).toContain('thresholdOverrides[0] matches no analyzed file or function.')
  })

  it('avoids duplicate or misleading per-key advice when fallow already reported a stale entry', () => {
    const result = evaluateHealthReport(
      {
        findings: [],
        summary: baseSummary,
        threshold_overrides: [
          {
            status: 'stale',
            override_index: 0,
            path: 'packages/core/src/Highlighter.tsx',
            function: 'findCaret',
            configured_thresholds: { max_cognitive: 17 },
            metrics: { cyclomatic: 10, cognitive: 14 },
          },
        ],
      },
      {
        status: 1,
        stderr: 'Stale-threshold-override gate failed: Fix: remove the entry.\n',
        expectedOverridesCount: 1,
      }
    )

    expect(result.exitCode).toBe(1)
    expect(result.problems).toEqual([])
  })

  it('tells callers to remove the whole entry if no ceiling is needed and status is 0', () => {
    const result = evaluateHealthReport(
      {
        findings: [],
        summary: baseSummary,
        threshold_overrides: [
          {
            status: 'stale',
            override_index: 0,
            path: 'packages/core/src/Highlighter.tsx',
            function: 'findCaret',
            configured_thresholds: { max_cognitive: 17 },
            metrics: { cyclomatic: 10, cognitive: 14 },
          },
        ],
      },
      { status: 0, stderr: '', expectedOverridesCount: 1 }
    )

    expect(result.exitCode).toBe(1)
    expect(result.problems).toEqual([
      'packages/core/src/Highlighter.tsx findCaret: remove thresholdOverrides entry in .fallowrc.jsonc',
    ])
  })

  it('lowers needed ceilings and removes unneeded ones on dual-ceiling entries', () => {
    const result = evaluateHealthReport(
      {
        findings: [],
        summary: baseSummary,
        threshold_overrides: [
          {
            status: 'active',
            override_index: 0,
            path: 'packages/core/src/engine/adapter.ts',
            function: 'reconcile',
            configured_thresholds: { max_cyclomatic: 31, max_cognitive: 26 },
            metrics: { cyclomatic: 25, cognitive: 14 },
          },
        ],
      },
      { status: 0, stderr: '', expectedOverridesCount: 1 }
    )

    expect(result.exitCode).toBe(1)
    expect(result.problems).toEqual([
      'packages/core/src/engine/adapter.ts reconcile: lower maxCyclomatic from 31 to 25 in .fallowrc.jsonc',
      'packages/core/src/engine/adapter.ts reconcile: remove maxCognitive in .fallowrc.jsonc',
    ])
  })

  it('takes the max across multiple functions matched by one override', () => {
    const result = evaluateHealthReport(
      {
        findings: [],
        summary: baseSummary,
        threshold_overrides: [
          {
            status: 'stale',
            override_index: 0,
            path: 'packages/core/src/example.ts',
            function: 'run',
            configured_thresholds: { max_cyclomatic: 25, max_cognitive: 20 },
            metrics: { cyclomatic: 4, cognitive: 2 },
          },
          {
            status: 'active',
            override_index: 0,
            path: 'packages/core/src/example.ts',
            function: 'run',
            configured_thresholds: { max_cyclomatic: 25, max_cognitive: 20 },
            metrics: { cyclomatic: 23, cognitive: 20 },
          },
        ],
      },
      { status: 0, stderr: '', expectedOverridesCount: 1 }
    )

    expect(result.exitCode).toBe(1)
    expect(result.problems).toEqual([
      'packages/core/src/example.ts run: lower maxCyclomatic from 25 to 23 in .fallowrc.jsonc',
    ])
  })
})

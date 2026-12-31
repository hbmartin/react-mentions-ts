#!/usr/bin/env node

// The complexity half of `pnpm fallow`. It runs `fallow health --complexity`, prints only what
// fails without the full report, and fails when a ceiling in .fallowrc.jsonc's
// `health.thresholdOverrides` is higher than the functions it covers need.

import { runFallowComplexityCli } from './fallowComplexity.ts'

process.exitCode = runFallowComplexityCli()

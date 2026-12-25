#!/usr/bin/env node

// Run from a package directory as its `prepack`: copies the named files from the repository
// root, so the tarball carries the licence, changelog and README that live there.
import { copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

for (const file of process.argv.slice(2)) {
  copyFileSync(join(root, file), resolve(file))
}

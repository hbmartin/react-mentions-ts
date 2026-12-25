#!/usr/bin/env node

// Run from a package directory as its `prepack` / `postpack`: copies the named files from
// the repository root before packing so the tarball carries them, and removes the copies
// afterwards when called with `--clean`. The README copy of react-mentions-ts stays (it is
// git-ignored): `npm publish` reads the README it sends the registry after `postpack` has run.
import { copyFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const clean = args[0] === '--clean'
const files = clean ? args.slice(1) : args

for (const file of files) {
  if (clean) {
    rmSync(resolve(file), { force: true })
  } else {
    copyFileSync(join(root, file), resolve(file))
  }
}

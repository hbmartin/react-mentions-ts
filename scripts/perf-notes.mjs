#!/usr/bin/env node

import { runPerfNotesCli } from './perfNotes.ts'

process.exit(runPerfNotesCli(process.argv.slice(2)))

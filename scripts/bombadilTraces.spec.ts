import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  SMOKE_EVIDENCE,
  campaignFailure,
  checkoutOf,
  readTrace,
  runFailure,
  smokeFailure,
} from './bombadilTraces'

const state = (index: number, ...violated: string[]) =>
  [
    `#${index}        +0.000s  Reload  (5.4 KB payload)`,
    '       url: "http://127.0.0.1:3033/bombadil.html?fixture=default"',
    ...violated.map((name) => `       violated: "${name}"`),
  ].join('\n')

const read = (stdout: string, stderr = '', status = 0) =>
  readTrace({ status, signal: null, stdout: `browser trace\n${stdout}\n`, stderr })

const END = 'end                the time limit was reached'
const errored = (message: string) => `end                the run errored: ${message}`
const trace = (stdout: string) => ({ file: 'default.bin', ...read(stdout) })

describe('readTrace', () => {
  it('names the violated properties once each', () => {
    expect(read(`${state(0, 'b')}\n${state(1, 'a', 'b')}\n${END}`)).toEqual({
      violated: ['a', 'b'],
      runError: null,
      incomplete: null,
    })
  })

  it('reads the error that ended a run', () => {
    expect(read(`${state(0)}\n${errored('no actions available')}`).runError).toBe(
      'no actions available'
    )
  })

  it('reads the error that ended a run after an action', () => {
    const action = 'Click {"point":{"x":240.0,"y":97.0}}: no state followed, '
    expect(read(`${state(0)}\nend                ${action}the run errored: no page`).runError).toBe(
      'no page'
    )
  })

  it('does not match a run error across line breaks', () => {
    expect(read(`${state(0)}\nend\n#1 Click\nthe run errored: fake`).runError).toBeNull()
    expect(read(`${state(0)}\nend something\nthe run errored: fake`).runError).toBeNull()
    expect(read(`${state(0)}\r\nend\tthe run errored: timed out\r\n`).runError).toBe('timed out')
  })

  // As the reader shows a fuzz run that reached its own time limit.
  it('accepts a whole trace without an end line', () => {
    expect(read(state(0)).incomplete).toBeNull()
  })

  it.each([
    ['the reader fails', state(0), 'Error: failed to read it\n\nCaused by:', 1, /exited with 1/],
    ['the trace was cut off', state(0), 'WARN trace was not finished (no end record)', 0, /cut/],
    ['there is no state', END, '', 0, /no state/],
  ])('finds a trace incomplete when %s', (_, stdout, stderr, status, reason) => {
    expect(read(stdout, stderr, status).incomplete).toMatch(reason)
  })

  // The platforms Bombadil ships a binary for. Its reader exits 0 here, and only warns.
  it.runIf(
    ['linux-x64', 'linux-arm64', 'darwin-arm64'].includes(`${process.platform}-${process.arch}`)
  )('finds a real trace incomplete when it stops after its header', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'bombadil-trace-'))
    try {
      const file = path.join(directory, 'cut.bin')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- in this test's own directory.
      writeFileSync(file, Buffer.from('424d42445452430001000200f94600c5', 'hex'))
      const reader = path.resolve('node_modules/@antithesishq/bombadil/bin/bombadil.js')
      const result = spawnSync(process.execPath, [reader, 'trace', file], {
        env: { ...process.env, RUST_LOG: 'warn' },
        encoding: 'utf8',
      })
      expect(result.status).toBe(0)
      expect(readTrace(result).incomplete).toMatch(/cut off/)
    } finally {
      rmSync(directory, { recursive: true })
    }
  })
})

describe('runFailure', () => {
  const clean = trace(`${state(0)}\n${END}`)
  const violating = trace(`${state(0, 'fixtureMounts')}\n${END}`)
  const blank = trace(`${state(0, 'fixtureMounts')}\n${errored('no actions available')}`)
  const broken = trace(`${state(0)}\n${errored('the browser closed')}`)

  it('trusts a clean run, a violation, and a page that offers nothing to do', () => {
    expect(runFailure(0, [clean])).toBeNull()
    expect(runFailure(2, [clean, violating])).toBeNull()
    expect(runFailure(1, [blank])).toBeNull()
  })

  it('does not excuse a page with nothing to do beside only expected violations', () => {
    const known = trace(`${state(0, 'known')}\n${errored('no actions available')}`)
    const smoke = trace(`${state(0, ...SMOKE_EVIDENCE.keys())}\n${errored('no actions available')}`)
    const expected = new Set(['known', ...SMOKE_EVIDENCE.keys()])
    for (const status of [1, 2]) {
      for (const stopped of [known, smoke]) {
        expect(runFailure(status, [stopped], expected)).toMatch(
          /no actions available|exited with 1/
        )
      }
      expect(runFailure(status, [blank], expected)).toBeNull()
    }
  })

  it('reports the failed runs of a campaign that also has a violation', () => {
    expect(runFailure(2, [violating, broken, broken])).toBe(
      '2 of 3 run(s) failed: the browser closed'
    )
  })

  it.each([
    ['a signal', null, [clean]],
    ['no trace', 0, []],
    ['an incomplete trace', 0, [clean, trace(END)]],
    ['a violation that no trace names', 2, [clean]],
    ['a failed run', 1, [clean]],
    ['nothing to do, and no violation', 1, [trace(errored('no actions available'))]],
    ['another exit code', 3, [clean]],
  ])('fails on %s', (_, status, traces) => {
    expect(runFailure(status, traces)).not.toBeNull()
  })
})

describe('campaignFailure', () => {
  // Bombadil redraws its progress, and then prints how the campaign ended.
  const progress = '\u001B[2J\u001B[HWorker  Run  Violations\n  0      0      143\n\n'
  const lost =
    `${progress}Fuzzing stopped as all workers failed to initialize, finding violations in 1 of 1 ` +
    'run!\n\nSession initialization failed: timed out while waiting for chrome\n'

  it.each([
    'Fuzzing finished after time limit with no violations in 3 runs!',
    'Fuzzing finished after time limit, finding violations in 3 of 3 runs!',
  ])('trusts a campaign that ends with: %s', (ending) => {
    expect(campaignFailure(`${progress}${ending}\n`)).toBeNull()
  })

  it('reports a lost worker, which an expected violation in the one trace would hide', () => {
    expect(runFailure(2, [trace(`${state(0, 'known')}\n${END}`)])).toBeNull()
    expect(campaignFailure(lost)).toBe(
      'Session initialization failed: timed out while waiting for chrome'
    )
  })

  it('reports a lost worker also when the others reached the time limit', () => {
    const ending = 'Fuzzing finished after time limit with no violations in 3 runs!'
    for (const output of [`${lost}\n${ending}\n`, `${ending}\n\n${lost}`]) {
      expect(campaignFailure(output)).toMatch(/^Session initialization failed/)
    }
  })

  it('reports any other early end', () => {
    expect(campaignFailure('Fuzzing stopped for a new reason\n')).toBe(
      'Fuzzing stopped for a new reason'
    )
    expect(campaignFailure(progress)).toMatch(/did not reach its time limit/)
  })
})

describe('smokeFailure', () => {
  const evidence = [...SMOKE_EVIDENCE.keys()]

  it('accepts a run that saw every interaction work', () => {
    expect(smokeFailure([...evidence, 'other'])).toBeNull()
  })

  it('names each interaction that a run did not see', () => {
    expect(smokeFailure(['arrowLeftNeverWorks'])).toBe('the run never saw typing, ArrowDown work')
    expect(smokeFailure([])).toBe('the run never saw typing, ArrowLeft, ArrowDown work')
  })

  it('has a property in the smoke spec for each interaction', () => {
    const spec = readFileSync(path.resolve('bombadil/smoke.spec.ts'), 'utf8')
    for (const name of evidence) {
      expect(spec).toContain(`export const ${name} = always(`)
    }
  })
})

describe('checkoutOf', () => {
  const page = (content: string) =>
    `<head><meta name="bombadil-checkout" content="${content}"></head>`

  it('reads the checkout a harness page names', () => {
    expect(checkoutOf(page(encodeURIComponent('/a b/é')))).toBe('/a b/é')
  })

  it.each([page('%zz'), '<head></head>'])('reads none from %s', (html) => {
    expect(checkoutOf(html)).toBeNull()
  })
})

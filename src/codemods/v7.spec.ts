import createMarkupSerializer from '../utils/createMarkupSerializer'
import { createRequire } from 'node:module'
import jscodeshift from 'jscodeshift'

const migrate = createRequire(import.meta.url)('../../codemods/v7.cjs') as (
  file: { source: string },
  api: { jscodeshift: typeof jscodeshift; report: (message: string) => void }
) => string | undefined

function run(source: string) {
  const report = vi.fn()
  const output = migrate({ source }, { jscodeshift: jscodeshift.withParser('tsx'), report })
  return { output, report }
}

it('preserves v6 markers and JSX type arguments, respecting local import names', () => {
  const { output, report } = run(`
    import { createMarkupSerializer as factory } from 'react-mentions-ts'
    import { Mention as M } from 'react-mentions-ts'
    const input = <Box><M<Person> data={people} onAdd={log}/><M data={teams} /></Box>
  `)
  expect(report).toHaveBeenCalledWith(expect.stringContaining('onMentionsChange'))
  expect(output).toContain('factory("@[__display__](__id__)|0")')
  expect(output).toContain('factory("@[__display__](__id__)|1")')
  expect(output).toContain('<M<Person> definition={{kind: "@-1"')
  expect(run(output ?? '').output).toBeUndefined()
})

it('leaves ambiguous sibling groups for review instead of guessing a stored format', () => {
  for (const props of ['markup={writer}', 'trigger={custom}', '{...props}']) {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const input = <Box><Mention ${props} /><Mention /></Box>`)
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledOnce()
  }
})

it('moves a static format and transform into a reusable definition', () => {
  const { output } = run(`import { Mention } from 'react-mentions-ts'
    const input = <Mention trigger="#" markup="#__id__" displayTransform={label}/>`)
  expect(output).toContain('createMarkupSerializer("#__id__")')
  expect(output).toContain('displayTransform: label')
  expect(output).not.toContain('markup=')
})

it('reserves shorthand kinds when naming a duplicate pair during migration', () => {
  const { output } = run(`import { Mention } from 'react-mentions-ts'
    const input = <Box>
      <Mention trigger="@" data={people}/>
      <Mention trigger="@" data={teams}/>
      <Mention trigger="@-1" data={rooms}/>
    </Box>`)
  // Without a definition the third child will be bound with kind "@-1".
  // Derive each effective kind exactly as binding does for these literal props.
  const children = Array.from(
    output!.matchAll(/<Mention ([^>]+)\/>/g),
    ([, props]) => /kind:\s*"([^"]+)"/.exec(props)?.[1] ?? /trigger="([^"]+)"/.exec(props)?.[1]
  )
  expect(children).toHaveLength(3)
  expect(new Set(children).size).toBe(3)
})

it('keeps an existing explicit kind and both legacy writer suffixes', () => {
  const { output } = run(`import { Mention } from 'react-mentions-ts'
    const input = <Box><Mention /><Mention /><Mention definition={{kind: "@-1", serializer}} /></Box>`)
  expect(output).toContain('kind: "@-2"')
  expect(output).toContain('kind: "@-3"')
  expect(output).toContain('createMarkupSerializer("@[__display__](__id__)|0")')
  expect(output).toContain('createMarkupSerializer("@[__display__](__id__)|1")')
})

it.each([2, 3])(
  'continues legacy writer numbering after the first of %i children migrated',
  (size) => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer as factory } from 'react-mentions-ts'
    const input = <Box>
      <Mention definition={{kind: "@", serializer: factory("@[__display__](__id__)|0")}} />
      ${'<Mention />'.repeat(size - 1)}
    </Box>`)
    expect(report).not.toHaveBeenCalled()
    const formats = Array.from(
      output!.matchAll(/factory\("([^"]+)"\)/g),
      (match) => match[1]
    ).sort()
    expect(formats).toEqual(
      Array.from({ length: size }, (_, index) => '@[__display__](__id__)|' + index)
    )
    const writer = createMarkupSerializer(formats[1])
    const stored = '@[Ops](8)|1'
    expect(writer.findAll(stored)).toMatchObject([{ markup: stored, id: '8', display: 'Ops' }])
    expect(writer.insert({ id: '8', display: 'Ops' }).markup).toBe(stored)
    expect(run(output!).output).toBeUndefined()
  }
)

it.each(['unknown', 'createMarkupSerializer("@[__display__](__id__)|2")'])(
  'reports a partially migrated group with unprovable numbering for %s',
  (serializer) => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
    const input = <Box><Mention definition={{kind: "@", serializer: ${serializer}}} /><Mention /><Mention /></Box>`)
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledOnce()
  }
)

it('keeps a distinct explicit format out of automatic writer numbering', () => {
  const { output, report } =
    run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
    const input = <Box><Mention definition={{kind: "@", serializer: createMarkupSerializer("team:__id__")}} /><Mention /></Box>`)
  expect(report).not.toHaveBeenCalled()
  expect(output).toContain('createMarkupSerializer("@[__display__](__id__)")')
})

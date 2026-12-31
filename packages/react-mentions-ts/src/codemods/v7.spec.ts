import { createMarkupSerializer } from 'react-mentions-ts-core'
import { createRequire } from 'node:module'
import jscodeshift from 'jscodeshift'

const migrate = createRequire(import.meta.url)('../../codemods/v7.cjs') as (
  file: { source: string },
  api: { jscodeshift: typeof jscodeshift; report: (message: string) => void },
  options?: Record<string, unknown>
) => string | undefined

function run(source: string, options?: Record<string, unknown>) {
  const report = vi.fn()
  const output = migrate(
    { source },
    { jscodeshift: jscodeshift.withParser('tsx'), report },
    options
  )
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
  expect(output).toContain(
    'const mentionDefinition1 = { kind: "@-1", serializer: mentionSerializer1 }'
  )
  expect(output).toContain('<M<Person> definition={mentionDefinition1} data={people}')
  expect(output).toContain('<M definition={mentionDefinition2} data={teams}')
  expect(run(output ?? '').output).toBeUndefined()
})

it('recognizes quoted import names for Mention, createMarkupSerializer, and makeTriggerRegex', () => {
  const { output, report } = run(`
    import { "Mention" as Mention, "createMarkupSerializer" as makeSerializer, "makeTriggerRegex" as makeTrigger } from 'react-mentions-ts'
    const existing = { kind: '#', serializer: makeSerializer('#__id__') }
    const trigger = makeTrigger('#')
    const input = <Box><Mention definition={existing} /><Mention trigger={trigger} markup="#__id__" /></Box>
  `)
  expect(report).not.toHaveBeenCalled()
  expect(output).toContain('makeSerializer("#__id__")')
  expect(output).toContain('definition={mentionDefinition1}')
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
  const kinds = new Map(
    Array.from(output!.matchAll(/const (\w+) = \{ kind: "([^"]+)"/g), ([, name, kind]) => [
      name,
      kind,
    ])
  )
  const children = Array.from(
    output!.matchAll(/<Mention ([^>]+)\/>/g),
    ([, props]) =>
      kinds.get(/definition=\{(\w+)\}/.exec(props)?.[1] ?? '') ??
      /trigger="([^"]+)"/.exec(props)?.[1]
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
      Array.from({ length: size }, (_, index) => `@[__display__](__id__)|${index}`)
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

describe('a trigger or markup held in a constant', () => {
  it('is read from a const of the same file', () => {
    const { output, report } =
      run(`import { Mention, makeTriggerRegex as make } from 'react-mentions-ts'
      const LITERAL = /(=(\\w*))$/
      const BUILT = new RegExp('(~(\\w*))$')
      const MADE = make(':', { allowSpaceInQuery: true })
      const NAME = '#' as const
      const ALIAS = NAME
      const FORMAT = '{{__id__}}'
      const a = <Box><Mention trigger={LITERAL} /></Box>
      const b = <Box><Mention trigger={BUILT} markup={FORMAT} /></Box>
      const c = <Box><Mention trigger={MADE} /></Box>
      const d = <Box><Mention trigger={ALIAS} markup={FORMAT} /></Box>`)
    // As in v6: a RegExp trigger with no markup stores the default format.
    expect(output).toContain(
      'const mentionSerializer1 = createMarkupSerializer("@[__display__](__id__)")'
    )
    expect(output).toContain('const mentionSerializer2 = createMarkupSerializer("{{__id__}}")')
    expect(output).toContain(
      'const mentionDefinition1 = { kind: "mention-1", serializer: mentionSerializer1 }'
    )
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger={LITERAL} />')
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger={MADE} />')
    expect(output).toContain(
      'const mentionDefinition3 = { kind: "#", serializer: mentionSerializer2 }'
    )
    expect(output).toContain('<Mention definition={mentionDefinition3} trigger={ALIAS}')
    expect(output).not.toContain('markup=')
    // The two that passed FORMAT no longer read it.
    expect(report.mock.calls).toEqual([
      [expect.stringContaining('Remove FORMAT')],
      [expect.stringContaining('Remove FORMAT')],
    ])
    expect(run(output!).output).toBeUndefined()
  })

  it.each([
    ['an import', `import { CUSTOM } from './triggers'`, ''],
    ['a parameter', '', 'CUSTOM'],
    ['a variable that can change', `let CUSTOM = '#'`, ''],
    [
      'a helper of another library',
      `import { makeTriggerRegex } from './own'\nconst CUSTOM = makeTriggerRegex(':')`,
      '',
    ],
    ["a RegExp of the file's own", `const RegExp = (text) => text\nconst CUSTOM = RegExp('#')`, ''],
  ])('is still reported when it is %s', (_name, declaration, parameter) => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      ${declaration}
      const Input = (${parameter}) => <Box><Mention trigger={CUSTOM} /></Box>`)
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
  })
})

it("reports a trigger made by a function that only shares the helper's name", () => {
  const { output, report } = run(`import { Mention, makeTriggerRegex } from 'react-mentions-ts'
    function Editor({ makeTriggerRegex }) {
      const TRIGGER = makeTriggerRegex()
      return <Box><Mention trigger={TRIGGER} /></Box>
    }`)
  expect(output).toBeUndefined()
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
})

it("reads a definition's serializer where the definition is declared", () => {
  const { output, report } =
    run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
    const writer = createMarkupSerializer("team:__id__")
    const team = { kind: "team", serializer: writer }
    function Editor() {
      // Another serializer of the same name, which the definition above does not use.
      const writer = createMarkupSerializer("@[__display__](__id__)|0")
      return <Box><Mention definition={team} /><Mention /><Mention /></Box>
    }`)
  expect(report).not.toHaveBeenCalled()
  // The team format is not one of the automatic ones, so their numbering starts at 0.
  expect(output).toContain(
    'const mentionSerializer1 = createMarkupSerializer("@[__display__](__id__)|0")'
  )
  expect(output).toContain(
    'const mentionSerializer2 = createMarkupSerializer("@[__display__](__id__)|1")'
  )
  expect(output).not.toContain('|2')
})

describe('a stable definition', () => {
  const editor = (transform: string, after = '') => `import { Mention } from 'react-mentions-ts'
    import { imported } from './labels'
    const earlier = (id) => String(id) // how an id reads
    function declared(id) { return String(id) }
    const one = (id) => String(id), other = 1
    const busy = (id) => String(id); track()
    const noted = (id) => String(id); /* then */ track() /* done */
    const remarked = (id) => String(id) /* why */

    /** The editor. */
    export function Editor({ passed }) {
      const inner = useCallback((id) => String(id), [])
      return <Box><Mention trigger="#" markup="#__id__" displayTransform={${transform}} /></Box>
    }
    const later = (id) => String(id)${after}`
  const definition = (transform: string) =>
    `const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: ${transform} }`

  it.each(['imported', 'declared'])(
    'becomes a constant below the imports and the serializers, with %s as transform',
    (transform) => {
      const { output, report } = run(editor(transform))
      expect(output).toContain(
        `const mentionSerializer1 = createMarkupSerializer("#__id__")\n${definition(transform)}\n`
      )
      expect(output).toContain('<Mention definition={mentionDefinition1} trigger="#"')
      expect(report).not.toHaveBeenCalled()
      expect(run(output!).output).toBeUndefined()
    }
  )

  it.each([
    ['earlier', ' // how an id reads\n    ', '\n    function declared'],
    ['remarked', ' /* why */\n    ', '\n\n    /** The editor. */'],
    ['later', '\n    ', ''],
  ])('becomes a constant below the const that holds its transform %s', (transform, gap, rest) => {
    const { output, report } = run(editor(transform))
    expect(output).toContain(
      `const ${transform} = (id) => String(id)${gap}${definition(transform)}${rest}`
    )
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger="#"')
    expect(report).not.toHaveBeenCalled()
    expect(run(output!).output).toBeUndefined()
  })

  it.each([
    ['inner', ''],
    ['passed', ''],
    ['(id) => String(id)', ''],
    ['labels.short', ''],
    // More code can run between such a const and a constant placed below its statement.
    ['one', ''],
    ['busy', ''],
    ['noted', ''],
    // The component would read the new function, and a constant the old one.
    ['declared', '\n    declared = (id) => String(id).toUpperCase()'],
  ])(
    'stays inline, with a report, when its transform %s cannot be read once',
    (transform, after) => {
      const { output, report } = run(editor(transform, after))
      expect(output).toContain(
        `<Mention definition={{kind: "#", serializer: mentionSerializer1, displayTransform: ${transform}}} trigger="#"`
      )
      expect(output).not.toContain('mentionDefinition')
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('stays inline'))
      expect(run(output!).output).toBeUndefined()
    }
  )

  it('is set before code that calls the component above its declaration', () => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
      const preview = Editor()
      function Editor() {
        return <Mention trigger="#" markup="#__id__" />
      }`)
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger="#"')
    expect(output!.indexOf('const mentionDefinition1')).toBeLessThan(
      output!.indexOf('const preview')
    )
  })

  it.each([
    ['(() => 1)()', ';'],
    ['[1].map(String)', ';'],
    ['`a`.trim()', ';'],
    ['/** Runs first. */\n      (() => 1)()', ';'],
    ['run()', ''],
  ])('ends its declaration before a statement that starts like %s', (statement, end) => {
    // Without the semicolon, the statement would call or index the object above it.
    const below = run(`import { Mention } from 'react-mentions-ts'
      const format = (id) => String(id);
      ${statement}
      const a = <Box><Mention trigger="#" displayTransform={format}/></Box>`).output
    expect(below).toContain(
      `const format = (id) => String(id);\n      const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: format }${end}\n      ${statement}`
    )
    const first = run(`import { Mention } from 'react-mentions-ts'
      ${statement}
      const a = <Box><Mention trigger="#" markup="#__id__"/></Box>`).output
    expect(first).toContain(
      `const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }${end}\n\n      ${statement}`
    )
  })

  it('is set before code that calls the component above a later import', () => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
      const preview = Editor()
      import './setup'
      function Editor() {
        return <Mention trigger="#" markup="#__id__" />
      }`)
    // The constants go below the imports that open the file; the later import stays.
    expect(output).toContain(
      `import { Mention, createMarkupSerializer } from 'react-mentions-ts'\nconst mentionSerializer1 = createMarkupSerializer("#__id__")\nconst mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }\n`
    )
    expect(output).toContain(`const preview = Editor()\n      import './setup'\n`)
    expect(run(output!).output).toBeUndefined()
  })

  it.each([
    [`export const runtime = 'edge'`, ''],
    ['(() => boot())()', ';'],
  ])('goes above the code that opens a file, as in %s', (statement, end) => {
    const { output } = run(`#!/usr/bin/env node
      'use client';
      // A header.
      ${statement}
      import { Mention } from 'react-mentions-ts'
      const a = <Box><Mention trigger="#" markup="#__id__"/></Box>`)
    expect(output).toContain(
      // The import further down is hoisted, so it serves the constants above it.
      `'use client';\n      // A header.\n      const mentionSerializer1 = createMarkupSerializer("#__id__")\n      const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }${end}\n      ${statement}\n      import { Mention, createMarkupSerializer } from 'react-mentions-ts'`
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('leaves a file of imports alone', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'`)
    expect(output).toBeUndefined()
    expect(report).not.toHaveBeenCalled()
  })

  it('reports the siblings of a definition whose fields the file sets later', () => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      team.kind = '@'
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" />
      </Box>`)
    // A kind written for the second child could be the one the first has by then.
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic definition')
    )
  })

  it('is shared by two inputs that store the same', () => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
      const a = <Box><Mention trigger="#" markup="#__id__"/></Box>
      const b = <Box><Mention trigger="#" markup="#__id__"/></Box>`)
    expect(output!.match(/const mentionDefinition\d/g)).toEqual(['const mentionDefinition1'])
    expect(output!.match(/definition=\{mentionDefinition1\}/g)).toHaveLength(2)
  })

  it('becomes a constant even on the line of the imports', () => {
    const { output } = run(
      `import { Mention } from 'react-mentions-ts';const a = <Box><Mention trigger="#" markup="#__id__"/></Box>`
    )
    expect(output).toContain(
      'const mentionSerializer1 = createMarkupSerializer("#__id__")\nconst mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }\nconst a = <Box><Mention definition={mentionDefinition1} trigger="#"'
    )
  })

  it('lets a second run continue the numbering of a group it half migrated', () => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const mentionSerializer1 = createMarkupSerializer("@[__display__](__id__)|0")
      const mentionDefinition1 = { kind: "@", serializer: mentionSerializer1 }
      const input = <Box><Mention definition={mentionDefinition1} /><Mention /><Mention /></Box>`)
    expect(report).not.toHaveBeenCalled()
    expect(output).toContain(
      'const mentionSerializer2 = createMarkupSerializer("@[__display__](__id__)|1")'
    )
    expect(output).toContain(
      'const mentionSerializer3 = createMarkupSerializer("@[__display__](__id__)|2")'
    )
    expect(output).toContain(
      'const mentionDefinition2 = { kind: "@-1", serializer: mentionSerializer2 }'
    )
    expect(output).toContain(
      'const mentionDefinition3 = { kind: "@-2", serializer: mentionSerializer3 }'
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('does not treat a shadowed local createMarkupSerializer as the library factory', () => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      function Editor() {
        const createMarkupSerializer = (x: string) => x
        const team = { kind: 'team', serializer: createMarkupSerializer('@[__display__](__id__)') }
        return <Box><Mention definition={team} /><Mention /></Box>
      }`)
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review legacy writer numbering with siblings')
    )
  })

  it('resolves a const template passed to an existing createMarkupSerializer call', () => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const TEMPLATE = '@[__display__](__id__)|0'
      const s = createMarkupSerializer(TEMPLATE)
      const d = { kind: '@', serializer: s }
      const input = <Box><Mention definition={d} /><Mention /></Box>`)
    expect(report).not.toHaveBeenCalled()
    expect(output).toContain(
      'const mentionSerializer1 = createMarkupSerializer("@[__display__](__id__)|1")'
    )
    expect(output).toContain(
      'const mentionDefinition1 = { kind: "@-1", serializer: mentionSerializer1 }'
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('preserves CRLF line endings and valid JSX offsets when editing CRLF files', () => {
    const source = [
      "import { Mention } from 'react-mentions-ts'",
      'const fmt = (id: string | number) => String(id) // note',
      'const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={fmt} /></Box>',
      '',
    ].join('\r\n')
    const { output, report } = run(source)
    expect(report).not.toHaveBeenCalled()
    expect(output).toBeDefined()
    expect(output).not.toMatch(/(?<!\r)\n/u)
    expect(output).toContain(
      'const fmt = (id: string | number) => String(id) // note\r\nconst mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: fmt }\r\nconst a = <Box><Mention definition={mentionDefinition1} trigger="#"'
    )
    expect(run(output!).output).toBeUndefined()
  })

  it.each(['// mentions', '/* mentions */'])(
    'keeps a trailing %s comment attached to the last opening import',
    (comment) => {
      const { output, report } = run(`import { Mention } from 'react-mentions-ts' ${comment}
const a = <Box><Mention trigger="#" markup="#__id__" /></Box>`)
      expect(report).not.toHaveBeenCalled()
      expect(output).toContain(
        `import { Mention, createMarkupSerializer } from 'react-mentions-ts' ${comment}\nconst mentionSerializer1 = createMarkupSerializer("#__id__")\nconst mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }\n\nconst a = <Box><Mention definition={mentionDefinition1} trigger="#"`
      )
      expect(run(output!).output).toBeUndefined()
    }
  )

  it.each(['FORMAT as const', '(FORMAT)'])(
    'reports an unused markup constant even when wrapped as %s',
    (wrapped) => {
      const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      const a = <Box><Mention trigger="#" markup={${wrapped}} /></Box>`)
      expect(output).toContain('const mentionSerializer1 = createMarkupSerializer("#__id__")')
      expect(report).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('Remove FORMAT if nothing else reads it')
      )
    }
  )

  it('does not blame displayTransform when serializerExpressions keeps a definition inline', () => {
    const { output, report } = run(
      `import { Mention } from 'react-mentions-ts'
      const fmt = (id: string | number) => String(id)
      const a = <Box><Mention trigger="#" markup={customWriter} displayTransform={fmt} /></Box>`,
      { serializerExpressions: true }
    )
    expect(output).toContain(
      '<Mention definition={{kind: "#", serializer: customWriter, displayTransform: fmt}} trigger="#"'
    )
    expect(report).not.toHaveBeenCalled()

    const unstable = run(
      `import { Mention } from 'react-mentions-ts'
      const a = <Box><Mention trigger="#" markup={customWriter} displayTransform={(id) => String(id)} /></Box>`,
      { serializerExpressions: true }
    )
    expect(unstable.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Keep displayTransform stable between renders')
    )
  })

  it.each(['({ fmt } = overrides)', '[fmt] = overrides'])(
    'keeps a FunctionDeclaration inline when reassigned via destructuring (%s)',
    (reassignment) => {
      const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      function fmt(id: string | number) { return String(id) }
      ;${reassignment}
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={fmt} /></Box>`)
      expect(output).not.toContain('mentionDefinition')
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('stays inline'))
    }
  )

  it('ignores shadowed local mutations and reassignments of unrelated variables with the same name', () => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      function fmt(id: string | number) { return String(id) }
      function unrelated() {
        const team = { kind: 'local' }
        team.kind = '@'
        let fmt = (id: string | number) => String(id)
        fmt = (id) => String(id)
        return [team, fmt]
      }
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" displayTransform={fmt} />
      </Box>`)
    expect(report).not.toHaveBeenCalled()
    expect(output).toContain(
      'const mentionDefinition1 = { kind: "@", serializer: mentionSerializer1, displayTransform: fmt }'
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('reports the siblings of a definition whose field is deleted later', () => {
    const { output, report } =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      delete team.kind
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" />
      </Box>`)
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic definition')
    )
  })

  it('handles Object.prototype property names safely during binding lookup', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={hasOwnProperty} /></Box>`)
    expect(output).not.toContain('mentionDefinition')
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('stays inline'))
  })
})

describe("a trigger that contains a template's placeholder", () => {
  it.each(['@[__display__](__id__)', '~__id__', '~__display__'])(
    'stores the default format, as in v6: %s',
    (trigger) => {
      const { output } = run(`import { Mention } from 'react-mentions-ts'
      const format = (id) => String(id)
      const a = <Box><Mention trigger="${trigger}" displayTransform={format} /></Box>`)
      expect(output).toContain(
        'const mentionSerializer1 = createMarkupSerializer("@[__display__](__id__)")'
      )
    }
  )

  it('shares the numbering of a sibling that stores the default format too', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const a = <Box><Mention trigger="@[__display__](__id__)" /><Mention /></Box>`)
    expect(report).not.toHaveBeenCalled()
    expect(output).toContain(
      'const mentionSerializer1 = createMarkupSerializer("@[__display__](__id__)|0")'
    )
    expect(output).toContain(
      'const mentionSerializer2 = createMarkupSerializer("@[__display__](__id__)|1")'
    )
    expect(run(output!).output).toBeUndefined()
  })
})

describe('an attribute it takes out', () => {
  const element = (source: string) => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
const format = (id) => String(id)
const a = <Box>${source}</Box>`)
    return output!.slice(output!.indexOf('<Box>') + 5, output!.indexOf('</Box>'))
  }

  it.each([
    ['last', '<Mention trigger="#" markup="#__id__" />', '<Mention definition={D} trigger="#" />'],
    [
      'last, unspaced',
      '<Mention trigger="#" markup="#__id__"/>',
      '<Mention definition={D} trigger="#"/>',
    ],
    ['first', '<Mention markup="#__id__" trigger="#" />', '<Mention definition={D} trigger="#" />'],
    ['alone', '<Mention markup="#__id__" />', '<Mention definition={D} />'],
    [
      'between others',
      '<Mention<P> trigger="#" markup="#__id__" displayTransform={format} data={p} />',
      '<Mention<P> definition={D} trigger="#" data={p} />',
    ],
    [
      'with no space after it',
      '<Mention loud markup="#__id__"data={p} />',
      '<Mention definition={D} loud data={p} />',
    ],
    [
      'on lines of its own',
      '<Mention\n  trigger="#"\n  markup="#__id__"\n  displayTransform={\n    format\n  }\n  data={p}\n/>',
      '<Mention definition={D}\n  trigger="#"\n  data={p}\n/>',
    ],
    [
      'on one line with the other one',
      '<Mention\n  markup="#__id__" displayTransform={format}\n  data={p}\n/>',
      '<Mention definition={D}\n  data={p}\n/>',
    ],
    [
      'at the start of a line',
      '<Mention\n  markup="#__id__" displayTransform={format} data={p}\n/>',
      '<Mention definition={D}\n  data={p}\n/>',
    ],
    [
      'before the end of the element',
      '<Mention\n  data={p}\n  markup="#__id__" />',
      '<Mention definition={D}\n  data={p}\n  />',
    ],
    [
      'among comments',
      '<Mention\n  // What it stores.\n  markup="#__id__" // For good.\n  /* Who. */ displayTransform={format}\n  data={p}\n/>',
      '<Mention definition={D}\n  // What it stores.\n  // For good.\n  /* Who. */\n  data={p}\n/>',
    ],
  ])('leaves no gap: %s', (_name, source, expected) => {
    expect(element(source)).toBe(expected.replace('D', 'mentionDefinition1'))
  })
})

describe('names of a block', () => {
  it('does not read a template from a const of a block the element is not in', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor({ on }) {
        if (on) { const FORMAT = 'other:__id__'; log(FORMAT) }
        for (const FORMAT of []) log(FORMAT)
        switch (on) { case 1: const FORMAT = 'third:__id__'; log(FORMAT) }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(output).toContain('createMarkupSerializer("#__id__")')
    expect(output).not.toContain('createMarkupSerializer("other')
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Remove FORMAT'))
  })

  it('reads the const of the innermost block the element is in', () => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
      function Editor({ on }) {
        const FORMAT = '#__id__'
        if (on) {
          const FORMAT = 'other:__id__'
          return <Box><Mention trigger="#" markup={FORMAT} /></Box>
        }
        return FORMAT
      }`)
    expect(output).toContain('createMarkupSerializer("other:__id__")')
  })

  it('reads the const of a case in the cases, and not in the value they are tested for', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor({ pick }) {
        switch (pick(<Box><Mention trigger="#" markup={FORMAT} /></Box>)) {
          case 1:
            const FORMAT = 'other:__id__'
          default:
            return <Box><Mention trigger="@" markup={FORMAT} /></Box>
        }
      }`)
    expect(output).toContain('const mentionSerializer1 = createMarkupSerializer("#__id__")')
    expect(output).toContain('const mentionSerializer2 = createMarkupSerializer("other:__id__")')
    expect(output).toContain(
      'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }'
    )
    expect(output).toContain(
      'const mentionDefinition2 = { kind: "@", serializer: mentionSerializer2 }'
    )
    expect(output).toMatch(
      /pick\(<Box><Mention definition=\{mentionDefinition1\}[^]*return <Box><Mention definition=\{mentionDefinition2\}/u
    )
    expect(report).toHaveBeenCalledTimes(2)
    expect(run(output!).output).toBeUndefined()
  })

  it('resolves nested switch and block declarations within the same function scope', () => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
      function Editor({ on, pick }) {
        const FORMAT = 'fn:__id__'
        if (on) {
          const FORMAT = 'if:__id__'
          switch (pick(<Box><Mention trigger="#" markup={FORMAT} /></Box>)) {
            case 1: {
              const FORMAT = 'block:__id__'
              return <Box><Mention trigger="!" markup={FORMAT} /></Box>
            }
            case 2:
              const FORMAT = 'case:__id__'
              switch (pick(<Box><Mention trigger="$" markup={FORMAT} /></Box>)) {
                case 3:
                  const FORMAT = 'inner:__id__'
                default:
                  return <Box><Mention trigger="@" markup={FORMAT} /></Box>
              }
          }
        }
        return <Box><Mention trigger=":" markup={FORMAT} /></Box>
      }`)
    expect(output).toContain('const mentionSerializer1 = createMarkupSerializer("if:__id__")')
    expect(output).toContain('const mentionSerializer2 = createMarkupSerializer("block:__id__")')
    expect(output).toContain('const mentionSerializer3 = createMarkupSerializer("case:__id__")')
    expect(output).toContain('const mentionSerializer4 = createMarkupSerializer("inner:__id__")')
    expect(output).toContain('const mentionSerializer5 = createMarkupSerializer("fn:__id__")')
    expect(output).toContain(
      'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }'
    )
    expect(output).toContain(
      'const mentionDefinition2 = { kind: "!", serializer: mentionSerializer2 }'
    )
    expect(output).toContain(
      'const mentionDefinition3 = { kind: "$", serializer: mentionSerializer3 }'
    )
    expect(output).toContain(
      'const mentionDefinition4 = { kind: "@", serializer: mentionSerializer4 }'
    )
    expect(output).toContain(
      'const mentionDefinition5 = { kind: ":", serializer: mentionSerializer5 }'
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('finds a write or reassignment in a switch expression when a case declares a namesake', () => {
    const mutatedRes = run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      function configure() {
        switch ((team.kind = '@')) {
          case '@':
            const team = { kind: 'local' }
            log(team)
        }
      }
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" />
      </Box>`)
    expect(mutatedRes.output).toBeUndefined()
    expect(mutatedRes.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic definition')
    )

    const reassignedRes = run(`import { Mention } from 'react-mentions-ts'
      function format(id) { return String(id) }
      function configure() {
        switch ((format = (id) => String(id).toUpperCase())) {
          case 1:
            let format = 1
            log(format)
        }
      }
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>`)
    expect(reassignedRes.output).not.toContain('mentionDefinition')
    expect(reassignedRes.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('stays inline')
    )
  })

  it('treats await using as block-scoped for markup, mutations and reassignments', () => {
    const markupRes = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      async function Editor(on: boolean) {
        if (on) { await using FORMAT = get(); log(FORMAT) }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(markupRes.output).toContain('createMarkupSerializer("#__id__")')

    const mutatedRes = run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      async function configure(on: boolean) {
        if (on) { await using team = get(); log(team) }
        team.kind = '@'
      }
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" />
      </Box>`)
    expect(mutatedRes.output).toBeUndefined()
    expect(mutatedRes.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic definition')
    )

    const reassignedRes = run(`import { Mention } from 'react-mentions-ts'
      function format(id: string) { return String(id) }
      async function configure(on: boolean) {
        if (on) { await using format = get(); log(format) }
        format = (id) => String(id).toUpperCase()
      }
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>`)
    expect(reassignedRes.output).not.toContain('mentionDefinition')
    expect(reassignedRes.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('stays inline')
    )
  })

  it('keeps block-scoped RegExp and createMarkupSerializer out of other blocks and switch expressions', () => {
    const regexInBlock = run(`import { Mention } from 'react-mentions-ts'
      function Editor({ on }) {
        if (on) { const RegExp = custom; log(RegExp) }
        return <Box><Mention trigger={new RegExp('@(\\\\w+)')} /></Box>
      }`)
    expect(regexInBlock.output).toContain('createMarkupSerializer("@[__display__](__id__)")')
    expect(regexInBlock.report).not.toHaveBeenCalled()

    const regexInSwitch = run(`import { Mention } from 'react-mentions-ts'
      function Editor({ pick }) {
        switch (pick(<Box><Mention trigger={new RegExp('@(\\\\w+)')} /></Box>)) {
          case 1:
            const RegExp = custom
            log(RegExp)
        }
      }`)
    expect(regexInSwitch.output).toContain('createMarkupSerializer("@[__display__](__id__)")')
    expect(regexInSwitch.report).not.toHaveBeenCalled()

    const dupVarRegex = run(`import { Mention } from 'react-mentions-ts'
      function Editor() {
        var RegExp = custom1
        var RegExp = custom2
        return <Box><Mention trigger={new RegExp('@(\\\\w+)')} /></Box>
      }`)
    expect(dupVarRegex.output).toBeUndefined()
    expect(dupVarRegex.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic')
    )

    const factoryInBlock = run(
      `import { Mention } from 'react-mentions-ts'
      function Editor({ on }) {
        if (on) { const createMarkupSerializer = custom; log(createMarkupSerializer) }
        return (
          <Box>
            <Mention definition={{ kind: 'a', serializer: createMarkupSerializer('@[__display__](__id__)') }} />
            <Mention />
          </Box>
        )
      }`,
      { factoryInScope: true }
    )
    expect(factoryInBlock.output).toContain('createMarkupSerializer("@[__display__](__id__)|0")')
    expect(factoryInBlock.report).not.toHaveBeenCalled()
  })

  it('handles optional and destructured catch bindings without crashing or leaking outer names', () => {
    const outerCatch = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        try {} catch {
          return <Box><Mention trigger="#" markup={FORMAT} /></Box>
        }
      }`)
    expect(outerCatch.output).toContain('createMarkupSerializer("#__id__")')

    const localOptionalCatch = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        try {} catch {
          const FORMAT = 'catch:__id__'
          return <Box><Mention trigger="#" markup={FORMAT} /></Box>
        }
      }`)
    expect(localOptionalCatch.output).toContain('createMarkupSerializer("catch:__id__")')

    const destructuredCatchLocal = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        try {} catch ({ msg }) {
          const FORMAT = 'catch:__id__'
          return <Box><Mention trigger="#" markup={FORMAT} /></Box>
        }
      }`)
    expect(destructuredCatchLocal.output).toContain('createMarkupSerializer("catch:__id__")')

    const destructuredCatchShadow = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        try {} catch ({ FORMAT }) {
          return <Box><Mention trigger="#" markup={FORMAT} /></Box>
        }
      }`)
    expect(destructuredCatchShadow.output).toBeUndefined()
    expect(destructuredCatchShadow.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic')
    )
  })

  it('scopes class static blocks, named expressions, enums, namespaces and overloaded functions accurately', () => {
    const staticLocal = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      class Foo {
        static {
          const FORMAT = 'static:__id__'
          const el = <Box><Mention trigger="#" markup={FORMAT} /></Box>
        }
      }`)
    expect(staticLocal.output).toContain('createMarkupSerializer("static:__id__")')

    const staticVarDoesNotLeak = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        class Foo {
          static {
            var FORMAT = 'static-var:__id__'
          }
        }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(staticVarDoesNotLeak.output).toContain('createMarkupSerializer("#__id__")')

    const namedClassInside = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      const C = class FORMAT {
        el = <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(namedClassInside.output).toBeUndefined()
    expect(namedClassInside.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic')
    )

    const namedClassOutside = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        const C = class FORMAT { static x = 1 }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(namedClassOutside.output).toContain('createMarkupSerializer("#__id__")')

    const enumSameBlock = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        enum FORMAT { A = 'x' }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(enumSameBlock.output).toBeUndefined()
    expect(enumSameBlock.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic')
    )

    const enumOtherBlock = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor(on: boolean) {
        if (on) { enum FORMAT { A = 'x' } }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(enumOtherBlock.output).toContain('createMarkupSerializer("#__id__")')

    const valueNamespace = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        namespace FORMAT { export const x = 1 }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(valueNamespace.output).toBeUndefined()
    expect(valueNamespace.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic')
    )

    const typeOnlyNamespace = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        namespace FORMAT { export type T = string }
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(typeOnlyNamespace.output).toContain('createMarkupSerializer("#__id__")')

    const overloadedFn = run(`import { Mention } from 'react-mentions-ts'
      function format(id: string): string
      function format(id: number): string
      function format(id: string | number) { return String(id) }
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>`)
    expect(overloadedFn.output).toContain(
      'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: format }'
    )
    expect(overloadedFn.report).not.toHaveBeenCalled()
  })

  const format = 'function format(id: string) { return String(id) }'
  it.each([
    ['a namespace below it', `${format}\nnamespace format { export const x = 1 }`],
    ['an ambient one above it', `declare namespace format { let displayName: string }\n${format}`],
    [
      'exported ones',
      `export ${format}\n${'export namespace format { export let x: 1 }\n'.repeat(2)}`,
    ],
  ])('lifts a definition whose transform is a function merged with %s', (_name, declarations) => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      ${declarations}
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>`)
    expect(output).toContain(
      'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: format }'
    )
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger="#" />')
    expect(report).not.toHaveBeenCalled()
    expect(run(output!).output).toBeUndefined()
  })

  it.each([
    'import T = Other.T; export type X = T',
    'import T = Other.T; export namespace Inner { export type X = T }',
  ])('reads a const that shares its name with a namespace of types: %s', (body) => {
    const { output } = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      namespace FORMAT { ${body} }
      const a = <Box><Mention trigger="#" markup={FORMAT} /></Box>`)
    expect(output).toContain('createMarkupSerializer("#__id__")')
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger="#" />')
  })

  it.each([
    'namespace FORMAT { export import T = Other.T }',
    'namespace FORMAT { export const x = 1 }\nnamespace FORMAT { export const y = 1 }',
  ])('does not read a const past a namespace that is a value: %s', (namespaces) => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor() {
        ${namespaces}
        return <Box><Mention trigger="#" markup={FORMAT} /></Box>
      }`)
    expect(output).toBeUndefined()
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
  })

  describe('a namespace declared more than once', () => {
    const lines = (...declarations: string[]) =>
      run(`import { Mention } from 'react-mentions-ts'\n${declarations.join('\n')}`)

    it.each([
      ['Editor', 'namespace Editor { export const RegExp = (prefix: string) => prefix }'],
      ['Editor', 'namespace Editor { export function RegExp(prefix: string) { return prefix } }'],
      ['Editor', 'declare namespace Editor { const RegExp: (prefix: string) => string }'],
      ['Editor', 'declare namespace Editor { function RegExp(prefix: string): string }'],
      ['Editor', 'declare namespace Editor { export function RegExp(prefix: string): string }'],
      [
        'Editor',
        'declare namespace Editor { function f(prefix: string): string; export { f as RegExp } }',
      ],
      [
        'Editor',
        'const f = (prefix: string) => prefix\ndeclare namespace Editor { export { f as RegExp } }',
      ],
      [
        'Editor',
        'const f = (prefix: string) => prefix\ndeclare namespace Editor { export { f as "RegExp" } }',
      ],
      ['App.Editor', 'namespace App.Editor { export const RegExp = (prefix: string) => prefix }'],
      ['App.Editor', 'namespace App { export const RegExp = (prefix: string) => prefix }'],
      [
        'App.Editor',
        'declare namespace App { namespace Editor { const RegExp: (prefix: string) => string } }',
      ],
      [
        'App.Editor',
        'namespace App { export declare namespace Editor { const RegExp: (prefix: string) => string } }',
      ],
      ['Editor', 'namespace Editor { export import RegExp = Other.RegExp }'],
    ])('does not take what a part of %s exports for the global RegExp: %s', (name, part) => {
      const { output, report } = lines(
        part,
        `namespace ${name} { export const a = <Box><Mention trigger={RegExp('#')} displayTransform={label} /></Box> }`
      )
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
    })

    it.each([
      ['an exported const', "namespace Editor { export const FORMAT = '@__id__' }"],
      ['an ambient function', 'declare namespace Editor { function FORMAT(): string }'],
      [
        'its own name in quotes',
        'declare namespace Editor { const FORMAT: string; export { FORMAT as "FORMAT" } }',
      ],
      [
        'an alias in quotes',
        'declare namespace Editor { function f(): string; export { f as "FORMAT" } }',
      ],
      [
        'a merged local type and value in an export list',
        'declare namespace Editor { type T = string; const T: string; export { T as "FORMAT" } }',
      ],
      [
        'an exported type and the value another part exports under its name',
        'const T = "x"\nnamespace Editor { export const T = "@__id__" }\ndeclare namespace Editor { export type T = string; export { T as FORMAT } }',
      ],
      [
        'an exported interface and a function of a later part',
        'const T = "x"\ndeclare namespace Editor { export interface T { value: string } export { T as "FORMAT" } }\nnamespace Editor { export function T() {} }',
      ],
      [
        'an exported type and a value another part lists',
        'const T = "x"\ndeclare namespace Editor { function f(): string; export { f as T } }\ndeclare namespace Editor { export type T = string; export { T as FORMAT } }',
      ],
      [
        'a value another part exports when an outer type shares its name',
        'type T = number\nnamespace Editor { export const T = "@__id__" }\ndeclare namespace Editor { export { T as FORMAT } }',
      ],
      [
        'an ambient value another part exports when an outer interface shares its name',
        'interface T { value: string }\ndeclare namespace Editor { const T: "@__id__" }\ndeclare namespace Editor { export { T as FORMAT } }',
      ],
      [
        'a value in one part and an exported type in a second part',
        'type T = number\nnamespace Editor { export const T = "@__id__" }\ndeclare namespace Editor { export type T = string }\ndeclare namespace Editor { export { T as FORMAT } }',
      ],
      [
        'a chained export list across parts in reverse order',
        'type A = number\ndeclare namespace Editor { export type B = string; export { B as "FORMAT" } }\ndeclare namespace Editor { export { A as "B" } }\nnamespace Editor { export const A = "@__id__" }',
      ],
      [
        'a non-instantiated exported namespace merged with a value from another part',
        'namespace Editor { export const T = "@__id__" }\ndeclare namespace Editor { export namespace T { export type X = number } export { T as FORMAT } }',
      ],
    ])('leaves a name that another part exports for review: %s', (_name, part) => {
      const { output, report } = lines(
        "const FORMAT = '#__id__'",
        part,
        'namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }'
      )
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
    })

    it('tells private namespaces of one name apart across parent parts, but merges them in one part', () => {
      const acrossParts = lines(
        "const FORMAT = '#__id__'",
        "namespace App { namespace Editor { export const FORMAT = '@__id__' } }",
        'namespace App { namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> } }'
      )
      expect(acrossParts.output).toContain('createMarkupSerializer("#__id__")')

      const samePart = lines(
        "const FORMAT = '#__id__'",
        `namespace App {
          namespace Editor { export const FORMAT = '@__id__' }
          namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }
        }`
      )
      expect(samePart.output).toBeUndefined()
      expect(samePart.report).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('Review dynamic')
      )
    })

    it.each([
      ['a name another part keeps to itself', "namespace Editor { const FORMAT = '@__id__' }"],
      ['a type', 'namespace Editor { export type FORMAT = string }'],
      ['an import it keeps to itself', 'declare namespace Editor { import FORMAT = Other.FORMAT }'],
      [
        'a name hidden by an export list in an ambient part',
        'declare namespace Editor { const FORMAT: string; export {} }',
      ],
      [
        'a type-only alias in an ambient export list',
        'declare namespace Editor { type T = string; export { T as FORMAT } }',
      ],
      [
        'a local type shadowing an outer value in an ambient export list',
        'const T = "@__id__"\ndeclare namespace Editor { type T = string; export { T as FORMAT } }',
      ],
      [
        'a local type shadowing an outer value in a quoted ambient export list',
        'const T = "@__id__"\ndeclare namespace Editor { type T = string; export { T as "FORMAT" } }',
      ],
      [
        'an exported type that no other part has a value for',
        'const T = "@__id__"\ndeclare namespace Editor { export type T = string; export { T as FORMAT } }',
      ],
      [
        'an exported type in another part that no part has a value for',
        'const T = "@__id__"\ndeclare namespace Editor { export type T = string }\ndeclare namespace Editor { export { T as FORMAT } }',
      ],
      [
        'an ambient type in another part that no part has a value for',
        'const T = "@__id__"\ndeclare namespace Editor { type T = string }\ndeclare namespace Editor { export { T as FORMAT } }',
      ],
      [
        'a private type beside a value another part exports',
        'namespace Editor { export const T = "@__id__" }\ndeclare namespace Editor { type T = string; export { T as FORMAT } }',
      ],
      [
        'a private type listed in the same export list beside a value another part exports',
        'namespace Editor { export const T = "@__id__" }\ndeclare namespace Editor { type T = string; export { T, T as FORMAT } }',
      ],
      [
        'an exported type beside a value another part keeps to itself',
        'namespace Editor { const T = "@__id__" }\ndeclare namespace Editor { export type T = string; export { T as FORMAT } }',
      ],
      [
        'a local interface shadowing an outer value in an ambient export list',
        'const T = "@__id__"\ndeclare namespace Editor { interface T { value: string }; export { T as FORMAT } }',
      ],
      [
        'a local type-only namespace shadowing an outer value in an ambient export list',
        'const T = "@__id__"\ndeclare namespace Editor { namespace T { export type X = string }; export { T as "FORMAT" } }',
      ],
      [
        'a type-only specifier with a quoted export name',
        'declare namespace Editor { function f(): string; export { type f as "FORMAT" } }',
      ],
      [
        'a type-only export list with a quoted export name',
        'declare namespace Editor { function f(): string; export type { f as "FORMAT" } }',
      ],
      [
        'an unrelated quoted export name',
        'declare namespace Editor { function f(): string; export { f as "OTHER" } }',
      ],
      ['another namespace', "namespace Other { export const FORMAT = '@__id__' }"],
      ['one inside another', "namespace Other.Editor { export const FORMAT = '@__id__' }"],
      ['a string-named ambient module', 'declare module "Editor" { const FORMAT: string }'],
    ])('reads past %s', (_name, part) => {
      const { output } = lines(
        "const FORMAT = '#__id__'",
        part,
        'namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }'
      )
      expect(output).toContain('createMarkupSerializer("#__id__")')
    })

    const enclosing = (...declarations: string[]) =>
      lines(
        "const FORMAT = '#__id__'",
        ...declarations,
        'namespace App.Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }'
      )

    it.each([
      [
        'a type in an enclosing ambient namespace shadowing an outer value',
        "const T = '@__id__'",
        'declare namespace App { type T = string; namespace Editor { export { T as "FORMAT" } } }',
      ],
      [
        'an exported type in another part of an enclosing namespace',
        "const T = '@__id__'",
        'namespace App { export type T = string }\ndeclare namespace App { export namespace Editor { export { T as FORMAT } } }',
      ],
    ])('reads past %s', (_name, outer, part) => {
      expect(enclosing(outer, part).output).toContain('createMarkupSerializer("#__id__")')
    })

    it.each([
      'declare namespace Editor { function B(): string; export { B as A, A as FORMAT } }',
      'declare namespace Editor { export { A as FORMAT } }\ndeclare namespace Editor { type B = string; export { B as A } }',
      'const B = "@__id__"\ndeclare namespace Editor { export { A as FORMAT, B as A } }',
    ])('reads a name from the outer scope when only an export list makes it: %s', (parts) => {
      const withOuter = (outer: string) =>
        lines(
          outer,
          "const FORMAT = '#__id__'",
          parts,
          'namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }'
        )
      expect(withOuter('type A = number').output).toContain('createMarkupSerializer("#__id__")')
      const value = withOuter("const A = '@__id__'")
      expect(value.output).toBeUndefined()
      expect(value.report).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('Review dynamic')
      )
    })

    it.each([
      [
        'a nested namespace value past an enclosing type',
        'declare namespace App { type T = number; export namespace Editor { export { T as FORMAT } } }',
        'namespace App.Editor { export const T = "@__id__" }',
      ],
      [
        'an enclosing namespace value past its exported type',
        "const T = 'outer'\nnamespace App { export type T = string }\nnamespace App { export const T = '@__id__' }",
        'declare namespace App { export namespace Editor { export { T as FORMAT } } }',
      ],
    ])('leaves %s for review', (_name, first, second) => {
      const { output, report } = enclosing(first, second)
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
    })

    const aliasedTeam = (...extraParts: string[]) =>
      lines(
        'const team = { kind: "team", serializer: { id: "team", insert: () => "", parse: () => [] } }',
        'type A = number',
        'interface B {}',
        'namespace N { export const A = "@__id__" }',
        'declare namespace N { export { A as B } }',
        ...extraParts,
        'namespace N { team.kind = "#" }',
        'const ui = <Box><Mention definition={team} trigger="@" /><Mention trigger="#" markup="#__id__" /></Box>'
      )

    it.each([
      [
        'an outer type matching another part alias',
        ['declare namespace N { export { B as team } }'],
      ],
      [
        'a local unexported type even when another part exports the type',
        [
          'declare namespace N { export type B = number }',
          'declare namespace N { interface B {} export { B as team } }',
        ],
      ],
    ])('does not let %s hide a write to an outer definition', (_name, extraParts) => {
      const { output, report } = aliasedTeam(...extraParts)
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
    })

    it('merges a namespace exported type with another part alias when re-exported', () => {
      const { output, report } = aliasedTeam(
        'declare namespace N { export type B = number }',
        'declare namespace N { export { B as team } }'
      )
      expect(report).not.toHaveBeenCalled()
      expect(output).toContain('createMarkupSerializer("#__id__")')
    })

    it.each([
      [
        'a private declare namespace inside a non-ambient parent',
        'namespace App { declare namespace Editor { const FORMAT: string } }',
        'namespace App.Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }',
      ],
      [
        'a private dotted declare namespace inside a non-ambient parent',
        'namespace App { declare namespace Editor.Sub { const FORMAT: string } }',
        'namespace App.Editor.Sub { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }',
      ],
      [
        'a nested namespace hidden by an export list in an ambient parent',
        'declare namespace App { namespace Editor { const FORMAT: string }; export {} }',
        'namespace App.Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }',
      ],
      [
        'declare global beside namespace global',
        'declare global { const FORMAT: string }',
        'namespace global { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }',
      ],
      [
        'a namespace inside declare global beside namespace global.Editor',
        'declare global { namespace Editor { const FORMAT: string } }',
        'namespace global { export namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> } }',
      ],
      [
        'a namespace inside a string-named ambient module',
        'declare module "foo" { namespace Editor { const FORMAT: string } }',
        'namespace Editor { export const a = <Box><Mention trigger="#" markup={FORMAT} /></Box> }',
      ],
    ])('does not merge across %s', (_name, other, target) => {
      const { output } = lines("const FORMAT = '#__id__'", other, target)
      expect(output).toContain('createMarkupSerializer("#__id__")')
    })

    const team = `export const team = { kind: 'team', serializer: createMarkupSerializer('@[__display__](team:__id__)') }`
    const beside =
      'export const a = <Box><Mention trigger="@" definition={team} /><Mention trigger="#" markup="#__id__" /></Box>'
    it.each([
      ['another part sets', `namespace Editor { ${team}; ${beside} }`, "{ team.kind = '#' }"],
      ['another part deletes', `namespace Editor { ${team}; ${beside} }`, '{ delete team.kind }'],
      [
        'code outside sets on what another part exports',
        `namespace Editor { ${team} }\nEditor.team.kind = '#'`,
        `{ ${beside} }`,
      ],
    ])('gives no sibling a kind that %s', (_name, first, second) => {
      const { output, report } = lines(
        "import { createMarkupSerializer } from 'react-mentions-ts'",
        first,
        `namespace Editor ${second}`
      )
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
    })

    it('migrates beside a definition when a namespace changes its own namesake', () => {
      const { output, report } = lines(
        "import { createMarkupSerializer } from 'react-mentions-ts'",
        `${team}; ${beside}`,
        "namespace Editor { export const team = { kind: 'local' } }",
        "namespace Editor { team.kind = '#' }"
      )
      expect(output).toContain('const mentionDefinition1 = { kind: "#"')
      expect(report).not.toHaveBeenCalled()
    })

    it('still migrates beside a definition of its own part', () => {
      const { output } = lines(
        "import { createMarkupSerializer } from 'react-mentions-ts'",
        `namespace Editor { ${team}; ${beside} }`,
        'namespace Editor { export type T = string }'
      )
      expect(output).toContain('const mentionDefinition1 = { kind: "#"')
    })
  })

  it('keeps a function body var out of default parameter expressions and method parameters out of computed keys', () => {
    const defaultParamMarkup = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      function Editor(x = <Box><Mention trigger="#" markup={FORMAT} /></Box>) {
        var FORMAT = 'body:__id__'
        return x
      }`)
    expect(defaultParamMarkup.output).toContain('createMarkupSerializer("#__id__")')

    const defaultParamMutation =
      run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      function configure(x = (team.kind = '@')) {
        var team = { kind: 'local' }
        return x
      }
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" />
      </Box>`)
    expect(defaultParamMutation.output).toBeUndefined()
    expect(defaultParamMutation.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Review dynamic definition')
    )

    const computedMethodKey = run(`import { Mention } from 'react-mentions-ts'
      const FORMAT = '#__id__'
      const obj = {
        [pick(<Box><Mention trigger="#" markup={FORMAT} /></Box>)](FORMAT) {
          return FORMAT
        },
      }`)
    expect(computedMethodKey.output).toContain('createMarkupSerializer("#__id__")')
  })

  it.each(["team.kind = '@'", 'delete team.kind'])(
    'finds a write below a block that declares a namesake: %s',
    (write) => {
      const { output, report } =
        run(`import { Mention, createMarkupSerializer } from 'react-mentions-ts'
      const teamSerializer = createMarkupSerializer('@[__display__](team:__id__)')
      const team = { kind: 'team', serializer: teamSerializer }
      function configure(on) {
        if (on) { const team = { kind: 'local' }; log(team) }
        ${write}
      }
      const a = <Box>
        <Mention definition={team} trigger="~" />
        <Mention trigger="@" markup="@[__display__](user:__id__)" />
      </Box>`)
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('Review dynamic definition')
      )
    }
  )

  it('finds an assignment to a transform below a block that declares a namesake', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      function format(id) { return String(id) }
      function configure(on) {
        if (on) { let format = 1; log(format) }
        format = (id) => String(id).toUpperCase()
      }
      const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>`)
    expect(output).not.toContain('mentionDefinition')
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('stays inline'))
  })

  it('lifts a definition whose transform has a namesake in another block', () => {
    const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const format = (id) => String(id)
      function Editor({ on }) {
        if (on) { const format = 1; log(format) }
        return <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>
      }`)
    expect(output).toContain('<Mention definition={mentionDefinition1} trigger="#" />')
    expect(report).not.toHaveBeenCalled()
  })

  it('keeps a definition inline when its transform is of the block or the parameters', () => {
    for (const [parameter, statement] of [
      ['format', ''],
      ['', 'const format = (id) => String(id)'],
      ['', 'function format(id) { return String(id) }'],
    ]) {
      const { output, report } = run(`import { Mention } from 'react-mentions-ts'
      const format = (id) => id
      function Editor(${parameter}) {
        { ${statement}
          return <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box> }
      }`)
      expect(output).not.toContain('mentionDefinition')
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('stays inline'))
    }
  })
})

describe('the import of createMarkupSerializer', () => {
  const element = 'const a = <Box><Mention trigger="#" markup="#__id__" /></Box>'
  const declared = 'const mentionSerializer1 = createMarkupSerializer("#__id__")'

  it.each([
    ['one name', '{ Mention }', '{ Mention, createMarkupSerializer }'],
    ['a trailing comma', '{ Mention, }', '{ Mention, createMarkupSerializer, }'],
    ['an alias', '{ Mention as M }', '{ Mention as M, createMarkupSerializer }'],
    [
      'a type among them',
      '{ Mention, type MentionsInputProps }',
      '{ Mention, type MentionsInputProps, createMarkupSerializer }',
    ],
    [
      'a default beside them',
      'Styles, { Mention, MentionsInput }',
      'Styles, { Mention, MentionsInput, createMarkupSerializer }',
    ],
    [
      'a line for each name',
      '{\n  Mention,\n  MentionsInput,\n}',
      '{\n  Mention,\n  MentionsInput,\n  createMarkupSerializer,\n}',
    ],
    [
      'a line for each name and no trailing comma',
      '{\n  Mention,\n  MentionsInput\n}',
      '{\n  Mention,\n  MentionsInput,\n  createMarkupSerializer\n}',
    ],
    [
      'a line for each name, indented with tabs',
      '{\n\tMention,\n\tMentionsInput\n}',
      '{\n\tMention,\n\tMentionsInput,\n\tcreateMarkupSerializer\n}',
    ],
  ])('joins the names the file imports from the library, with %s', (_name, before, after) => {
    const tag = before.includes(' as M') ? element.replace('<Mention', '<M') : element
    const { output } = run(`import ${before} from 'react-mentions-ts'\n${tag}\n`)

    expect(output).toContain(`import ${after} from 'react-mentions-ts'\n${declared}\n`)
    expect(output!.match(/createMarkupSerializer/gu)).toHaveLength(2)
    expect(run(output!).output).toBeUndefined()
  })

  it('joins the last of several imports from the library, and no type-only one', () => {
    const { output } = run(
      [
        "import { Mention } from 'react-mentions-ts'",
        "import { MentionsInput } from 'react-mentions-ts'",
        "import type { MentionsInputProps } from 'react-mentions-ts'",
        element,
      ].join('\n')
    )

    expect(output).toContain(
      [
        "import { Mention } from 'react-mentions-ts'",
        "import { MentionsInput, createMarkupSerializer } from 'react-mentions-ts'",
        "import type { MentionsInputProps } from 'react-mentions-ts'",
        declared,
      ].join('\n')
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('keeps the line endings of a list with a line for each name', () => {
    const { output } = run(
      `import {\r\n  Mention,\r\n  MentionsInput,\r\n} from 'react-mentions-ts'\r\n${element}\r\n`
    )

    expect(output).toContain(
      `import {\r\n  Mention,\r\n  MentionsInput,\r\n  createMarkupSerializer,\r\n} from 'react-mentions-ts'\r\n${declared}\r\n`
    )
    expect(output).not.toMatch(/(?<!\r)\n/u)
  })

  it('gets a line of its own when the file imports no name from the library', () => {
    const options = { component: 'Mention' }
    const { output } = run(
      `import * as Mentions from 'react-mentions-ts'\nconst { Mention } = Mentions\n${element}\n`,
      options
    )

    expect(output).toContain(
      `import * as Mentions from 'react-mentions-ts'\nimport { createMarkupSerializer } from "react-mentions-ts"\n${declared}\n`
    )
    expect(run(output!, options).output).toBeUndefined()
  })

  it('skips a separate inline-type-only import in favor of a value import', () => {
    const { output } = run(
      [
        "import { Mention } from 'react-mentions-ts'",
        "import { type MentionsInputProps } from 'react-mentions-ts'",
        element,
      ].join('\n')
    )

    expect(output).toContain(
      [
        "import { Mention, createMarkupSerializer } from 'react-mentions-ts'",
        "import { type MentionsInputProps } from 'react-mentions-ts'",
        declared,
      ].join('\n')
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('joins a multiline value import that ends with an inline type specifier', () => {
    const { output } = run(
      [
        'import {',
        '  Mention,',
        '  type MentionsInputProps,',
        "} from 'react-mentions-ts'",
        element,
      ].join('\n')
    )

    expect(output).toContain(
      [
        'import {',
        '  Mention,',
        '  type MentionsInputProps,',
        '  createMarkupSerializer,',
        "} from 'react-mentions-ts'",
        declared,
      ].join('\n')
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('gets a line of its own when the file only has an inline-type-only import from the library', () => {
    const options = { component: 'Mention' }
    const { output } = run(
      [
        "import { type MentionsInputProps } from 'react-mentions-ts'",
        'declare const Mention: unknown',
        element,
      ].join('\n'),
      options
    )

    expect(output).toContain(
      [
        "import { type MentionsInputProps } from 'react-mentions-ts'",
        'import { createMarkupSerializer } from "react-mentions-ts"',
        declared,
      ].join('\n')
    )
    expect(run(output!, options).output).toBeUndefined()
  })

  it('is left alone when the file already imports it', () => {
    const { output } = run(
      `import { Mention, createMarkupSerializer as make } from 'react-mentions-ts'\n${element}\n`
    )

    expect(output).toContain(
      `import { Mention, createMarkupSerializer as make } from 'react-mentions-ts'\nconst mentionSerializer1 = make("#__id__")\n`
    )
  })
})

describe('indentation and a byte order mark', () => {
  const imports = (names: string) => `import { ${names} } from 'react-mentions-ts'`
  const declared = [
    'const mentionSerializer1 = createMarkupSerializer("#__id__")',
    'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }',
  ]

  it.each([
    ['tabs', '\t', '\t\t'],
    ['tabs after spaces', ' \t ', '\t  \t'],
    ['spaces', '  ', '    '],
  ])('edits a file indented with %s where each edit belongs', (_name, one, two) => {
    const component = (mention: string[]) => [
      'function Editor() {',
      `${one}return (`,
      `${two}<Box>`,
      ...mention.map((line) => `${two}${one}${line}`),
      `${two}</Box>`,
      `${one})`,
      '}',
      '',
    ]
    const { output } = run(
      [
        imports('Mention'),
        ...component(['<Mention', `${one}trigger="#"`, `${one}markup="#__id__"`, '/>']),
      ].join('\n')
    )

    expect(output).toBe(
      [
        imports('Mention, createMarkupSerializer'),
        ...declared,
        '',
        ...component(['<Mention definition={mentionDefinition1}', `${one}trigger="#"`, '/>']),
      ].join('\n')
    )
    expect(run(output!).output).toBeUndefined()
  })

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('keeps a byte order mark, and edits after it, in a file in %s', (_name, eol) => {
    const element = (props: string) => `const a = <Box><Mention ${props} /></Box>`
    const { output } = run(
      [`\uFEFF${imports('Mention')}`, element('trigger="#" markup="#__id__"'), ''].join(eol)
    )

    expect(output).toBe(
      [
        `\uFEFF${imports('Mention, createMarkupSerializer')}`,
        ...declared,
        '',
        element('definition={mentionDefinition1} trigger="#"'),
        '',
      ].join(eol)
    )
    expect(run(output!).output).toBeUndefined()
  })

  it('declares below a byte order mark in a file that opens with other code', () => {
    const { output } = run(
      `\uFEFFconst boot = 1\n${imports('Mention')}\nconst a = <Box><Mention trigger="#" markup="#__id__" /></Box>\n`
    )

    expect(output!.startsWith(`\uFEFF${declared.join('\n')}\nconst boot = 1\n`)).toBe(true)
    expect(run(output!).output).toBeUndefined()
  })
})

describe('line endings', () => {
  it('changes none of the text it does not migrate', () => {
    const imports = (names: string) => `import { ${names} } from 'react-mentions-ts'\n`
    const before = imports('Mention, createMarkupSerializer')
    const after = `const b = <Box><Mention trigger="a\nb" /></Box>\r\nconst c = 1\n`
    const { output } = run(
      `${imports('Mention')}const a = <Box><Mention trigger="#" markup="#__id__" /></Box>\r\n${after}`
    )
    expect(output!.startsWith(before)).toBe(true)
    expect(
      output!.endsWith(
        `const a = <Box><Mention definition={mentionDefinition1} trigger="#" /></Box>\r\n${after}`
      )
    ).toBe(true)
    // What it adds ends as the file's first line does.
    expect(output!.slice(before.length, output!.indexOf('const a'))).not.toContain('\r')
  })

  it('preserves anchor line endings in mixed-EOL files for both top and placed declarations', () => {
    const topMixed =
      "import React from 'react'\n" +
      "import { Mention } from 'react-mentions-ts'\r\n" +
      'const a = <Box><Mention trigger="#" markup="#__id__" /></Box>\r\n'
    const topOut = run(topMixed).output!
    expect(topOut).toBe(
      "import React from 'react'\n" +
        "import { Mention, createMarkupSerializer } from 'react-mentions-ts'\r\n" +
        'const mentionSerializer1 = createMarkupSerializer("#__id__")\n' +
        'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }\n\n' +
        'const a = <Box><Mention definition={mentionDefinition1} trigger="#" /></Box>\r\n'
    )
    expect(run(topOut).output).toBeUndefined()

    const placedLfWithCrlfAnchor =
      "import { Mention } from 'react-mentions-ts'\n" +
      'const format = (id) => String(id)\r\n' +
      'const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>\r\n'
    const placedLfOut = run(placedLfWithCrlfAnchor).output!
    expect(placedLfOut).toContain(
      'const format = (id) => String(id)\r\n' +
        'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: format }\n' +
        'const a = '
    )
    expect(run(placedLfOut).output).toBeUndefined()

    const placedCrlfWithLfAnchor =
      "import { Mention } from 'react-mentions-ts'\r\n" +
      'const format = (id) => String(id)\n' +
      'const a = <Box><Mention trigger="#" markup="#__id__" displayTransform={format} /></Box>\r\n'
    const placedCrlfOut = run(placedCrlfWithLfAnchor).output!
    expect(placedCrlfOut).toContain(
      'const format = (id) => String(id)\n' +
        'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1, displayTransform: format }\r\n' +
        'const a = '
    )
    expect(run(placedCrlfOut).output).toBeUndefined()
  })

  it('removes multiline attributes cleanly in CRLF files and preserves CR-only endings', () => {
    const crlfAttrs = [
      "import { Mention } from 'react-mentions-ts'",
      'const a = <Box><Mention',
      '  trigger="#"',
      '  markup="#__id__"',
      '  data={p}',
      '/></Box>',
      '',
    ].join('\r\n')
    const crlfOut = run(crlfAttrs).output!
    expect(crlfOut).not.toMatch(/(?<!\r)\n/u)
    expect(crlfOut).toContain(
      '<Mention definition={mentionDefinition1}\r\n  trigger="#"\r\n  data={p}\r\n/>'
    )
    expect(run(crlfOut).output).toBeUndefined()

    const crOnly =
      "import { Mention } from 'react-mentions-ts'\r" +
      'const a = <Box><Mention trigger="#" markup="#__id__" /></Box>\r'
    const crOut = run(crOnly).output!
    expect(crOut).not.toContain('\n')
    expect(crOut).toContain(
      "import { Mention, createMarkupSerializer } from 'react-mentions-ts'\rconst mentionSerializer1"
    )
    expect(run(crOut).output).toBeUndefined()
  })

  it.each([
    ['LF', '/* a\rb */\n', '\n'],
    ['CRLF', '/* a\rb */\r\n', '\r\n'],
    ['CRLF, one of them damaged', '// a\r\r\n', '\r\n'],
  ])(
    'joins no added line with a stray CR above the imports of a file in %s',
    (_name, header, eol) => {
      const element = (props: string) => `const a = <Box><Mention ${props} /></Box>${eol}`
      const imports = (names: string) =>
        `${header}import { ${names} } from 'react-mentions-ts'${eol}`
      const { output } = run(imports('Mention') + element('trigger="#" markup="#__id__"'))
      expect(output).toBe(
        [
          `${imports('Mention, createMarkupSerializer')}const mentionSerializer1 = createMarkupSerializer("#__id__")`,
          'const mentionDefinition1 = { kind: "#", serializer: mentionSerializer1 }',
          '',
          element('definition={mentionDefinition1} trigger="#"'),
        ].join(eol)
      )
      expect(run(output!).output).toBeUndefined()
    }
  )

  it('copies an inline transform with the line endings it has', () => {
    // eslint-disable-next-line no-template-curly-in-string -- the template is in the code under test.
    const transform = '(id) => {\r\n  return `a\n${id}`\r\n}'
    const { output } = run(
      `import { Mention } from 'react-mentions-ts'\r\nconst a = <Box><Mention trigger="#" displayTransform={${transform}} /></Box>\r\n`
    )
    expect(output).toContain(`displayTransform: ${transform}}} trigger="#" />`)
    expect(run(output!).output).toBeUndefined()
  })

  it.each([
    ['markup', 'trigger="#" markup="#\n__id__"'],
    ['markup', 'trigger="#" markup="#\r\n__id__"'],
    ['markup', 'trigger="#" markup="#\r__id__"'],
    ['trigger', 'trigger="a\r\nb" displayTransform={format}'],
    ['trigger', 'trigger="a\rb" displayTransform={format}'],
  ])('reports a %s that spans lines, whose text depends on the compiler', (_name, props) => {
    for (const options of [{}, { serializerExpressions: true }]) {
      const { output, report } = run(
        `import { Mention } from 'react-mentions-ts'\nconst a = <Box><Mention ${props} /></Box>`,
        options
      )
      expect(output).toBeUndefined()
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review dynamic'))
    }
  })
})

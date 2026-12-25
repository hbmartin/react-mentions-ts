import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

interface Rule {
  readonly selector: string
  readonly atRules: readonly string[]
  readonly declarations: ReadonlyArray<readonly [property: string, value: string]>
}

const css = readFileSync(path.resolve('packages/core/styles/base.css'), 'utf8')

const sourceDirectory = path.resolve('packages/core/src')
const source = readdirSync(sourceDirectory, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('.spec.'))
  .map((file) => readFileSync(path.join(sourceDirectory, file), 'utf8'))
  .join('\n')

/** The index just past the bracket that closes the one opened before `start`. */
const closingIndex = (text: string, start: number, open: string, close: string): number => {
  let depth = 1
  let index = start
  while (depth > 0 && index < text.length) {
    if (text[index] === open) depth += 1
    if (text[index] === close) depth -= 1
    index += 1
  }
  return index
}

const parseDeclarations = (body: string): Rule['declarations'] =>
  body
    .split(';')
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration.length > 0)
    .map((declaration) => {
      const colon = declaration.indexOf(':')
      return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()] as const
    })

/** Style rules of this plain stylesheet, with the at-rules around each. Keyframes are left out. */
const parseRules = (text: string, atRules: readonly string[] = []): Rule[] => {
  const rules: Rule[] = []
  let index = 0
  for (let open = text.indexOf('{'); open !== -1; open = text.indexOf('{', index)) {
    const prelude = text.slice(index, open).trim().replaceAll(/\s+/g, ' ')
    index = closingIndex(text, open + 1, '{', '}')
    const body = text.slice(open + 1, index - 1)
    if (prelude.startsWith('@keyframes')) continue
    if (prelude.startsWith('@')) {
      rules.push(...parseRules(body, [...atRules, prelude]))
    } else {
      rules.push({ selector: prelude, atRules, declarations: parseDeclarations(body) })
    }
  }
  return rules
}

/** Each `var(--rm-…, default)` in a value, as the variable's name and its default. */
const themeVariableUses = (value: string): Array<readonly [name: string, fallback: string]> => {
  const uses: Array<readonly [string, string]> = []
  for (const match of value.matchAll(/var\((--rm-[a-z-]+)\s*([,)])/g)) {
    expect(match[2], `${value} must provide a fallback for ${match[1]}`).toBe(',')
    const start = match.index + match[0].length
    uses.push([match[1], value.slice(start, closingIndex(value, start, '(', ')') - 1).trim()])
  }
  return uses
}

const isColourProperty = (property: string): boolean =>
  property.includes('color') ||
  /^(?:background|border(?:-(?:top|right|bottom|left))?|outline|fill|stroke)$/.test(property)

const rules = parseRules(css.replaceAll(/\/\*[\s\S]*?\*\//g, ''))
const declarations = rules.flatMap((rule) => rule.declarations)

describe('the base stylesheet', () => {
  it('has rules to check', () => {
    expect(rules.length).toBeGreaterThan(15)
    expect(declarations.length).toBeGreaterThan(40)
  })

  it('wraps every selector in :where(), so that any rule of an app wins', () => {
    for (const { selector } of rules) {
      // Only a pseudo-element may follow: it cannot go inside :where().
      const wrapped = /^:where\((.+)\)(?:::placeholder)?$/.exec(selector)
      expect(wrapped, selector).not.toBeNull()
      // The one :where() spans the whole selector, not just its first part.
      const inner = wrapped?.[1] ?? ''
      expect(closingIndex(`${inner})`, 0, '(', ')'), selector).toBe(inner.length + 1)
    }
  })

  it('selects only slots and state attributes that the components render', () => {
    const selectors = rules.map(({ selector }) => selector).join('\n')
    const slots = new Set([...selectors.matchAll(/\[data-slot='([a-z-]+)'\]/g)].map((m) => m[1]))
    const states = new Set(
      [...selectors.matchAll(/\[(data-[a-z-]+)[=\]]/g)]
        .map((match) => match[1])
        .filter((name) => name !== 'data-slot')
    )

    // In JSX, or as a key of the props the input is given.
    const rendered = new Set(
      [...source.matchAll(/data-slot(?:="|': ')([a-z-]+)/g)].map((match) => match[1])
    )

    expect(slots.size).toBeGreaterThan(10)
    expect([...slots].filter((name) => !rendered.has(name))).toEqual([])

    expect([...states].toSorted()).toEqual([
      'data-focused',
      'data-multi-line',
      'data-plain-text',
      'data-status-type',
    ])
    for (const state of states) {
      expect(source, state).toContain(`${state}=`)
    }
  })

  it('takes every colour from a theme variable', () => {
    const noColour = new Set(['0', 'none', 'inherit', 'transparent', 'currentColor'])
    const withoutColorMix = '@supports not (color: color-mix(in oklab, red, blue))'

    const fixed = rules
      // The greys for a browser that cannot mix colours stand in for a tint of a variable.
      .filter(({ atRules }) => !atRules.includes(withoutColorMix))
      .flatMap(({ selector, declarations: own }) =>
        own
          .filter(([property]) => isColourProperty(property))
          .filter(([, value]) => !noColour.has(value) && !value.includes('var(--rm-'))
          .map(([property, value]) => `${selector} { ${property}: ${value} }`)
      )

    expect(fixed).toEqual([])
    // The same check finds the two grey tints, which shows that it can fail.
    expect(rules.filter(({ atRules }) => atRules.includes(withoutColorMix))).toHaveLength(2)
  })

  it('gives each theme variable one default and declares none', () => {
    const defaults: Record<string, string[]> = {}
    for (const [, value] of declarations) {
      for (const [name, fallback] of themeVariableUses(value)) {
        defaults[name] = [...new Set([...(defaults[name] ?? []), fallback])]
      }
    }

    // The documented defaults: system colours and mixes of the surrounding text colour.
    expect(defaults).toEqual({
      '--rm-border': ['rgb(127 127 127 / 0.4)'],
      '--rm-card': ['Field'],
      '--rm-foreground': ['FieldText'],
      '--rm-muted-foreground': ['color-mix(in srgb, currentColor 60%, transparent)'],
      '--rm-primary': ['LinkText'],
      '--rm-popover': ['Canvas'],
      '--rm-popover-foreground': ['CanvasText'],
      '--rm-muted': ['rgb(127 127 127 / 0.15)'],
      '--rm-destructive': ['color-mix(in srgb, red 65%, currentColor)'],
    })

    // Declared on :root, a variable would be resolved there and ignore a theme set further down.
    expect(declarations.filter(([property]) => property.startsWith('--'))).toEqual([])
  })
})

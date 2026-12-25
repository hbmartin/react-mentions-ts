// @vitest-environment node
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { compile } from 'tailwindcss'
import { joinClassNames } from './classMerger'
import {
  buildClassNames,
  mentionClassName,
  mentionsTextClassName,
  rootClassName,
} from './defaultClassNames'

const require = createRequire(import.meta.url)
const helperPath = path.resolve('packages/react-mentions-ts/styles/tailwind.css')
const helperCss = readFileSync(helperPath, 'utf8')
const baseCss = readFileSync(path.resolve('packages/core/styles/base.css'), 'utf8')
const tailwindPath = require.resolve('tailwindcss/index.css')
// eslint-disable-next-line security/detect-non-literal-fs-filename -- resolved from the static package specifier above.
const tailwindCss = readFileSync(tailwindPath, 'utf8')

// Every state of the slots whose default classes depend on it.
const classNames = buildClassNames(joinClassNames)
const resolved = [
  rootClassName,
  mentionClassName,
  mentionsTextClassName,
  ...[true, false].flatMap((flag) => [
    typeof classNames.input === 'function' ? classNames.input({ singleLine: flag }) : undefined,
    typeof classNames.suggestionItem === 'function'
      ? classNames.suggestionItem({ focused: flag })
      : undefined,
  ]),
  ...(['empty', 'error'] as const).map((type) =>
    typeof classNames.suggestionsStatus === 'function'
      ? classNames.suggestionsStatus({ type, plainText: true })
      : undefined
  ),
  ...Object.values(classNames).filter((className) => typeof className === 'string'),
]
const defaultClasses = [...new Set(resolved.flatMap((className) => className?.split(/\s+/) ?? []))]

/** The CSS a Tailwind 4 app gets for `classes` when it imports the helper and adds `appCss`. */
const build = async (
  appCss: string,
  classes: readonly string[],
  order: 'helper-first' | 'app-first' = 'helper-first'
): Promise<string> => {
  const entry =
    order === 'helper-first'
      ? `@import 'tailwindcss';\n@import 'helper';\n${appCss}`
      : `@import 'tailwindcss';\n${appCss}\n@import 'helper';`
  const compiler = await compile(entry, {
    base: path.resolve('.'),
    // The two stylesheets such an app imports, and no other file.
    loadStylesheet: (id) =>
      Promise.resolve(
        id === 'helper'
          ? { path: helperPath, base: path.dirname(helperPath), content: helperCss }
          : { path: tailwindPath, base: path.dirname(tailwindPath), content: tailwindCss }
      ),
  })
  return compiler.build([...classes])
}

const selectorOf = (className: string): string =>
  `.${className.replaceAll(/[^\w-]/g, String.raw`\$&`)}`

/** On one line, however the helper stylesheet wraps a long value. */
const onOneLine = (value: string): string =>
  value.trim().replaceAll(/\s+/g, ' ').replaceAll('( ', '(').replaceAll(' )', ')')

/** The first declaration of the rule for `className`. */
const declarationOf = (css: string, className: string): string => {
  const opening = `${selectorOf(className)} {`
  const start = css.indexOf(opening)
  return start === -1
    ? `no rule for ${className}`
    : onOneLine(css.slice(start + opening.length, css.indexOf(';', start)))
}

/** The entire normalized rule block starting at `selector`, including nested `@supports`. */
const ruleBlockOf = (css: string, selector: string): string => {
  const start = css.indexOf(selector)
  if (start === -1) {
    return `no rule for ${selector}`
  }
  const open = css.indexOf('{', start)
  let depth = 1
  let end = open
  while (depth > 0 && end < css.length) {
    end += 1
    if (css[end] === '{') {
      depth += 1
    } else if (css[end] === '}') {
      depth -= 1
    }
  }
  return onOneLine(css.slice(open + 1, end))
}

/** The last fallback of a theme colour: what it is when nothing else is set. */
const neutralOf = (value: string): string => {
  const fallback = /^(?:var|--theme)\(--[a-z-]+, (.+)\)$/.exec(onOneLine(value))
  return fallback ? neutralOf(fallback[1]) : onOneLine(value)
}

/** Each `var(--rm-…, fallback)` of a stylesheet, as pairs of the variable and its fallback. */
const themeVariableFallbacks = (css: string): Array<[name: string, fallback: string]> =>
  css
    .split('var(--rm-')
    .slice(1)
    .map((rest) => {
      const comma = rest.indexOf(',')
      if (comma === -1) {
        throw new Error(`Missing fallback in var(--rm-${rest.slice(0, 32)}`)
      }
      // The fallback ends at the bracket that closes this var().
      let depth = 1
      let end = comma
      while (depth > 0 && end < rest.length) {
        end += 1
        if (rest[end] === '(') {
          depth += 1
        } else if (rest[end] === ')') {
          depth -= 1
        }
      }
      if (depth !== 0) {
        throw new Error(`Unclosed var(--rm-${rest.slice(0, 32)}`)
      }
      return [`--rm-${rest.slice(0, comma)}`, rest.slice(comma + 1, end).trim()]
    })

const themeColours = [...helperCss.matchAll(/--color-(rm-[a-z-]+):\s*([^;]+);/g)].map(
  ([, name, value]) => ({ name, value })
)

describe('the default classes in a Tailwind 4 build', () => {
  it('finds classes on every slot', () => {
    expect(defaultClasses.length).toBeGreaterThan(50)
    expect(defaultClasses).toContain('bg-rm-card')
    expect(defaultClasses).toContain('data-[focused=true]:bg-rm-primary/10')
    expect(defaultClasses).toContain('text-rm-destructive')
  })

  it('all produce CSS in an app whose theme defines none of their colours', async () => {
    const css = await build('', defaultClasses)

    expect(defaultClasses.filter((className) => !css.includes(selectorOf(className)))).toEqual([])
  })

  it('declare no theme variable, so that one set on any ancestor takes effect', async () => {
    const css = await build('@theme { --color-card: #fafafa; }', defaultClasses)

    expect(css).toContain('var(--rm-card,')
    expect(css).not.toMatch(/--rm-[a-z-]+\s*:/)
    expect(css).not.toMatch(/--color-rm-[a-z-]+\s*:/)
  })
})

describe('the colour of a default class', () => {
  it('is neutral in an app whose theme has no colour of that name', async () => {
    const css = await build('', defaultClasses)

    expect(declarationOf(css, 'bg-rm-card')).toBe('background-color: var(--rm-card, Field)')
    expect(declarationOf(css, 'text-rm-foreground')).toBe('color: var(--rm-foreground, FieldText)')
    expect(declarationOf(css, 'bg-rm-popover')).toBe('background-color: var(--rm-popover, Canvas)')
    expect(declarationOf(css, 'text-rm-popover-foreground')).toBe(
      'color: var(--rm-popover-foreground, CanvasText)'
    )
    expect(declarationOf(css, 'border-rm-border')).toBe(
      'border-color: var(--rm-border, rgb(127 127 127 / 0.4))'
    )
    expect(declarationOf(css, 'text-rm-primary')).toBe('color: var(--rm-primary, LinkText)')
    expect(ruleBlockOf(css, selectorOf('text-rm-muted-foreground'))).toContain(
      'color: var(--rm-muted-foreground, color-mix(in srgb, currentColor 60%, transparent))'
    )
    expect(
      ruleBlockOf(css, `${selectorOf('placeholder:text-rm-muted-foreground')}::placeholder`)
    ).toContain(
      'color: var(--rm-muted-foreground, color-mix(in srgb, currentColor 60%, transparent))'
    )
    expect(ruleBlockOf(css, selectorOf('text-rm-destructive'))).toContain(
      'color: var(--rm-destructive, color-mix(in srgb, red 65%, currentColor))'
    )
  })

  it('preserves opacity modifiers with live theme and neutral fallbacks', async () => {
    const css = await build('@theme { --color-primary: #6366f1; }', defaultClasses)

    expect(ruleBlockOf(css, selectorOf('bg-rm-primary/20'))).toContain(
      'background-color: color-mix(in oklab, var(--rm-primary, var(--color-primary, LinkText)) 20%, transparent)'
    )
    expect(
      ruleBlockOf(css, `${selectorOf('data-[focused=true]:bg-rm-primary/10')}[data-focused="true"]`)
    ).toContain(
      'background-color: color-mix(in oklab, var(--rm-primary, var(--color-primary, LinkText)) 10%, transparent)'
    )
    expect(ruleBlockOf(css, selectorOf('supports-[backdrop-filter]:bg-rm-popover/95'))).toContain(
      'background-color: color-mix(in oklab, var(--rm-popover, Canvas) 95%, transparent)'
    )
  })

  it('is the theme colour of that name, read where it is used, in an app that has one', async () => {
    const css = await build(
      '@theme { --color-card: #fafafa; --color-primary: #6366f1; }',
      defaultClasses
    )

    // A reference, not the value: a theme that changes --color-card further down is followed.
    expect(declarationOf(css, 'bg-rm-card')).toBe(
      'background-color: var(--rm-card, var(--color-card, Field))'
    )
    expect(declarationOf(css, 'text-rm-primary')).toBe(
      'color: var(--rm-primary, var(--color-primary, LinkText))'
    )
    expect(css).toContain('--color-card: #fafafa;')
    // A colour the theme leaves out stays neutral.
    expect(declarationOf(css, 'bg-rm-popover')).toBe('background-color: var(--rm-popover, Canvas)')
  })

  it('follows the app theme whether @theme comes before or after the helper import', async () => {
    const css = await build(
      '@theme { --color-card: #fafafa; --color-primary: #6366f1; }',
      defaultClasses,
      'app-first'
    )

    expect(declarationOf(css, 'bg-rm-card')).toBe(
      'background-color: var(--rm-card, var(--color-card, Field))'
    )
    expect(declarationOf(css, 'text-rm-primary')).toBe(
      'color: var(--rm-primary, var(--color-primary, LinkText))'
    )
  })

  it('follows a theme that points its colours at variables of its own', async () => {
    const css = await build(
      '@theme inline { --color-card: var(--card); --color-popover: var(--popover); }',
      defaultClasses
    )

    expect(declarationOf(css, 'bg-rm-card')).toBe(
      'background-color: var(--rm-card, var(--card, Field))'
    )
    expect(declarationOf(css, 'bg-rm-popover')).toBe(
      'background-color: var(--rm-popover, var(--popover, Canvas))'
    )
  })

  it('takes the background and foreground of a theme that has no card, popover or primary', async () => {
    const css = await build(
      '@theme { --color-background: #101014; --color-foreground: #eeeeee; }',
      defaultClasses
    )

    // Light text from the theme on a neutral white card would be unreadable.
    expect(declarationOf(css, 'bg-rm-card')).toBe(
      'background-color: var(--rm-card, var(--color-background, Field))'
    )
    expect(declarationOf(css, 'text-rm-foreground')).toBe(
      'color: var(--rm-foreground, var(--color-foreground, FieldText))'
    )
    expect(declarationOf(css, 'bg-rm-popover')).toBe(
      'background-color: var(--rm-popover, var(--color-background, Canvas))'
    )
    expect(declarationOf(css, 'text-rm-popover-foreground')).toBe(
      'color: var(--rm-popover-foreground, var(--color-foreground, CanvasText))'
    )
    expect(declarationOf(css, 'text-rm-primary')).toBe(
      'color: var(--rm-primary, var(--color-foreground, LinkText))'
    )
  })
})

describe('the theme colours of the Tailwind helper', () => {
  it('each read the theme variable of their own name first', () => {
    expect(themeColours).toHaveLength(9)
    expect(
      themeColours.filter(({ name, value }) => !onOneLine(value).startsWith(`var(--${name}, `))
    ).toEqual([])
  })

  it('end in the neutral colours of the base stylesheet of the core', () => {
    // The core's own spec checks that each variable has one fallback there.
    const base = Object.fromEntries(themeVariableFallbacks(baseCss))
    const helper = Object.fromEntries(
      themeColours.map(({ name, value }) => [`--${name}`, neutralOf(value)])
    )

    expect(Object.keys(base)).toHaveLength(9)
    expect(helper).toEqual(base)
  })

  it('are the only colours the default classes name', () => {
    const colours = new Set(themeColours.map(({ name }) => name))
    const named = defaultClasses.flatMap((className) => {
      const colour = /(?:^|:)(?:bg|text|border|divide)-(rm-[a-z-]+)/.exec(className)
      return colour ? [colour[1]] : []
    })

    expect(named.length).toBeGreaterThan(10)
    expect(named.filter((name) => !colours.has(name))).toEqual([])
    expect([...colours].filter((name) => !named.includes(name))).toEqual([])
  })
})

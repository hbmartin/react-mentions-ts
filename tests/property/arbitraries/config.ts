import * as fc from 'fast-check'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import Mention from '../../../src/Mention'
import type {
  MentionChildConfig,
  MentionComponentProps,
  MentionDefinition,
  DisplayTransform,
} from '../../../src/types'
import createMarkupSerializer from '../../../src/utils/createMarkupSerializer'
import readConfigFromChildren from '../../../src/utils/readConfigFromChildren'
import { DEFAULT_MENTION_PROPS } from '../../../src/MentionDefaultProps'
import { anyTemplate, describeTemplate, templateLiteralChars } from './markup'
import type { MarkupTemplate } from './markup'

export interface NamedDisplayTransform {
  readonly name: string
  readonly transform: DisplayTransform
}

export const DISPLAY_TRANSFORMS: ReadonlyArray<NamedDisplayTransform> = [
  { name: 'default', transform: DEFAULT_MENTION_PROPS.displayTransform },
  {
    name: 'display-only',
    transform: (id, display) => display ?? String(id),
  },
  { name: 'wrapped-id', transform: (id) => `<${String(id)}>` },
]

export interface ConfigCase {
  readonly label: string
  readonly config: MentionChildConfig[]
  readonly templates: MarkupTemplate[]
  /** Characters that appear in any template outside its placeholders. */
  readonly literalChars: ReadonlySet<string>
  /** Compact form for counterexamples. */
  readonly [fc.toStringMethod]?: () => string
}

// v7: a serializer no longer carries its template (`serializer.id` is gone), so every
// case names the templates it built its config from.
const toCase = (label: string, config: MentionChildConfig[], markups: string[]): ConfigCase => {
  const templates = markups.map(describeTemplate)
  const literalChars = new Set(templates.flatMap(({ markup }) => [...templateLiteralChars(markup)]))
  return {
    label,
    config,
    templates,
    literalChars,
    // Counterexamples print the label, not the functions inside the config.
    [fc.toStringMethod]: () => `ConfigCase(${label})`,
  }
}

/** One `Mention`, built by hand the way the existing specs build config. */
export const singleChildConfig: fc.Arbitrary<ConfigCase> = fc
  .record({
    template: anyTemplate,
    displayTransform: fc.constantFrom(...DISPLAY_TRANSFORMS),
  })
  .map(({ template, displayTransform }) => {
    const definition: MentionDefinition = {
      kind: 'single',
      serializer: createMarkupSerializer(template.markup),
      displayTransform: displayTransform.transform,
    }
    return toCase(
      `single ${template.markup} (${displayTransform.name})`,
      [
        {
          data: [],
          definition,
          displayTransform: definition.displayTransform as DisplayTransform,
          serializer: definition.serializer,
        },
      ],
      [template.markup]
    )
  })

/** Trigger strings: ASCII punctuation, alone or doubled. */
export const TRIGGERS = ['@', '#', ':', '+', '!', '$', '&', '/', '~', '^', '|', '%', '@@', '::']

interface ChildSpec {
  readonly trigger: string
  readonly displayTransform?: NamedDisplayTransform
}

// v7 reads the trigger-derived template `${trigger}[__display__](__id__)` for a child
// without a definition, and needs distinct kinds. Children that share a trigger, or set a
// display transform, take a definition instead, the way the v7 codemod writes them: the
// k-th child sharing a trigger keeps 6.0's automatic `|k` suffix.
const markupsFor = (children: ReadonlyArray<ChildSpec>): string[] => {
  const counts = new Map<string, number>()
  for (const { trigger } of children) {
    counts.set(trigger, (counts.get(trigger) ?? 0) + 1)
  }
  const seen = new Map<string, number>()
  return children.map(({ trigger }) => {
    const base = `${trigger}[__display__](__id__)`
    if ((counts.get(trigger) ?? 0) < 2) {
      return base
    }
    const occurrence = seen.get(trigger) ?? 0
    seen.set(trigger, occurrence + 1)
    return `${base}|${occurrence}`
  })
}

const childElements = (
  children: ReadonlyArray<ChildSpec>,
  markups: ReadonlyArray<string>
): ReactElement<MentionComponentProps>[] =>
  children.map(({ trigger, displayTransform }, index) => {
    const needsDefinition = displayTransform !== undefined || markups[index].includes('|')
    const definition: MentionDefinition | undefined = needsDefinition
      ? {
          kind: `${trigger}#${index}`,
          serializer: createMarkupSerializer(markups[index]),
          ...(displayTransform === undefined
            ? {}
            : { displayTransform: displayTransform.transform }),
        }
      : undefined
    return createElement(Mention, {
      key: index,
      trigger,
      data: [],
      ...(definition === undefined ? {} : { definition }),
    }) as ReactElement<MentionComponentProps>
  })

const childrenCase = (label: string, children: ReadonlyArray<ChildSpec>): ConfigCase => {
  const markups = markupsFor(children)
  return toCase(label, readConfigFromChildren(childElements(children, markups)), markups)
}

/** A fixed config from `Mention` children with the given triggers and default props. */
export const childrenCaseFor = (triggers: ReadonlyArray<string>): ConfigCase =>
  childrenCase(
    `children ${triggers.join(' ')}`,
    triggers.map((trigger) => ({ trigger }))
  )

/**
 * One to three `Mention` children through the real `readConfigFromChildren`
 * pipeline: trigger-derived templates, with `|N` suffixes when triggers repeat.
 */
export const childrenConfig: fc.Arbitrary<ConfigCase> = fc
  .array(
    fc.record({
      trigger: fc.constantFrom(...TRIGGERS),
      displayTransform: fc.option(fc.constantFrom(...DISPLAY_TRANSFORMS), { nil: undefined }),
    }),
    { minLength: 1, maxLength: 3 }
  )
  .map((children) => {
    const label = children
      .map(({ trigger, displayTransform }) => `${trigger}(${displayTransform?.name ?? 'default'})`)
      .join(' ')
    return childrenCase(`children ${label}`, children)
  })

export const anyConfig: fc.Arbitrary<ConfigCase> = fc.oneof(singleChildConfig, childrenConfig)

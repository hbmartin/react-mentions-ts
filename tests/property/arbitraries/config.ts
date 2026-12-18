import * as fc from 'fast-check'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import Mention from '../../../src/Mention'
import type {
  MentionChildConfig,
  MentionComponentProps,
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

const toCase = (label: string, config: MentionChildConfig[]): ConfigCase => {
  const templates = config.map((child) => describeTemplate(child.serializer.id))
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
  .map(({ template, displayTransform }) =>
    toCase(`single ${template.markup} (${displayTransform.name})`, [
      {
        data: [],
        markup: template.markup,
        displayTransform: displayTransform.transform,
        serializer: createMarkupSerializer(template.markup),
      },
    ])
  )

/** Trigger strings: ASCII punctuation, alone or doubled. */
export const TRIGGERS = ['@', '#', ':', '+', '!', '$', '&', '/', '~', '^', '|', '%', '@@', '::']

const childElements = (
  children: ReadonlyArray<{ trigger: string; displayTransform?: NamedDisplayTransform }>
): ReactElement<MentionComponentProps>[] =>
  children.map(
    ({ trigger, displayTransform }, index) =>
      createElement(Mention, {
        key: index,
        trigger,
        data: [],
        ...(displayTransform === undefined ? {} : { displayTransform: displayTransform.transform }),
      }) as ReactElement<MentionComponentProps>
  )

/** A fixed config from `Mention` children with the given triggers and default props. */
export const childrenCaseFor = (triggers: ReadonlyArray<string>): ConfigCase =>
  toCase(
    `children ${triggers.join(' ')}`,
    readConfigFromChildren(childElements(triggers.map((trigger) => ({ trigger }))))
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
    const elements = childElements(children)
    const label = children
      .map(({ trigger, displayTransform }) => `${trigger}(${displayTransform?.name ?? 'default'})`)
      .join(' ')
    return toCase(`children ${label}`, readConfigFromChildren(elements))
  })

export const anyConfig: fc.Arbitrary<ConfigCase> = fc.oneof(singleChildConfig, childrenConfig)

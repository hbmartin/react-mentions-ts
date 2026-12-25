import * as fc from 'fast-check'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import Mention from '../../../src/Mention'
import type { MentionComponentProps, MentionDataItem, MentionDefinition } from '../../../src/types'
import createMarkupSerializer from '../../../src/utils/createMarkupSerializer'
import { makeTriggerRegex } from '../../../src/utils/makeTriggerRegex'
import readConfigFromChildren from '../../../src/utils/readConfigFromChildren'
import type { ConfigCase } from '../arbitraries/config'
import { describeTemplate, templateLiteralChars } from '../arbitraries/markup'
import type { MarkupTemplate } from '../arbitraries/markup'
import { KNOWN_BUGS, REPLACEMENT_PATTERN_CHARS, avoids } from '../knownBugs'

/**
 * A rendered `MentionsInput` setup for the model-based suites: its `Mention`
 * children, each with array data, and the flags that change editing.
 */
export interface Scenario {
  readonly name: string
  readonly children: ReadonlyArray<MentionChildSpec>
  readonly singleLine: boolean
  /** Compact form for counterexamples. */
  readonly [fc.toStringMethod]?: () => string
}

export interface MentionChildSpec {
  readonly trigger: string | RegExp
  /**
   * For a RegExp trigger, the rule it was built with: what the models expect it to
   * open. A string trigger opens a query with the default rule.
   */
  readonly rule?: QueryRule
  readonly data: ReadonlyArray<MentionDataItem>
  /** v7: a template other than the trigger's default goes in a `definition`. */
  readonly markup?: string
  /** v7: distinct kinds are required; set one with `markup` for children sharing a trigger. */
  readonly kind?: string
  readonly appendSpaceOnAdd?: boolean
}

/** A trigger's query rule, as the README and the makeTriggerRegex JSDoc describe it. */
export interface QueryRule {
  readonly trigger: string
  readonly allowSpaceInQuery: boolean
  readonly ignoreAccents: boolean
}

/** The rule a child declares: its string trigger with the defaults, or its `rule`. */
export const queryRuleOf = (child: MentionChildSpec): QueryRule => {
  if (typeof child.trigger === 'string') {
    return { trigger: child.trigger, allowSpaceInQuery: false, ignoreAccents: false }
  }
  if (child.rule === undefined) {
    throw new Error('A scenario child with a RegExp trigger must declare its rule')
  }
  return child.rule
}

const definitionCache = new Map<MentionChildSpec, MentionDefinition>()

/** A stable `definition` for a child with its own template (README "Upgrading to v7"). */
const definitionOf = (child: MentionChildSpec): MentionDefinition | undefined => {
  if (child.markup === undefined) {
    return undefined
  }
  const cached = definitionCache.get(child)
  if (cached !== undefined) {
    return cached
  }
  const definition: MentionDefinition = {
    kind: child.kind ?? String(child.trigger),
    serializer: createMarkupSerializer(child.markup),
  }
  definitionCache.set(child, definition)
  return definition
}

/** The template v7 reads for a child: its own, or `${trigger}[__display__](__id__)`. */
const markupOf = (child: MentionChildSpec): string =>
  child.markup ??
  (typeof child.trigger === 'string'
    ? `${child.trigger}[__display__](__id__)`
    : '@[__display__](__id__)')

// Names with the punctuation, scripts and symbols real directories hold.
const PEOPLE: MentionDataItem[] = [
  { id: 'alice', display: 'Alice Smith' },
  { id: 'bob', display: 'Bob' },
  { id: 'celine', display: 'Céline Jõe' },
  { id: 'dee', display: 'Dee 👍🏽' },
  { id: 'brk', display: 'Bracket ] Guy' },
  { id: 'par', display: 'Paren (x) Pal' },
  { id: 'u(1)', display: 'Uno' },
  { id: 'dol', display: 'Dollar $& Sign' },
  { id: '42', display: 'Agent 42' },
]

const TAGS: MentionDataItem[] = [
  { id: 'news', display: 'news' },
  { id: 'nested', display: 'nested-tag' },
  { id: 'fr', display: 'français' },
  { id: 'emoji', display: '🎉party' },
]

const named = (scenario: Scenario): Scenario => ({
  ...scenario,
  [fc.toStringMethod]: () => `Scenario(${JSON.stringify(scenario.name)})`,
})

export const SCENARIOS: ReadonlyArray<Scenario> = [
  named({ name: 'one @ mention', children: [{ trigger: '@', data: PEOPLE }], singleLine: false }),
  named({
    name: '@ people and # tags with a space after tags',
    children: [
      { trigger: '@', data: PEOPLE },
      { trigger: '#', data: TAGS, appendSpaceOnAdd: true },
    ],
    singleLine: false,
  }),
  named({
    name: 'a template without __display__',
    children: [{ trigger: '@', data: PEOPLE, markup: '@<__id__>' }],
    singleLine: false,
  }),
  // v7 needs distinct kinds: children sharing a trigger take definitions with the
  // `|0` and `|1` serializers 6.0 generated for them (README "Upgrading to v7").
  named({
    name: 'two Mentions sharing @',
    children: [
      {
        trigger: '@',
        data: PEOPLE.slice(0, 4),
        kind: 'person',
        markup: '@[__display__](__id__)|0',
      },
      { trigger: '@', data: TAGS, kind: 'tag', markup: '@[__display__](__id__)|1' },
    ],
    singleLine: false,
  }),
  named({
    name: 'single line, spaces allowed in queries',
    // v7: a RegExp trigger needs a definition (readConfigFromChildren throws without one).
    children: [
      {
        trigger: makeTriggerRegex('@', { allowSpaceInQuery: true }),
        rule: { trigger: '@', allowSpaceInQuery: true, ignoreAccents: false },
        data: PEOPLE,
        kind: '@',
        markup: '@[__display__](__id__)',
      },
    ],
    singleLine: true,
  }),
]

const elementsFor = (
  scenario: Scenario,
  dataFor: (childIndex: number) => MentionDataItem[]
): ReactElement<MentionComponentProps>[] =>
  scenario.children.map((child, index) => {
    // The types can't see it, but every scenario gives a RegExp trigger a markup, so a definition.
    const props = {
      trigger: child.trigger,
      data: dataFor(index),
      ...(child.markup === undefined ? {} : { definition: definitionOf(child) }),
      ...(child.appendSpaceOnAdd === true ? { appendSpaceOnAdd: true } : {}),
    } as MentionComponentProps
    return createElement(Mention, { key: index, ...props }) as ReactElement<MentionComponentProps>
  })

const templateCache = new Map<Scenario, MarkupTemplate[]>()

const templatesOf = (scenario: Scenario): MarkupTemplate[] => {
  const cached = templateCache.get(scenario)
  if (cached !== undefined) {
    return cached
  }
  const templates = scenario.children.map((child) => describeTemplate(markupOf(child)))
  templateCache.set(scenario, templates)
  return templates
}

/**
 * The items of a child the scenario uses. Left out:
 * - items whose id or display holds the character that ends its placeholder in
 *   the child's template. README "Custom serializer for IDs containing `)`"
 *   puts those outside what a template serializer supports.
 * - items an active known bug would trip over.
 */
export const usableItems = (scenario: Scenario, childIndex: number): MentionDataItem[] => {
  const template = templatesOf(scenario)[childIndex]
  return scenario.children[childIndex].data.filter(({ id, display }) => {
    const shown = display ?? String(id)
    if (template.idTerminator !== '' && String(id).includes(template.idTerminator)) {
      return false
    }
    if (
      template.hasDisplay &&
      template.displayTerminator !== '' &&
      shown.includes(template.displayTerminator)
    ) {
      return false
    }
    return !(
      avoids(KNOWN_BUGS.replacementPatterns) &&
      [...`${String(id)}${shown}`].some((char) => REPLACEMENT_PATTERN_CHARS.has(char))
    )
  })
}

const elementCache = new Map<Scenario, ReactElement<MentionComponentProps>[]>()

/** The scenario's `Mention` children. Cached, so data arrays keep their identity across renders. */
export const mentionElements = (scenario: Scenario): ReactElement<MentionComponentProps>[] => {
  const cached = elementCache.get(scenario)
  if (cached !== undefined) {
    return cached
  }
  const elements = elementsFor(scenario, (index) => usableItems(scenario, index))
  elementCache.set(scenario, elements)
  return elements
}

const configCases = new Map<Scenario, ConfigCase>()

/** The config `MentionsInput` builds for the scenario, read through the real pipeline. */
export const scenarioConfigCase = (scenario: Scenario): ConfigCase => {
  const cached = configCases.get(scenario)
  if (cached !== undefined) {
    return cached
  }
  const config = readConfigFromChildren(mentionElements(scenario))
  const templates = templatesOf(scenario)
  const configCase: ConfigCase = {
    label: scenario.name,
    config,
    templates,
    literalChars: new Set(templates.flatMap(({ markup }) => [...templateLiteralChars(markup)])),
  }
  configCases.set(scenario, configCase)
  return configCase
}

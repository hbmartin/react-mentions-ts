import * as fc from 'fast-check'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import Mention from '../../../src/Mention'
import type { MentionComponentProps, MentionDataItem } from '../../../src/types'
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
  readonly data: ReadonlyArray<MentionDataItem>
  readonly markup?: string
  readonly appendSpaceOnAdd?: boolean
}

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
  named({
    name: 'two Mentions sharing @',
    children: [
      { trigger: '@', data: PEOPLE.slice(0, 4) },
      { trigger: '@', data: TAGS },
    ],
    singleLine: false,
  }),
  named({
    name: 'single line, spaces allowed in queries',
    children: [{ trigger: makeTriggerRegex('@', { allowSpaceInQuery: true }), data: PEOPLE }],
    singleLine: true,
  }),
]

const elementsFor = (
  scenario: Scenario,
  dataFor: (childIndex: number) => MentionDataItem[]
): ReactElement<MentionComponentProps>[] =>
  scenario.children.map(
    (child, index) =>
      createElement(Mention, {
        key: index,
        trigger: child.trigger,
        data: dataFor(index),
        ...(child.markup === undefined ? {} : { markup: child.markup }),
        ...(child.appendSpaceOnAdd === true ? { appendSpaceOnAdd: true } : {}),
      }) as ReactElement<MentionComponentProps>
  )

const templateCache = new Map<Scenario, MarkupTemplate[]>()

const templatesOf = (scenario: Scenario): MarkupTemplate[] => {
  const cached = templateCache.get(scenario)
  if (cached !== undefined) {
    return cached
  }
  const templates = readConfigFromChildren(
    elementsFor(scenario, (index) => [...scenario.children[index].data])
  ).map((child) => describeTemplate(child.serializer.id))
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

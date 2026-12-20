import { useImperativeHandle, useState } from 'react'
import type { Ref } from 'react'
import { expect } from 'vitest'
import type { MockInstance } from 'vitest'
import { MentionsInput } from '../../../src'
import type {
  MentionsInputChangeEvent,
  MentionsInputClassNames,
  MentionsInputHandle,
} from '../../../src/types'
import { toExpectedMention } from '../arbitraries/edits'
import { mentionSelectionState } from '../arbitraries/selection'
import { isEnabled } from '../env'
import { KNOWN_BUGS, avoids } from '../knownBugs'
import type { KnownBug } from '../knownBugs'
import { displayOf, isCollapsed, openSuggestions, suggestionsAt } from './mentionsModel'
import type { EditorModel } from './mentionsModel'
import { mentionElements, scenarioConfigCase } from './scenarios'
import type { Scenario } from './scenarios'

// The controlled harness and the invariants shared by the model-based suites:
// jsdom (tests/property/model) and Vitest browser mode (tests/browser).

export interface Recorder {
  value: string
  readonly changes: MentionsInputChangeEvent[]
}

export interface HarnessControls {
  readonly setValue: (value: string) => void
}

export interface HarnessProps {
  readonly scenario: Scenario
  readonly recorder: Recorder
  readonly controlsRef: Ref<HarnessControls>
  readonly handleRef: Ref<MentionsInputHandle>
  readonly classNames?: MentionsInputClassNames
  readonly autoResize?: boolean
}

export function Harness({
  scenario,
  recorder,
  controlsRef,
  handleRef,
  classNames,
  autoResize,
}: HarnessProps) {
  const [value, setValue] = useState('')
  useImperativeHandle(controlsRef, () => ({ setValue }), [])
  return (
    <MentionsInput
      ref={handleRef}
      value={value}
      singleLine={scenario.singleLine}
      classNames={classNames}
      autoResize={autoResize}
      a11ySuggestionsListLabel="Suggestions"
      onMentionsChange={(change) => {
        recorder.changes.push(change)
        recorder.value = change.value
        setValue(change.value)
      }}
    >
      {mentionElements(scenario)}
    </MentionsInput>
  )
}

/** What the invariants read from a rendered harness. */
export interface View {
  readonly input: HTMLTextAreaElement | HTMLInputElement
  readonly container: HTMLElement
  readonly recorder: Recorder
  readonly consoleError: MockInstance<typeof console.error>
}

export const optionTexts = (real: View): string[] =>
  [...real.container.ownerDocument.querySelectorAll('[role="option"]')].map(
    (option) => option.textContent ?? ''
  )

// While a pinned counterexample replays, the steps check everything, known bugs included.
let replaying = false

/** Runs `body` with every exclusion off, for replaying a pinned counterexample. */
export const whileReplaying = async (body: () => Promise<void>): Promise<void> => {
  replaying = true
  try {
    await body()
  } finally {
    replaying = false
  }
}

/** Whether a step leaves out, or stops checking, what a known bug breaks. */
export const relaxFor = (entry: KnownBug): boolean => !replaying && avoids(entry)

/**
 * Whether a paste or insertText leaves its caret where PBT-025 puts it: its text equals
 * the selected text, so v7 finds nothing to change and leaves the range selected.
 */
export const sameTextKeepsSelection = (model: EditorModel, nextValue: string): boolean =>
  model.selectionStart !== model.selectionEnd &&
  nextValue === model.value.value &&
  relaxFor(KNOWN_BUGS.sameTextInsertKeepsSelection)

// PBT_STATS=1 prints how often each step ran and which states the runs reached,
// to check that the generators reach picks, open lists and stored mentions.
export const showStats = isEnabled('PBT_STATS')
export const stepCounts = new Map<string, number>()

const countStep = (step: string, model: EditorModel): void => {
  if (!showStats) {
    return
  }
  const labels = [
    `step ${step.replace(/\(.*$/s, '')}`,
    `${model.scenario.name}`,
    `mentions in value: ${Math.min(model.value.mentions.length, 3)}${model.value.mentions.length >= 3 ? '+' : ''}`,
    `suggestions check: ${model.suggestionsCheck}`,
  ]
  if (model.suggestionsCheck === 'exact' && openSuggestions(model).length > 0) {
    labels.push('list open with options')
  }
  for (const label of labels) {
    stepCounts.set(label, (stepCounts.get(label) ?? 0) + 1)
  }
}

/** The combobox's aria-controls and aria-activedescendant name a rendered listbox and option. */
export const expectAriaReferencesExist = (input: HTMLElement): void => {
  const controlsId = input.getAttribute('aria-controls')
  if (controlsId !== null) {
    expect(input.ownerDocument.getElementById(controlsId)?.getAttribute('role')).toBe('listbox')
  }
  const activeId = input.getAttribute('aria-activedescendant')
  if (activeId !== null) {
    const active = input.ownerDocument.getElementById(activeId)
    expect(active?.getAttribute('role')).toBe('option')
    expect(active?.getAttribute('aria-selected')).toBe('true')
  }
}

export const checkInvariants = (model: EditorModel, real: View, step: string): void => {
  const { input, recorder } = real
  countStep(step, model)

  expect(input.value).toBe(model.value.plain)
  expect(recorder.value).toBe(model.value.value)

  const lastChange = recorder.changes.at(-1)
  if (lastChange !== undefined && lastChange.value === recorder.value) {
    expect(lastChange.plainTextValue).toBe(model.value.plain)
    // v7 reports each mention's kind and its stored and plain ranges.
    const { config } = scenarioConfigCase(model.scenario)
    expect(lastChange.mentions.map((mention) => toExpectedMention(config, mention))).toEqual(
      model.value.mentions
    )
  }

  const highlighter = real.container.querySelector('[data-slot="highlighter"]')
  expect(highlighter?.textContent).toBe(`${input.value} `)

  if (model.selectionKnown) {
    expect([input.selectionStart, input.selectionEnd]).toEqual([
      model.selectionStart,
      model.selectionEnd,
    ])
  } else {
    model.selectionStart = input.selectionStart ?? 0
    model.selectionEnd = input.selectionEnd ?? model.selectionStart
    model.selectionKnown = true
  }

  // README "Caret-Driven Styling Hooks": each mention the selection reaches carries its state.
  const start = input.selectionStart ?? 0
  const end = input.selectionEnd ?? start
  expect(
    [...(highlighter?.querySelectorAll('[data-mention-selection]') ?? [])].map((element) => [
      element.textContent,
      element.getAttribute('data-mention-selection'),
    ])
  ).toEqual(
    model.value.mentions.flatMap((mention) => {
      const state = mentionSelectionState(mention, start, end)
      return state === null ? [] : [[mention.display, state]]
    })
  )

  const shown = optionTexts(real)
  if (model.suggestionsCheck === 'exact') {
    expect(shown).toEqual(openSuggestions(model).map(({ item }) => displayOf(item)))
  } else if (model.suggestionsCheck === 'current' && shown.length > 0) {
    const current = isCollapsed(model)
      ? suggestionsAt(model.scenario, model.value, model.selectionStart).map(({ item }) =>
          displayOf(item)
        )
      : []
    for (const text of shown) {
      expect(current).toContain(text)
    }
  }

  // The overlay also opens, without options, to say a query found nothing.
  const ownerDocument = real.container.ownerDocument
  const overlay = ownerDocument.querySelector('[data-slot="suggestions"]')
  expect(input.getAttribute('aria-expanded')).toBe(String(overlay !== null))
  if (!(shown.length === 0 && relaxFor(KNOWN_BUGS.ariaRefsWithoutOptions))) {
    expectAriaReferencesExist(input)
  }

  expect(real.consoleError).not.toHaveBeenCalled()
}

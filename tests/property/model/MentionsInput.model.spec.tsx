import { fc, test } from '@fast-check/vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { createRef } from 'react'
import type { RefObject } from 'react'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { MentionsInputHandle } from '../../../src/types'
import {
  deletionLosesCaret,
  isInsideMention,
  snapOutOfMentions,
  touchesMention,
} from '../arbitraries/edits'
import { buildValueModel, createMentionSegment } from '../arbitraries/value'
import type { Segment } from '../arbitraries/value'
import { commandsConstraints, propertyTimeout, scaledRuns } from '../fcConfig'
import { KNOWN_BUGS } from '../knownBugs'
import {
  Harness,
  checkInvariants,
  relaxFor,
  showStats,
  stepCounts,
  whileReplaying,
} from './harness'
import type { HarnessControls, Recorder, View } from './harness'
import {
  afterUnrefreshedEdit,
  createEditorModel,
  displayOf,
  isCollapsed,
  openSuggestions,
  pickSuggestion,
  refreshed,
  replaceSelection,
  replaceSelectionWithText,
  segmentsBetween,
  setCaret,
} from './mentionsModel'
import type { EditorModel } from './mentionsModel'
import { SCENARIOS, queryRuleOf, scenarioConfigCase, usableItems } from './scenarios'
import type { Scenario } from './scenarios'

// Model-based test of the component in jsdom (plan, Layer 2). Each run renders
// a controlled MentionsInput for one scenario and applies a random sequence of
// user actions through DOM events, the way tests/MentionsInput.spec.tsx does.
// After every step the rendered component must agree with the model:
//
// - the input shows the model's plain text, and the parent holds its markup
// - the last onMentionsChange event carries that value and its mentions
// - the highlighter mirrors the input text
// - the caret is where the contract puts it
// - the suggestions are the ones for the query at the caret, never stale ones
// - the combobox ARIA attributes point at what is rendered
// - nothing is logged through console.error

interface Real extends View {
  readonly controls: RefObject<HarnessControls | null>
  readonly handle: RefObject<MentionsInputHandle | null>
  clipboard: Map<string, string>
}

type MentionsCommand = fc.AsyncCommand<EditorModel, Real>

// Lets the data provider's promises, React updates and layout effects finish,
// then fires the `selectionchange` a browser would send after the caret moved.
const settle = async (real: Real): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await act(async () => {
    document.dispatchEvent(new Event('selectionchange'))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  if (document.activeElement !== real.input) {
    real.input.focus()
  }
}

/**
 * Moves the DOM selection and sends the events a browser sends: `select` only
 * when text is selected, and `selectionchange` for every move.
 */
const moveSelection = (real: Real, start: number, end: number): void => {
  real.input.setSelectionRange(start, end)
  if (start !== end) {
    fireEvent.select(real.input)
  }
  act(() => {
    document.dispatchEvent(new Event('selectionchange'))
  })
}

/** Puts the DOM selection, and so the component's, where the model has it. */
const placeSelection = (model: EditorModel, real: Real): void => {
  if (
    real.input.selectionStart !== model.selectionStart ||
    real.input.selectionEnd !== model.selectionEnd
  ) {
    moveSelection(real, model.selectionStart, model.selectionEnd)
  }
}

const typeIntoInput = (real: Real, newPlain: string, caret: number): void => {
  fireEvent.change(real.input, {
    target: { value: newPlain, selectionStart: caret, selectionEnd: caret },
  })
}

const clipboardData = (store: Map<string, string>) => ({
  getData: (type: string): string => store.get(type) ?? '',
  setData: (type: string, data: string): void => {
    store.set(type, data)
  },
})

afterAll(() => {
  if (showStats) {
    const lines = [...stepCounts].sort(([left], [right]) => left.localeCompare(right))
    process.stderr.write(`\n${lines.map(([label, count]) => `${count}\t${label}`).join('\n')}\n`)
  }
})

// ---------------------------------------------------------------------------
// Commands

const position = (value: number, length: number): number => value % (length + 1)

// v7 keeps a pasted line break in a single-line value and hides it from the <input>
// (docs/architecture/v7/README.md section 2, "An input removes CR and LF"). The model
// counts the caret in plain text, so it leaves line breaks out of single-line scenarios;
// "single-line inputs hide the line breaks the value keeps" below checks the contract.
const hasLineBreak = (text: string): boolean => /[\r\n]/.test(text)

class SelectCommand implements MentionsCommand {
  constructor(
    readonly anchor: number,
    readonly focus: number
  ) {}

  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    const length = model.value.plain.length
    const [start, end] = [position(this.anchor, length), position(this.focus, length)].sort(
      (left, right) => left - right
    )
    const moved = start !== model.selectionStart || end !== model.selectionEnd
    moveSelection(real, start, end)
    model.selectionStart = start
    model.selectionEnd = end
    model.selectionKnown = true
    if (moved) {
      refreshed(model)
    }
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => `Select(${this.anchor}, ${this.focus})`
}

class TypeCommand implements MentionsCommand {
  constructor(readonly text: string) {}

  check = (model: EditorModel): boolean => !(model.scenario.singleLine && this.text.includes('\n'))

  async run(model: EditorModel, real: Real): Promise<void> {
    placeSelection(model, real)
    const { selectionStart: start, selectionEnd: end } = model
    const plain = model.value.plain
    const caret = start + this.text.length
    const typed = plain.slice(0, start) + this.text + plain.slice(end)
    typeIntoInput(real, typed, caret)
    // v7 reads a native change before growing it to whole mentions, and allows a no-op
    // (docs/architecture/v7/README.md section 3, step 1): typing the selected text over
    // itself changes nothing, even inside a mention, and leaves the caret after it.
    if (typed === plain) {
      setCaret(model, caret, true)
      refreshed(model)
      await settle(real)
      checkInvariants(model, real, this.toString())
      return
    }

    const touches = touchesMention(model.value, start, end) || isInsideMention(model.value, start)
    const next = replaceSelection(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, !(touches && relaxFor(KNOWN_BUGS.caretAfterMentionEdit)))
    refreshed(model)
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => `Type(${JSON.stringify(this.text)})`
}

/**
 * What people do most: type a trigger and the first letters of a name. A space
 * goes first unless the caret already follows whitespace or starts the text.
 */
class TypeQueryCommand implements MentionsCommand {
  constructor(
    readonly child: number,
    readonly item: number,
    readonly letters: number
  ) {}

  private textFor(model: EditorModel): string {
    const childIndex = this.child % model.scenario.children.length
    const triggerText = queryRuleOf(model.scenario.children[childIndex]).trigger
    const items = usableItems(model.scenario, childIndex)
    const name = items.length === 0 ? '' : displayOf(items[this.item % items.length])
    const before = model.value.plain.slice(0, model.selectionStart)
    const separator = before === '' || /\s$/.test(before) ? '' : ' '
    return `${separator}${triggerText}${[...name].slice(0, this.letters).join('')}`
  }

  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    await new TypeCommand(this.textFor(model)).run(model, real)
  }

  toString = (): string => `TypeQuery(${this.child}, ${this.item}, ${this.letters})`
}

/** Backspace (`forward` false) or Delete: removes the selection, or one code point next to the caret. */
class DeleteCommand implements MentionsCommand {
  constructor(readonly forward: boolean) {}

  check = (model: EditorModel): boolean =>
    !isCollapsed(model) ||
    (this.forward ? model.selectionEnd < model.value.plain.length : model.selectionStart > 0)

  async run(model: EditorModel, real: Real): Promise<void> {
    placeSelection(model, real)
    const plain = model.value.plain
    let { selectionStart: start, selectionEnd: end } = model
    if (start === end) {
      if (this.forward) {
        end += (plain.codePointAt(end) ?? 0) > 0xff_ff ? 2 : 1
      } else {
        const before = plain.charCodeAt(start - 1)
        start -= before >= 0xdc_00 && before <= 0xdf_ff && start >= 2 ? 2 : 1
      }
    }
    typeIntoInput(real, plain.slice(0, start) + plain.slice(end), start)

    const caretLost = deletionLosesCaret(model.value, start, end)
    const next = replaceSelection({ ...model, selectionStart: start, selectionEnd: end }, '')
    model.value = next.value
    setCaret(model, next.caret, !(caretLost && relaxFor(KNOWN_BUGS.caretLostAfterMentionDelete)))
    refreshed(model)
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => (this.forward ? 'Delete' : 'Backspace')
}

/** Moves through the open suggestions with the arrow keys, then picks one with Enter or Tab. */
class PickCommand implements MentionsCommand {
  constructor(
    readonly moves: ReadonlyArray<1 | -1>,
    readonly key: 'Enter' | 'Tab'
  ) {}

  check = (model: EditorModel): boolean =>
    model.suggestionsCheck === 'exact' && openSuggestions(model).length > 0

  async run(model: EditorModel, real: Real): Promise<void> {
    const open = openSuggestions(model)
    for (const move of this.moves) {
      fireEvent.keyDown(
        real.input,
        move === 1 ? { key: 'ArrowDown', keyCode: 40 } : { key: 'ArrowUp', keyCode: 38 }
      )
    }
    const focus = this.moves.reduce<number>(
      (index, move) => (index + move + open.length) % open.length,
      0
    )
    fireEvent.keyDown(real.input, { key: this.key, keyCode: this.key === 'Enter' ? 13 : 9 })

    const picked = open[focus]
    const next = pickSuggestion(model, picked)
    model.value = next.value
    const shownDiffers = next.inserted.some(
      (segment) => segment.kind === 'mention' && segment.shown !== displayOf(picked.item)
    )
    const caretKnown = !(shownDiffers && relaxFor(KNOWN_BUGS.caretAfterPick))
    setCaret(model, next.caret, caretKnown)
    model.dismissed = true
    model.suggestionsCheck = caretKnown ? 'exact' : 'unchecked'
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string =>
    `Pick(${this.moves.map((move) => (move === 1 ? '↓' : '↑')).join('')}${this.key})`
}

class EscapeCommand implements MentionsCommand {
  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    fireEvent.keyDown(real.input, { key: 'Escape', keyCode: 27 })
    if (model.suggestionsCheck !== 'unchecked') {
      model.dismissed = true
      model.suggestionsCheck = 'exact'
    }
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => 'Escape'
}

class PasteCommand implements MentionsCommand {
  /** `null` pastes what the last cut put on the clipboard. */
  constructor(readonly text: string | null) {}

  check = (model: EditorModel): boolean =>
    (this.text !== null || model.clipboard !== null) &&
    !(model.scenario.singleLine && hasLineBreak(this.text ?? ''))

  async run(model: EditorModel, real: Real): Promise<void> {
    placeSelection(model, real)
    const store = this.text === null ? real.clipboard : new Map([['text/plain', this.text]])
    fireEvent.paste(real.input, { clipboardData: clipboardData(store) })

    if (this.text === null ? model.clipboard?.length === 0 : this.text === '') {
      // A paste without text changes nothing, and the selection stays. A cut with nothing
      // selected leaves such a clipboard. The model's own cut says so: asking the real clipboard
      // would accept a cut that wrote nothing.
      await settle(real)
      checkInvariants(model, real, this.toString())
      return
    }

    const next =
      this.text === null
        ? replaceSelection(model, model.clipboard ?? [])
        : replaceSelectionWithText(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, true)
    model.suggestionsCheck = afterUnrefreshedEdit(model)
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string =>
    this.text === null ? 'PasteClipboard' : `Paste(${JSON.stringify(this.text)})`
}

class CutCommand implements MentionsCommand {
  check = (model: EditorModel): boolean =>
    !(
      relaxFor(KNOWN_BUGS.cutWithoutSelection) &&
      isCollapsed(model) &&
      isInsideMention(model.value, model.selectionStart)
    )

  async run(model: EditorModel, real: Real): Promise<void> {
    placeSelection(model, real)
    real.clipboard = new Map()
    fireEvent.cut(real.input, { clipboardData: clipboardData(real.clipboard) })

    if (isCollapsed(model)) {
      // A cut with nothing selected changes nothing, even with the caret inside a mention
      // (PBT-006, fixed in v7). While that bug was active, check() kept this case out.
      model.clipboard = []
      await settle(real)
      checkInvariants(model, real, this.toString())
      return
    }

    const { selectionStart: start, selectionEnd: end } = model
    const snapped = snapOutOfMentions(model.value.segments, start, end)
    model.clipboard = segmentsBetween(model.value, start, end)
    expect(real.clipboard.get('text/plain')).toBe(model.value.plain.slice(start, end))
    const next = replaceSelection(model, '')
    model.value = next.value
    setCaret(model, next.caret, !(snapped.start !== start && relaxFor(KNOWN_BUGS.caretAfterCut)))
    model.suggestionsCheck = model.selectionKnown ? afterUnrefreshedEdit(model) : 'unchecked'
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => 'Cut'
}

/** The imperative `insertText` handle (README "Imperative API"). */
class InsertTextCommand implements MentionsCommand {
  constructor(readonly text: string) {}

  check = (model: EditorModel): boolean => !(model.scenario.singleLine && hasLineBreak(this.text))

  async run(model: EditorModel, real: Real): Promise<void> {
    placeSelection(model, real)
    act(() => {
      real.handle.current?.insertText(this.text)
    })
    const next = replaceSelectionWithText(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, true)
    refreshed(model)
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => `InsertText(${JSON.stringify(this.text)})`
}

interface ResetPart {
  readonly text: string
  /** Picks a child and one of its items, by index modulo the available ones. */
  readonly mention: readonly [number, number] | null
}

/** The parent replaces the value (a draft restored, a form reset). */
class ExternalResetCommand implements MentionsCommand {
  constructor(readonly parts: ReadonlyArray<ResetPart>) {}

  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    const configCase = scenarioConfigCase(model.scenario)
    const segments: Segment[] = []
    for (const part of this.parts) {
      segments.push({ kind: 'text', text: part.text })
      if (part.mention !== null) {
        const childIndex = part.mention[0] % model.scenario.children.length
        const items = usableItems(model.scenario, childIndex)
        if (items.length > 0) {
          const item = items[part.mention[1] % items.length]
          segments.push(
            createMentionSegment(configCase, childIndex, String(item.id), displayOf(item))
          )
        }
      }
    }
    model.value = buildValueModel(configCase, segments)
    act(() => {
      real.recorder.value = model.value.value
      real.controls.current?.setValue(model.value.value)
    })
    // The contract does not say where the caret goes when the parent replaces the value.
    model.selectionKnown = false
    model.suggestionsCheck = relaxFor(KNOWN_BUGS.staleSuggestionsAfterValueChange)
      ? 'unchecked'
      : 'current'
    await settle(real)
    checkInvariants(model, real, this.toString())
  }

  toString = (): string => `ExternalReset(${JSON.stringify(this.parts)})`
}

// ---------------------------------------------------------------------------
// Arbitraries

// Words and symbols people type: triggers, letters found in the data, accents
// (precomposed and combining), emoji, brackets, `$&` and line breaks. `[` and
// `<` are left out: they start the markup of the scenarios' templates, and
// markup typed as text is the documented way to write a mention.
const TYPED_FRAGMENTS = [
  '@',
  '#',
  'a',
  'B',
  'e',
  'li',
  'o',
  'n',
  'x',
  '4',
  ' ',
  '\n',
  'é',
  'e\u0301',
  '👍🏽',
  ')',
  ']',
  '$&',
]

const typedText = fc
  .array(fc.constantFrom(...TYPED_FRAGMENTS), { minLength: 1, maxLength: 3 })
  .map((parts) => parts.join(''))

const pastedText = fc
  .array(fc.constantFrom(...TYPED_FRAGMENTS, '\r\n', '\r'), { minLength: 1, maxLength: 5 })
  .map((parts) => parts.join(''))

const resetText = fc
  .array(fc.constantFrom(...TYPED_FRAGMENTS.filter((fragment) => fragment !== '\n')), {
    maxLength: 3,
  })
  .map((parts) => parts.join(''))

const pickCommand = fc
  .tuple(
    fc.array(fc.constantFrom<1 | -1>(1, 1, -1), { maxLength: 4 }),
    fc.constantFrom<'Enter' | 'Tab'>('Enter', 'Tab')
  )
  .map(([moves, key]) => new PickCommand(moves, key))

const typeQueryCommand = fc
  .tuple(fc.nat({ max: 9 }), fc.nat({ max: 99 }), fc.nat({ max: 4 }))
  .map(([child, item, letters]) => new TypeQueryCommand(child, item, letters))

// Arbitraries listed twice are picked twice as often: picks only run while a
// list is open, and a typed query is what opens one.
const commands: fc.Arbitrary<Iterable<MentionsCommand>> = fc.commands(
  [
    typeQueryCommand,
    typeQueryCommand,
    pickCommand,
    pickCommand,
    fc
      .tuple(fc.nat({ max: 400 }), fc.nat({ max: 400 }))
      .map(([anchor, focus]) => new SelectCommand(anchor, focus)),
    typedText.map((text) => new TypeCommand(text)),
    fc.boolean().map((forward) => new DeleteCommand(forward)),
    fc.constant(new EscapeCommand()),
    fc.option(pastedText, { nil: null }).map((text) => new PasteCommand(text)),
    fc.constant(new CutCommand()),
    pastedText.map((text) => new InsertTextCommand(text)),
    fc
      .array(
        fc.record({
          text: resetText,
          mention: fc.option(fc.tuple(fc.nat({ max: 9 }), fc.nat({ max: 99 })), { nil: null }),
        }),
        { maxLength: 3 }
      )
      .map((parts) => new ExternalResetCommand(parts)),
  ],
  commandsConstraints({ maxCommands: 30, size: '+1' })
)

type Setup = () => { model: EditorModel; real: Real }

/** Renders the scenario's harness, hands `body` a fresh model and real pair, and cleans up. */
const withHarness = async (
  scenario: Scenario,
  body: (setup: Setup) => Promise<void>
): Promise<void> => {
  const consoleError = vi.spyOn(console, 'error')
  const recorder: Recorder = { value: '', changes: [] }
  const controls = createRef<HarnessControls>()
  const handle = createRef<MentionsInputHandle>()
  const { container, unmount } = render(
    <Harness scenario={scenario} recorder={recorder} controlsRef={controls} handleRef={handle} />
  )
  const input = container.querySelector<HTMLTextAreaElement | HTMLInputElement>('[role="combobox"]')
  if (input === null) {
    throw new Error('MentionsInput rendered no combobox')
  }
  act(() => {
    input.focus()
  })
  try {
    await body(() => ({
      model: createEditorModel(scenario),
      real: { input, container, recorder, controls, handle, consoleError, clipboard: new Map() },
    }))
  } finally {
    unmount()
    consoleError.mockRestore()
  }
}

const runScenario = (scenario: Scenario, sequence: Iterable<MentionsCommand>): Promise<void> =>
  withHarness(scenario, (setup) => fc.asyncModelRun(setup, sequence))

/**
 * Runs the steps of a pinned counterexample in order. Unlike a model run it
 * ignores the preconditions, which leave out the known bugs being pinned.
 */
const replay = (scenario: Scenario, ...steps: MentionsCommand[]): Promise<void> =>
  withHarness(scenario, async (setup) => {
    const { model, real } = setup()
    await whileReplaying(async () => {
      for (const step of steps) {
        await step.run(model, real)
      }
    })
  })

describe('MentionsInput model (jsdom)', () => {
  test.prop([fc.constantFrom(...SCENARIOS), commands], { numRuns: scaledRuns(0.4, 20) })(
    'every sequence of edits keeps the input, the value, the highlighter and the suggestions in step',
    runScenario,
    propertyTimeout(1000)
  )

  // PBT-014 is by design in v7: the value keeps the line break and the input hides it.
  it('single-line inputs hide the line breaks the value keeps', async () => {
    await withHarness(SCENARIOS[4], async (setup) => {
      const { real } = setup()
      act(() => {
        real.handle.current?.insertText('\n')
      })
      await settle(real)
      expect([real.recorder.value, real.input.value]).toEqual(['\n', ''])
    })
    await withHarness(SCENARIOS[4], async (setup) => {
      const { model, real } = setup()
      await new TypeCommand('a').run(model, real)
      fireEvent.paste(real.input, {
        clipboardData: clipboardData(new Map([['text/plain', 'x\r\ny']])),
      })
      await settle(real)
      expect([real.recorder.value, real.input.value, real.input.selectionStart]).toEqual([
        'ax\ny',
        'axy',
        3,
      ])
    })
  })

  // Random sequences seldom paste a cut over other text.
  it('a cut pasted over other text replaces it', () =>
    replay(
      SCENARIOS[0],
      new TypeCommand('abc xyz'),
      new SelectCommand(0, 3),
      new CutCommand(),
      new SelectCommand(1, 4),
      new PasteCommand(null)
    ))

  // PBT-025, fixed: a paste or insertText of the selected text puts the caret after it.
  it('pasting "@" over a selected "@" puts the caret after it', () =>
    replay(SCENARIOS[0], new TypeCommand('x@y'), new SelectCommand(1, 2), new PasteCommand('@')))

  it('insertText("@") over a selected "@" puts the caret after it', () =>
    replay(
      SCENARIOS[0],
      new TypeCommand('x@y'),
      new SelectCommand(1, 2),
      new InsertTextCommand('@')
    ))

  // Found at 5000 runs: typing "B" over the selected "B" of the mention "Bob" is a no-op.
  it('typing the selected character over itself inside a mention changes nothing', () =>
    replay(
      SCENARIOS[1],
      new ExternalResetCommand([
        { text: '@@', mention: [7, 59] },
        { text: '@@', mention: null },
        { text: '@@@', mention: [0, 22] },
      ]),
      new TypeCommand('$&@'),
      new SelectCommand(57, 56),
      new TypeCommand('B')
    ))

  // PBT-013, -015, -016 and -021 are fixed in v7. Their counterexamples replay clean with
  // every check on; the general property now runs without their exclusions.
})

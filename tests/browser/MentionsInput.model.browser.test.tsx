import * as fc from 'fast-check'
import { createRef, useState } from 'react'
import type { RefObject } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { commands, userEvent } from 'vitest/browser'
import type { MentionsInputClassNames, MentionsInputHandle } from '../../src/types'
import { deletionLosesCaret, isInsideMention, touchesMention } from '../property/arbitraries/edits'
import { BROWSER_NUM_RUNS } from '../property/fcConfig'
import { KNOWN_BUGS, knownBug } from '../property/knownBugs'
import { Harness, checkInvariants, relaxFor, whileReplaying } from '../property/model/harness'
import type { HarnessControls, HarnessProps, Recorder, View } from '../property/model/harness'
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
  setCaret,
} from '../property/model/mentionsModel'
import type { EditorModel } from '../property/model/mentionsModel'
import { SCENARIOS, usableItems } from '../property/model/scenarios'
import type { Scenario } from '../property/model/scenarios'
import { renderBrowser } from './render'
import { TAILWIND_LAYOUT_CSS } from './tailwindLayoutCss'

// Model-based test in a real browser (plan, Layer 3). It reuses the jsdom
// suite's model and invariants and drives the input with real key presses,
// real clicks and IME composition events, which jsdom cannot do. It adds
// layout invariants, from the README:
//
// - the highlighter mirrors the textarea: its caret marker is where an
//   independent mirror of the textarea's box and typography puts the caret
// - anchorMode 'caret' with placement 'below': the overlay sits at the
//   bottom of the caret's line ("Controls whether the overlay follows the caret")
// - autoResize: the textarea is as tall as its content ("resizes the textarea
//   to match its scroll height after each input change")
// - "Textarea and highlighter stay in sync while scrolling"
//
// Each fixture styles the component the way README "Styling" allows: the
// library's Tailwind classes alone, or with a consumer class on the control
// slot (a thick border) or on the input slot (its own box and typography).

type FixtureStyle = 'default' | 'control-border' | 'input-box'

const FIXTURE_CLASS_NAMES = {
  default: undefined,
  'control-border': { control: 'pbt-control' },
  'input-box': { input: 'pbt-input' },
} as const satisfies Record<FixtureStyle, MentionsInputClassNames | undefined>

const FIXTURE_CSS = `
.pbt-control { border: 9px solid #888; }
.pbt-input {
  padding: 11px 15px;
  border: 7px solid #444;
  font-family: 'Courier New', Courier, monospace;
  font-size: 18px;
  line-height: 26px;
  letter-spacing: 0.5px;
}
`

interface Fixture {
  readonly scenario: Scenario
  readonly style: FixtureStyle
  readonly autoResize: boolean
  readonly [fc.toStringMethod]?: () => string
}

interface Real extends View {
  readonly controls: RefObject<HarnessControls | null>
  readonly handle: RefObject<MentionsInputHandle | null>
  /** The selection end that stays put while Shift+arrow moves the other end. */
  anchor: number | null
}

type BrowserCommand = fc.AsyncCommand<EditorModel, Real>

const frame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })

/** Lets React, the data provider, the caret measurement (rAF) and positioning finish. */
const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await frame()
  await frame()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

// ---------------------------------------------------------------------------
// Layout oracle

const MIRRORED_PROPERTIES = [
  'direction',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'font-style',
  'font-variant',
  'font-weight',
  'font-stretch',
  'font-size',
  'line-height',
  'font-family',
  'font-feature-settings',
  'font-variation-settings',
  'text-align',
  'text-transform',
  'text-indent',
  'letter-spacing',
  'word-spacing',
  'tab-size',
  'white-space',
  'word-break',
  'overflow-wrap',
] as const

const pixels = (value: string): number => Number.parseFloat(value) || 0

interface CaretPlace {
  /** The caret's position. */
  readonly caret: DOMRect
  /** The bottom of the line where the text before the caret ends, which is where the overlay goes. */
  readonly lineBottom: number
}

/** The bottom of the last line box of `before`, or the top of `marker` when nothing precedes it. */
const lineBottomOf = (before: Element | null, marker: Element): number => {
  if (before === null) {
    return marker.getBoundingClientRect().top
  }
  const rects = before.getClientRects()
  return (rects.item(rects.length - 1) ?? before.getBoundingClientRect()).bottom
}

/**
 * Where the browser draws the caret of a textarea: a hidden copy of the
 * textarea's box and typography, laid over it, with a zero-size marker at the
 * caret. Independent of the library's highlighter, which it checks.
 */
const caretOracle = (input: HTMLTextAreaElement): CaretPlace => {
  const style = getComputedStyle(input)
  const rect = input.getBoundingClientRect()
  const mirror = document.createElement('div')
  for (const property of MIRRORED_PROPERTIES) {
    mirror.style.setProperty(property, style.getPropertyValue(property))
  }
  const contentWidth = input.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight)
  const contentHeight = input.clientHeight - pixels(style.paddingTop) - pixels(style.paddingBottom)
  Object.assign(mirror.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    boxSizing: 'content-box',
    width: `${contentWidth}px`,
    height: `${contentHeight}px`,
    overflow: 'hidden',
    margin: '0',
    visibility: 'hidden',
  })
  const caret = input.selectionStart
  const textBefore = input.value.slice(0, caret)
  const before = textBefore === '' ? null : document.createElement('span')
  before?.append(textBefore)
  const marker = document.createElement('span')
  Object.assign(marker.style, {
    display: 'inline-block',
    width: '0',
    height: '0',
    verticalAlign: 'baseline',
    position: 'relative',
  })
  mirror.append(...(before === null ? [] : [before]), marker, `${input.value.slice(caret)} `)
  document.body.append(mirror)
  mirror.scrollTop = input.scrollTop
  mirror.scrollLeft = input.scrollLeft
  const place = { caret: marker.getBoundingClientRect(), lineBottom: lineBottomOf(before, marker) }
  mirror.remove()
  return place
}

const TOLERANCE = 1.5

/** The overlay's place against the caret: its top from the bottom of the caret's line, and whether it spans the caret. */
const overlayAgainstCaret = (real: Real): { top: number; spansCaret: boolean } | null => {
  const overlay = real.container.ownerDocument
    .querySelector('[data-slot="suggestions"]')
    ?.getBoundingClientRect()
  if (overlay === undefined) {
    return null
  }
  const { caret, lineBottom } = caretOracle(real.input as HTMLTextAreaElement)
  const top = overlay.top - lineBottom
  return {
    top: Math.abs(top) <= TOLERANCE ? 0 : Math.round(top),
    spansCaret: overlay.left - TOLERANCE <= caret.left && caret.left <= overlay.right + TOLERANCE,
  }
}

const checkLayout = (model: EditorModel, real: Real, fixture: Fixture): void => {
  const { input, container } = real
  const highlighter = container.querySelector<HTMLElement>('[data-slot="highlighter"]')
  if (highlighter === null) {
    throw new Error('no highlighter')
  }

  // Without the input's padding the highlighter's scroll range is shorter (PBT-017).
  const boxMirrored = !(
    fixture.style === 'input-box' && relaxFor(KNOWN_BUGS.highlighterIgnoresInputBox)
  )
  if (boxMirrored && !scrollDesynced.has(model)) {
    expect(Math.abs(highlighter.scrollTop - input.scrollTop)).toBeLessThanOrEqual(1)
    expect(Math.abs(highlighter.scrollLeft - input.scrollLeft)).toBeLessThanOrEqual(1)
  }

  if (fixture.autoResize && input instanceof HTMLTextAreaElement) {
    expect(input.scrollHeight).toBeLessThanOrEqual(input.clientHeight + 1)
  }

  const marker = highlighter.querySelector('[data-mentions-caret]')
  if (marker === null) {
    return
  }
  const caret = input.selectionStart ?? 0
  // The mirror shows where the caret really is. While the highlighter does not
  // mirror the input (PBT-017) only the overlay's agreement with the
  // highlighter's own marker is checked.
  const oracle =
    input instanceof HTMLTextAreaElement && boxMirrored && isCollapsed(model)
      ? caretOracle(input)
      : null

  if (oracle !== null && !isInsideMention(model.value, caret)) {
    const actual = marker.getBoundingClientRect()
    const drift = { left: actual.left - oracle.caret.left, top: actual.top - oracle.caret.top }
    expect(
      Math.abs(drift.left) <= TOLERANCE && Math.abs(drift.top) <= TOLERANCE,
      `caret marker off the mirrored caret by ${JSON.stringify(drift)}`
    ).toBe(true)
  }

  // Portaled to the document body by default.
  const overlay = container.ownerDocument.querySelector<HTMLElement>('[data-slot="suggestions"]')
  if (overlay !== null) {
    const overlayRect = overlay.getBoundingClientRect()
    const caretRect = oracle?.caret ?? marker.getBoundingClientRect()
    const lineBottom = oracle?.lineBottom ?? lineBottomOf(marker.previousElementSibling, marker)
    const offset = { top: overlayRect.top - lineBottom }
    expect(
      Math.abs(offset.top) <= TOLERANCE,
      `overlay top off the caret line by ${JSON.stringify(offset)}`
    ).toBe(true)
    expect(overlayRect.left).toBeLessThanOrEqual(caretRect.left + TOLERANCE)
    expect(caretRect.left).toBeLessThanOrEqual(overlayRect.right + TOLERANCE)
  }
}

// ---------------------------------------------------------------------------
// Commands

let currentFixture: Fixture | null = null

/**
 * Models whose caret the component last moved without a key or mouse event.
 * React sends the select event for that move at the next key event.
 */
const selectEventOwed = new WeakSet<EditorModel>()

/** Runs whose Delete emptied the last line: the highlighter's scroll is off from then on (PBT-023). */
const scrollDesynced = new WeakSet<EditorModel>()

/**
 * Runs after every step. All steps but InsertText and Dictate send a key or
 * mouse event, which settles an owed select event; those two mark it owed again.
 */
const check = (model: EditorModel, real: Real, step: string): void => {
  selectEventOwed.delete(model)
  checkInvariants(model, real, step)
  if (currentFixture !== null) {
    checkLayout(model, real, currentFixture)
  }
}

/** Typing touches a mention when it replaces any of it or starts strictly inside it. */
const typingTouchesMention = (model: EditorModel): boolean =>
  touchesMention(model.value, model.selectionStart, model.selectionEnd) ||
  isInsideMention(model.value, model.selectionStart)

const graphemeBoundaries = (text: string): number[] => {
  const boundaries = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].map(
    ({ index }) => index
  )
  return [...boundaries, text.length]
}

class KeysCommand implements BrowserCommand {
  constructor(readonly text: string) {}

  // Several key presses in a row: after the first one inside a mention the
  // known caret bug would send the rest elsewhere.
  check = (model: EditorModel): boolean =>
    !(typingTouchesMention(model) && relaxFor(KNOWN_BUGS.caretAfterMentionEdit))

  async run(model: EditorModel, real: Real): Promise<void> {
    await userEvent.keyboard(this.text)
    const next = replaceSelection(model, this.text)
    const touches = typingTouchesMention(model)
    model.value = next.value
    setCaret(model, next.caret, !(touches && relaxFor(KNOWN_BUGS.caretAfterMentionEdit)))
    refreshed(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string => `Keys(${JSON.stringify(this.text)})`
}

/**
 * Types a trigger and the first letters of a name, as people do. Only the
 * name's leading ASCII letters are typed: everything else comes in through
 * composition. A space goes first unless the caret follows whitespace or starts the text.
 */
class QueryKeysCommand implements BrowserCommand {
  constructor(
    readonly child: number,
    readonly item: number,
    readonly letters: number
  ) {}

  private textFor(model: EditorModel): string {
    const childIndex = this.child % model.scenario.children.length
    const { trigger } = model.scenario.children[childIndex]
    const triggerText = typeof trigger === 'string' ? trigger : '@'
    const items = usableItems(model.scenario, childIndex)
    const name = items.length === 0 ? '' : displayOf(items[this.item % items.length])
    const prefix = /^[a-z]*/i.exec(name.slice(0, this.letters))?.[0] ?? ''
    const before = model.value.plain.slice(0, model.selectionStart)
    const separator = before === '' || /\s$/.test(before) ? '' : ' '
    return `${separator}${triggerText}${prefix}`
  }

  check = (model: EditorModel): boolean =>
    !(typingTouchesMention(model) && relaxFor(KNOWN_BUGS.caretAfterMentionEdit))

  async run(model: EditorModel, real: Real): Promise<void> {
    await new KeysCommand(this.textFor(model)).run(model, real)
  }

  toString = (): string => `QueryKeys(${this.child}, ${this.item}, ${this.letters})`
}

/** Enter with no options listed: a line break (multi-line inputs only). */
class NewlineCommand implements BrowserCommand {
  check = (model: EditorModel): boolean =>
    !model.scenario.singleLine &&
    model.suggestionsCheck === 'exact' &&
    openSuggestions(model).length === 0 &&
    !(typingTouchesMention(model) && relaxFor(KNOWN_BUGS.caretAfterMentionEdit))

  async run(model: EditorModel, real: Real): Promise<void> {
    await userEvent.keyboard('{Enter}')
    const touches = typingTouchesMention(model)
    const next = replaceSelection(model, '\n')
    model.value = next.value
    setCaret(model, next.caret, !(touches && relaxFor(KNOWN_BUGS.caretAfterMentionEdit)))
    refreshed(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string => 'Newline'
}

class DeleteKeyCommand implements BrowserCommand {
  constructor(readonly forward: boolean) {}

  check = (model: EditorModel): boolean =>
    !isCollapsed(model) ||
    (this.forward ? model.selectionEnd < model.value.plain.length : model.selectionStart > 0)

  async run(model: EditorModel, real: Real): Promise<void> {
    await userEvent.keyboard(this.forward ? '{Delete}' : '{Backspace}')
    let { selectionStart: start, selectionEnd: end } = model
    if (start === end) {
      // Text typed in this suite is ASCII, and any deletion that reaches a
      // mention removes all of it, so one grapheme is the same as one unit here.
      const boundaries = graphemeBoundaries(model.value.plain)
      if (this.forward) {
        end = boundaries.find((boundary) => boundary > end) ?? end
      } else {
        start = boundaries.findLast((boundary) => boundary < start) ?? start
      }
    }
    const caretLost = deletionLosesCaret(model.value, start, end)
    const plain = model.value.plain
    const emptiesLastLine =
      this.forward && end === plain.length && (start === 0 || plain[start - 1] === '\n')
    if (emptiesLastLine && relaxFor(KNOWN_BUGS.scrollDesyncAfterEmptyingLastLine)) {
      scrollDesynced.add(model)
    }
    const next = replaceSelection({ ...model, selectionStart: start, selectionEnd: end }, '')
    model.value = next.value
    setCaret(model, next.caret, !(caretLost && relaxFor(KNOWN_BUGS.caretLostAfterMentionDelete)))
    refreshed(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string => (this.forward ? 'DeleteKey' : 'BackspaceKey')
}

/** ArrowLeft or ArrowRight, with or without Shift: the browser moves by grapheme. */
class ArrowCommand implements BrowserCommand {
  constructor(
    readonly direction: 'left' | 'right',
    readonly shift: boolean
  ) {}

  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    const key = this.direction === 'left' ? '{ArrowLeft}' : '{ArrowRight}'
    await userEvent.keyboard(this.shift ? `{Shift>}${key}{/Shift}` : key)

    const boundaries = graphemeBoundaries(model.value.plain)
    const step = (from: number): number =>
      this.direction === 'left'
        ? (boundaries.findLast((boundary) => boundary < from) ?? from)
        : (boundaries.find((boundary) => boundary > from) ?? from)
    const before = { start: model.selectionStart, end: model.selectionEnd }
    if (this.shift) {
      const anchor = real.anchor ?? model.selectionStart
      const focus = anchor === model.selectionStart ? model.selectionEnd : model.selectionStart
      const moved = step(focus)
      real.anchor = anchor
      model.selectionStart = Math.min(anchor, moved)
      model.selectionEnd = Math.max(anchor, moved)
    } else {
      const caret = isCollapsed(model)
        ? step(model.selectionStart)
        : this.direction === 'left'
          ? model.selectionStart
          : model.selectionEnd
      setCaret(model, caret, true)
      real.anchor = null
    }
    model.selectionKnown = true
    if (before.start !== model.selectionStart || before.end !== model.selectionEnd) {
      refreshed(model)
    }
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string =>
    `${this.shift ? 'Shift+' : ''}Arrow${this.direction === 'left' ? 'Left' : 'Right'}`
}

/** Picks a listed suggestion with the arrow keys and Enter or Tab, or with a click. */
class PickCommand implements BrowserCommand {
  constructor(
    readonly moves: ReadonlyArray<1 | -1>,
    readonly how: 'Enter' | 'Tab' | 'click'
  ) {}

  // While a select event is owed, the first arrow key's refresh resets the focus (PBT-018).
  check = (model: EditorModel): boolean =>
    model.suggestionsCheck === 'exact' &&
    openSuggestions(model).length > 0 &&
    !(
      this.moves.length > 0 &&
      selectEventOwed.has(model) &&
      relaxFor(KNOWN_BUGS.escapeReopenedBySelect)
    )

  async run(model: EditorModel, real: Real): Promise<void> {
    const owed = selectEventOwed.has(model) && relaxFor(KNOWN_BUGS.escapeReopenedBySelect)
    const caretBefore = model.selectionStart
    const open = openSuggestions(model)
    const index = this.moves.reduce<number>(
      (focus, move) => (focus + move + open.length) % open.length,
      0
    )
    if (this.how === 'click') {
      const option = document.querySelectorAll<HTMLElement>('[role="option"]').item(index)
      await userEvent.click(option)
      await restPointer(real)
    } else {
      const arrows = this.moves.map((move) => (move === 1 ? '{ArrowDown}' : '{ArrowUp}')).join('')
      await userEvent.keyboard(`${arrows}{${this.how}}`)
    }

    const picked = open[index]
    const next = pickSuggestion(model, picked)
    model.value = next.value
    const shownDiffers = next.inserted.some(
      (segment) => segment.kind === 'mention' && segment.shown !== displayOf(picked.item)
    )
    const caretKnown = !(shownDiffers && relaxFor(KNOWN_BUGS.caretAfterPick))
    setCaret(model, next.caret, caretKnown)
    model.dismissed = true
    // With a select event owed, a pick that leaves the caret in place leaves the list open (PBT-018).
    const listStaysOpen = owed && next.caret === caretBefore
    model.suggestionsCheck = caretKnown && !listStaysOpen ? 'exact' : 'unchecked'
    real.anchor = null
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string =>
    `Pick(${this.moves.map((move) => (move === 1 ? '↓' : '↑')).join('')}${this.how})`
}

class EscapeCommand implements BrowserCommand {
  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    await userEvent.keyboard('{Escape}')
    if (selectEventOwed.has(model) && relaxFor(KNOWN_BUGS.escapeReopenedBySelect)) {
      if (model.suggestionsCheck !== 'unchecked') {
        model.suggestionsCheck = 'current'
      }
    } else if (model.suggestionsCheck !== 'unchecked') {
      model.dismissed = true
      model.suggestionsCheck = 'exact'
    }
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string => 'Escape'
}

/**
 * Parks the mouse in a corner. A pointer left where the list opens would
 * hover (and so focus) an option; people typing a mention are not pointing there.
 */
const restPointer = async (real: Real): Promise<void> => {
  const rest = real.container.querySelector<HTMLElement>('[data-pointer-rest]')
  if (rest !== null) {
    await userEvent.hover(rest)
  }
}

const setNativeValue = (input: HTMLTextAreaElement | HTMLInputElement, value: string): void => {
  const prototype = Object.getPrototypeOf(input) as HTMLTextAreaElement | HTMLInputElement
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(input, value)
}

/**
 * An IME composition that commits `text` at the caret, with the events
 * Chrome sends: keydown 229, composition events around an input event, and
 * the keyup of the committing key. tests/browser/MentionsInput.browser.test.tsx
 * leaves the key events out; here they matter, because React fires onSelect
 * on the next key event, and without the keyup that would be Escape's keydown.
 */
class ComposeCommand implements BrowserCommand {
  constructor(readonly text: string) {}

  check = (model: EditorModel): boolean =>
    !(typingTouchesMention(model) && relaxFor(KNOWN_BUGS.caretAfterMentionEdit))

  async run(model: EditorModel, real: Real): Promise<void> {
    const { input } = real
    const { selectionStart: start, selectionEnd: end } = model
    const plain = model.value.plain
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Process',
        keyCode: 229,
      })
    )
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
    setNativeValue(input, plain.slice(0, start) + this.text + plain.slice(end))
    input.setSelectionRange(start + this.text.length, start + this.text.length)
    input.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        data: this.text,
        inputType: 'insertCompositionText',
        isComposing: true,
      })
    )
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: this.text }))
    input.dispatchEvent(
      new KeyboardEvent('keyup', { bubbles: true, key: 'Enter', code: 'Enter', keyCode: 13 })
    )

    const touches = typingTouchesMention(model)
    const next = replaceSelection(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, !(touches && relaxFor(KNOWN_BUGS.caretAfterMentionEdit)))
    refreshed(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
  }

  toString = (): string => `Compose(${JSON.stringify(this.text)})`
}

/** The imperative handle's insertText, as a toolbar or emoji picker calls it. */
class InsertTextCommand implements BrowserCommand {
  constructor(readonly text: string) {}

  check = (): boolean => true

  async run(model: EditorModel, real: Real): Promise<void> {
    real.handle.current?.insertText(this.text)
    const next = replaceSelection(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, true)
    refreshed(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
    selectEventOwed.add(model)
  }

  toString = (): string => `InsertText(${JSON.stringify(this.text)})`
}

/**
 * Text inserted without key events, the way dictation, emoji keyboards and
 * IME commits insert it (and Bombadil's TypeText): DevTools' Input.insertText.
 */
class DictateCommand implements BrowserCommand {
  constructor(readonly text: string) {}

  check = (model: EditorModel): boolean =>
    !(typingTouchesMention(model) && relaxFor(KNOWN_BUGS.caretAfterMentionEdit))

  async run(model: EditorModel, real: Real): Promise<void> {
    await commands.insertText(this.text)
    const touches = typingTouchesMention(model)
    const next = replaceSelection(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, !(touches && relaxFor(KNOWN_BUGS.caretAfterMentionEdit)))
    refreshed(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
    selectEventOwed.add(model)
  }

  toString = (): string => `Dictate(${JSON.stringify(this.text)})`
}

/**
 * A paste, as the ClipboardEvent a browser sends with the text in its
 * DataTransfer. jsdom closes the list after a paste where Chrome keeps it (PBT-019).
 */
class PasteCommand implements BrowserCommand {
  constructor(readonly text: string) {}

  check = (model: EditorModel): boolean =>
    !(typingTouchesMention(model) && relaxFor(KNOWN_BUGS.caretAfterMentionEdit))

  async run(model: EditorModel, real: Real): Promise<void> {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', this.text)
    real.input.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
    )
    const touches = typingTouchesMention(model)
    const next = replaceSelectionWithText(model, this.text)
    model.value = next.value
    setCaret(model, next.caret, !(touches && relaxFor(KNOWN_BUGS.caretAfterMentionEdit)))
    model.suggestionsCheck = relaxFor(KNOWN_BUGS.staleSuggestionsAfterPaste)
      ? 'unchecked'
      : afterUnrefreshedEdit(model)
    real.anchor = null
    await settle()
    check(model, real, this.toString())
    selectEventOwed.add(model)
  }

  toString = (): string => `Paste(${JSON.stringify(this.text)})`
}

// ---------------------------------------------------------------------------
// Arbitraries and runner

// ASCII and the triggers: real key presses for text, so deleting it removes
// one unit at a time. Accents and non-Latin text come in through composition.
const keys = fc
  .array(fc.constantFrom('@', '#', 'a', 'l', 'i', 'e', 'o', 'n', 'b', 'x', ' '), {
    minLength: 1,
    maxLength: 3,
  })
  .map((parts) => parts.join(''))

const queryKeysCommand = fc
  .tuple(fc.nat({ max: 9 }), fc.nat({ max: 99 }), fc.nat({ max: 4 }))
  .map(([child, item, letters]) => new QueryKeysCommand(child, item, letters))

const pickCommand = fc
  .tuple(
    fc.array(fc.constantFrom<1 | -1>(1, 1, -1), { maxLength: 3 }),
    fc.constantFrom<'Enter' | 'Tab' | 'click'>('Enter', 'Tab', 'click')
  )
  .map(([moves, how]) => new PickCommand(moves, how))

// Listed twice to be picked twice as often: a typed query opens a list, and
// picks only run while one is open.
const commandSequences: fc.Arbitrary<Iterable<BrowserCommand>> = fc.commands(
  [
    queryKeysCommand,
    queryKeysCommand,
    pickCommand,
    pickCommand,
    keys.map((text) => new KeysCommand(text)),
    fc.boolean().map((forward) => new DeleteKeyCommand(forward)),
    fc
      .tuple(fc.constantFrom<'left' | 'right'>('left', 'right'), fc.boolean())
      .map(([direction, shift]) => new ArrowCommand(direction, shift)),
    fc.constant(new EscapeCommand()),
    fc.constant(new NewlineCommand()),
    fc.constantFrom('é', 'にほん', 'ça', '한').map((text) => new ComposeCommand(text)),
    keys.map((text) => new InsertTextCommand(text)),
    keys.map((text) => new DictateCommand(text)),
    fc.constantFrom('a\r\nb', 'c\rd', 'e\nf', '@', 'li').map((text) => new PasteCommand(text)),
  ],
  { maxCommands: 20, size: '+1' }
)

const fixture: fc.Arbitrary<Fixture> = fc
  .record({
    scenario: fc.constantFrom(...SCENARIOS.slice(0, 4)),
    style: fc.constantFrom<FixtureStyle>('default', 'control-border', 'input-box'),
    autoResize: fc.boolean(),
  })
  .map((value) => ({
    ...value,
    [fc.toStringMethod]: () =>
      `Fixture(${JSON.stringify(value.scenario.name)}, ${value.style}, autoResize=${String(value.autoResize)})`,
  }))

type Setup = () => { model: EditorModel; real: Real }

const withFixture = async (
  current: Fixture,
  body: (setup: Setup) => Promise<void>
): Promise<void> => {
  const consoleError = vi.spyOn(console, 'error')
  const recorder: Recorder = { value: '', changes: [] }
  const controls = createRef<HarnessControls>()
  const handle = createRef<MentionsInputHandle>()
  const { container, unmount } = await renderBrowser(
    <main style={{ width: 420, padding: 16 }}>
      <div
        data-pointer-rest=""
        style={{ position: 'fixed', right: 0, bottom: 0, width: 8, height: 8 }}
      />
      <style>{TAILWIND_LAYOUT_CSS}</style>
      <style>{FIXTURE_CSS}</style>
      <Harness
        scenario={current.scenario}
        recorder={recorder}
        controlsRef={controls}
        handleRef={handle}
        autoResize={current.autoResize}
        classNames={FIXTURE_CLASS_NAMES[current.style]}
      />
    </main>
  )
  const input = container.querySelector<HTMLTextAreaElement | HTMLInputElement>('[role="combobox"]')
  if (input === null) {
    throw new Error('MentionsInput rendered no combobox')
  }
  input.focus()
  await settle()
  currentFixture = current
  const real: Real = { input, container, recorder, controls, handle, consoleError, anchor: null }
  await restPointer(real)
  try {
    await body(() => ({
      model: createEditorModel(current.scenario),
      real: { ...real, anchor: null },
    }))
  } finally {
    currentFixture = null
    await unmount()
    consoleError.mockRestore()
  }
}

/** The harness under a parent that re-renders on every keydown, as one tracking shortcuts does. */
function KeyTrackingHarness(props: Readonly<HarnessProps>) {
  const [, setKeys] = useState(0)
  return (
    <div
      onKeyDownCapture={() => {
        setKeys((count) => count + 1)
      }}
    >
      <Harness {...props} />
    </div>
  )
}

const replay = (current: Fixture, ...steps: BrowserCommand[]): Promise<void> =>
  withFixture(current, async (setup) => {
    const { model, real } = setup()
    await whileReplaying(async () => {
      for (const step of steps) {
        await step.run(model, real)
      }
    })
  })

describe('MentionsInput model (browser)', () => {
  it(
    'real typing, caret moves, picks and composition keep the model, the DOM and the layout in step',
    async () => {
      await fc.assert(
        fc.asyncProperty(fixture, commandSequences, (current, sequence) =>
          withFixture(current, (setup) => fc.asyncModelRun(setup, sequence))
        ),
        { numRuns: BROWSER_NUM_RUNS }
      )
    },
    BROWSER_NUM_RUNS * 6000
  )

  knownBug(KNOWN_BUGS.caretAfterPick, 'a click on Alice Smith with the markup @<__id__>', () =>
    replay(
      { scenario: SCENARIOS[2], style: 'default', autoResize: false },
      new KeysCommand('@'),
      new ArrowCommand('left', false),
      new KeysCommand('@'),
      new PickCommand([], 'click')
    )
  )

  knownBug(KNOWN_BUGS.escapeReopenedBySelect, 'Escape right after insertText("@")', () =>
    replay(
      { scenario: SCENARIOS[0], style: 'default', autoResize: false },
      new InsertTextCommand('@'),
      new EscapeCommand()
    )
  )

  // Chrome collapses a selected range only after mouseup, when React has
  // already checked the selection, so the click leaves a select event owed.
  knownBug(
    KNOWN_BUGS.escapeReopenedBySelect,
    'Escape after a click that collapses a selected range',
    () =>
      withFixture(
        { scenario: SCENARIOS[0], style: 'default', autoResize: false },
        async (setup) => {
          const { real } = setup()
          await userEvent.keyboard('x @{Shift>}{Home}{/Shift}')
          await settle()
          const box = real.input.getBoundingClientRect()
          await userEvent.click(real.input, { position: { x: box.width - 20, y: box.height - 10 } })
          await settle()
          const overlay = () =>
            real.container.ownerDocument.querySelector('[data-slot="suggestions"]')
          expect([real.input.selectionStart, real.input.selectionEnd]).toEqual([3, 3])
          expect(overlay()).not.toBeNull()
          await userEvent.keyboard('{Escape}')
          await settle()
          expect(overlay()).toBeNull()
        }
      )
  )

  knownBug(
    KNOWN_BUGS.escapeReopenedBySelect,
    'ArrowDown and Enter right after insertText("@l")',
    () =>
      replay(
        { scenario: SCENARIOS[0], style: 'default', autoResize: false },
        new InsertTextCommand('@l'),
        new PickCommand([1], 'Enter')
      )
  )

  knownBug(
    KNOWN_BUGS.escapeReopenedBySelect,
    'ArrowDown and Enter right after dictating "@l"',
    () =>
      replay(
        { scenario: SCENARIOS[0], style: 'default', autoResize: false },
        new DictateCommand('@l'),
        new PickCommand([1], 'Enter')
      )
  )

  knownBug(
    KNOWN_BUGS.escapeReopenedBySelect,
    'Enter right after dictating " @", under a parent that re-renders on keydown',
    async () => {
      const recorder: Recorder = { value: '', changes: [] }
      const { container, unmount } = await renderBrowser(
        <KeyTrackingHarness
          scenario={SCENARIOS[0]}
          recorder={recorder}
          controlsRef={createRef<HarnessControls>()}
          handleRef={createRef<MentionsInputHandle>()}
        />
      )
      try {
        const input = container.querySelector<HTMLTextAreaElement>('[role="combobox"]')
        if (input === null) {
          throw new Error('MentionsInput rendered no combobox')
        }
        await userEvent.click(input)
        await userEvent.keyboard('abc{ArrowLeft}')
        await commands.insertText(' @')
        await settle()
        await userEvent.keyboard('{Enter}')
        await settle()
        expect(input.value).toBe('ab Alice Smithc')
        expect([input.selectionStart, input.selectionEnd]).toEqual([14, 14])
      } finally {
        await unmount()
      }
    }
  )

  knownBug(KNOWN_BUGS.caretLostAfterMentionDelete, 'Delete before Bob in "ab Bobxyz"', () =>
    withFixture({ scenario: SCENARIOS[0], style: 'default', autoResize: false }, async (setup) => {
      const { real } = setup()
      await userEvent.keyboard('ab @Bo{Enter}xyz{Home}{ArrowRight}{ArrowRight}{ArrowRight}')
      await settle()
      await userEvent.keyboard('{Delete}')
      await settle()
      expect(real.input.value).toBe('ab xyz')
      expect([real.input.selectionStart, real.input.selectionEnd]).toEqual([3, 3])
    })
  )

  knownBug(KNOWN_BUGS.staleSuggestionsAfterPaste, 'pasting "c\\rd" after "@"', () =>
    replay(
      { scenario: SCENARIOS[0], style: 'default', autoResize: false },
      new KeysCommand('@'),
      new PasteCommand('c\rd')
    )
  )

  knownBug(KNOWN_BUGS.overlayLagsCaret, 'the first frame after ArrowUp moves into a query', () =>
    withFixture({ scenario: SCENARIOS[0], style: 'default', autoResize: false }, async (setup) => {
      const { real } = setup()
      await userEvent.keyboard('ab{Enter}cd @Al{Escape}{Enter}f xyz')
      await settle()
      // userEvent returns after a round trip to Playwright, so the page samples its own frames.
      const placements: Array<ReturnType<typeof overlayAgainstCaret>> = []
      const sample = (frames: number): void => {
        const placement = overlayAgainstCaret(real)
        if (placement !== null) {
          placements.push(placement)
        }
        if (frames > 0 && placements.length < 4) {
          requestAnimationFrame(() => {
            sample(frames - 1)
          })
        }
      }
      real.input.addEventListener(
        'keydown',
        () => {
          sample(30)
        },
        { once: true }
      )
      await userEvent.keyboard('{ArrowUp}')
      await settle()
      expect(placements.length).toBeGreaterThan(0)
      expect(placements).toEqual(placements.map(() => ({ top: 0, spansCaret: true })))
    })
  )

  knownBug(KNOWN_BUGS.escapeReopenedBySelect, 'Tab after dictating "@Bo", then Enter', () =>
    withFixture({ scenario: SCENARIOS[0], style: 'default', autoResize: false }, async (setup) => {
      const { real } = setup()
      await commands.insertText('@Bo')
      await settle()
      await userEvent.keyboard('{Tab}')
      await settle()
      await userEvent.keyboard('{Enter}')
      await settle()
      // Typed with keys, the same text gives the mention and then a line break.
      expect(real.input.value).toBe('Bob\n')
    })
  )

  knownBug(
    KNOWN_BUGS.scrollDesyncAfterEmptyingLastLine,
    'Delete the only character of the last line',
    () =>
      withFixture(
        { scenario: SCENARIOS[0], style: 'default', autoResize: false },
        async (setup) => {
          const { real } = setup()
          await userEvent.keyboard('abc{Enter}def{Enter}ghi{Enter}jkl{Enter}x{Home}')
          await settle()
          if (real.input.scrollTop === 0) {
            throw new Error('setup: the input should be scrolled')
          }
          await userEvent.keyboard('{Delete}')
          await settle()
          const highlighter = real.container.querySelector('[data-slot="highlighter"]')
          expect(highlighter?.scrollTop).toBe(real.input.scrollTop)
        }
      )
  )

  knownBug(KNOWN_BUGS.highlighterIgnoresInputBox, 'scrolling two lines down', () =>
    withFixture(
      { scenario: SCENARIOS[0], style: 'input-box', autoResize: false },
      async (setup) => {
        const { real } = setup()
        await userEvent.keyboard('{Enter}{Enter}')
        await settle()
        const highlighter = real.container.querySelector('[data-slot="highlighter"]')
        expect(real.input.scrollTop).toBeGreaterThan(0)
        expect(highlighter?.scrollTop).toBe(real.input.scrollTop)
      }
    )
  )

  knownBug(KNOWN_BUGS.highlighterIgnoresInputBox, 'the overlay under a 7px input border', () =>
    withFixture(
      { scenario: SCENARIOS[0], style: 'input-box', autoResize: false },
      async (setup) => {
        const { real } = setup()
        await userEvent.keyboard('ab @')
        await settle()
        expect(overlayAgainstCaret(real)).toEqual({ top: 0, spansCaret: true })
      }
    )
  )

  knownBug(KNOWN_BUGS.highlighterIgnoresInputBox, 'padding and border on classNames.input', () =>
    replay({ scenario: SCENARIOS[0], style: 'input-box', autoResize: false }, new KeysCommand('@'))
  )
})

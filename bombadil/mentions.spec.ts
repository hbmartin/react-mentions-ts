import { always, eventually, next, now } from '@antithesishq/bombadil'
import { actions, extract, registerCustomAction, weighted } from '@antithesishq/bombadil/browser'
import type { Action } from '@antithesishq/bombadil/browser'
import {
  clicks,
  lastAction,
  reload,
  waitOnce,
} from '@antithesishq/bombadil/browser/defaults/actions'

import { KEY, findInput, isPress, readEvents, readProbe } from './page.ts'
import type { ProbeState } from './page.ts'

// Black-box exploration of the harness page (demo/bombadil.html, one fixture
// per run, see scripts/bombadil-run.mjs). Each property names the part of the
// contract it checks: README, the types' JSDoc, or WAI-ARIA's combobox pattern
// the component implements.
//
// Known 6.0.0 bugs (tests/property/knownBugs.ts) that every fixture would hit
// are left out of the properties below unless the page is opened with
// `&strict=1` (PBT_INCLUDE_KNOWN_BUGS=1 for the runner). Bugs that need a
// fixture's setup show up only in that fixture, which lists them.

// Default properties, named: `export *` would also export defaultActions.
export {
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from '@antithesishq/bombadil/browser/defaults/properties'

// ---------------------------------------------------------------------------
// Observations

type OptionView = { text: string; highlighted: string[]; selected: boolean }

const view = extract((state) => {
  const { document } = state
  const input = findInput(document)
  const probe = readProbe(document)
  if (input === null || probe === null) {
    return null
  }
  const id = (name: string): string => input.getAttribute(name) ?? ''
  const named = (attribute: string): Element | null =>
    id(attribute) === '' ? null : document.getElementById(id(attribute))
  const params = new URLSearchParams(state.window.location.search)
  const overlay = document.querySelector('[data-slot="suggestions"]')
  return {
    fixture: params.get('fixture') ?? 'default',
    strict: params.get('strict') === '1',
    value: input.value,
    start: input.selectionStart ?? 0,
    end: input.selectionEnd ?? 0,
    // What Delete removes from a collapsed caret. The page has Intl; the spec's engine does not.
    graphemeAhead:
      new Intl.Segmenter()
        .segment(input.value.slice(input.selectionStart ?? 0))
        [Symbol.iterator]()
        .next().value?.segment ?? '',
    focused: document.activeElement === input,
    highlighterText: document.querySelector('[data-slot="highlighter"]')?.textContent ?? null,
    expanded: id('aria-expanded'),
    // The overlay, not the input, says when a query is loading.
    busy: overlay?.getAttribute('aria-busy') === 'true',
    overlayOpen: overlay !== null,
    // The ghost text inline mode shows at the caret.
    inlineHint: document.querySelector('[data-slot="inline-suggestion"]')?.textContent ?? null,
    controls: id('aria-controls'),
    controlsRole: named('aria-controls')?.getAttribute('role') ?? null,
    activeDescendant: id('aria-activedescendant'),
    activeRole: named('aria-activedescendant')?.getAttribute('role') ?? null,
    activeSelected: named('aria-activedescendant')?.getAttribute('aria-selected') ?? null,
    options: [...document.querySelectorAll('[role="option"]')].map(
      (option): OptionView => ({
        text: option.textContent ?? '',
        highlighted: [...option.querySelectorAll('b')].map((part) => part.textContent ?? ''),
        selected: option.getAttribute('aria-selected') === 'true',
      })
    ),
    ids: [...document.querySelectorAll('[id]')].map((element) => element.id),
    // React owes the input a select event (PBT-018): text came with no key, or
    // the selection moved since React last checked it.
    owed: (() => {
      const { keyless, seen } = readEvents(document)
      return keyless || (seen !== null && seen !== `${input.selectionStart},${input.selectionEnd}`)
    })(),
    change: probe.change,
    triggers: probe.triggers,
  }
})

const BOX_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'white-space',
  'text-transform',
] as const

const pixels = (value: string): number => Number.parseFloat(value) || 0

/** The content box of an element in viewport coordinates, and the typography that lays text out in it. */
const contentBox = (element: Element, window: Window) => {
  const style = window.getComputedStyle(element)
  const rect = element.getBoundingClientRect()
  return {
    left: rect.left + pixels(style.borderLeftWidth) + pixels(style.paddingLeft),
    top: rect.top + pixels(style.borderTopWidth) + pixels(style.paddingTop),
    width: element.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight),
    typography: BOX_PROPERTIES.map((property) =>
      // An <input> keeps its value on one line with every space, whatever its
      // white-space: it lays text out as pre does.
      property === 'white-space' && element.tagName === 'INPUT'
        ? 'pre'
        : style.getPropertyValue(property)
    ),
  }
}

const layout = extract((state) => {
  const { document, window } = state
  const input = findInput(document)
  const highlighter = document.querySelector('[data-slot="highlighter"]')
  if (input === null || highlighter === null) {
    return null
  }
  const marker = highlighter.querySelector('[data-mentions-caret]')
  const overlay = document.querySelector('[data-slot="suggestions"]')
  const before = marker?.previousElementSibling ?? null
  const beforeRects = before?.getClientRects()
  const markerRect = marker?.getBoundingClientRect() ?? null
  const overlayRect = overlay?.getBoundingClientRect() ?? null
  return {
    input: contentBox(input, window),
    highlighter: contentBox(highlighter, window),
    scroll: { input: input.scrollTop, highlighter: highlighter.scrollTop },
    fits: input.scrollHeight <= input.clientHeight + 1,
    lineHeight: pixels(window.getComputedStyle(input).lineHeight),
    marker:
      markerRect === null
        ? null
        : {
            left: markerRect.left,
            top: markerRect.top,
            lineBottom:
              beforeRects === undefined || beforeRects.length === 0
                ? markerRect.top
                : beforeRects[beforeRects.length - 1].bottom,
          },
    overlay:
      overlayRect === null
        ? null
        : {
            left: overlayRect.left,
            right: overlayRect.right,
            top: overlayRect.top,
            bottom: overlayRect.bottom,
          },
  }
})

type View = NonNullable<typeof view.current>
type Trigger = ProbeState['triggers'][number]

const fold = (text: string, ignoreAccents: boolean): string =>
  (ignoreAccents ? text.normalize('NFD').replace(/\p{M}/gu, '') : text).toLowerCase()

const escapeForRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The query typed for a trigger, per README's makeTriggerRegex: the trigger at
 * the start or after whitespace, then text up to the caret with no whitespace
 * (any text but the trigger with allowSpaceInQuery). Text that belongs to a
 * mention before the caret is not part of a query.
 */
const typedQuery = (current: View): { trigger: Trigger; query: string } | null => {
  const mentionEnd = Math.max(
    0,
    ...(current.change?.mentions ?? [])
      .map((mention) => mention.plainTextIndex + mention.display.length)
      .filter((end) => end <= current.start)
  )
  const text = current.value.slice(mentionEnd, current.start)
  const found = current.triggers.flatMap((trigger) => {
    const escaped = escapeForRegExp(trigger.trigger)
    const body = trigger.allowSpaceInQuery ? `[^${escaped}]*` : `[^\\s${escaped}]*`
    const match = new RegExp(`(?:^|\\s)${escaped}(${body})$`, 'u').exec(text)
    return match === null ? [] : [{ trigger, query: match[1], at: match.index }]
  })
  found.sort((left, right) => right.at - left.at)
  return found[0] ?? null
}

/** A known bug's case is checked only on `&strict=1` pages. */
const relaxed = (current: View): boolean => !current.strict

// ---------------------------------------------------------------------------
// What the input shows

/** README: the highlighter mirrors the input's text to draw mentions under it. */
export const highlighterShowsInputText = always(() => {
  const current = view.current
  if (current === null || current.highlighterText === null) {
    return true
  }
  const rest = current.highlighterText.slice(current.value.length)
  return current.highlighterText.startsWith(current.value) && rest.trim() === ''
})

/** README, onMentionsChange: `plainTextValue` is the text the input shows. */
export const changeMatchesInput = always(() => {
  const current = view.current
  return current?.change == null || current.change.plainTextValue === current.value
})

/** Types: each mention's `plainTextIndex` is where its display starts in the plain text. */
export const mentionsSitInPlainText = always(() => {
  const change = view.current?.change
  if (change == null) {
    return true
  }
  let previousEnd = 0
  return change.mentions.every((mention) => {
    const start = mention.plainTextIndex
    const end = start + mention.display.length
    const inPlace =
      start >= previousEnd && change.plainTextValue.slice(start, end) === mention.display
    previousEnd = end
    return inPlace
  })
})

// ---------------------------------------------------------------------------
// Combobox semantics (WAI-ARIA combobox pattern; README "Accessibility")

export const expandedMatchesList = always(() => {
  const current = view.current
  return current === null || current.expanded === String(current.overlayOpen)
})

/** aria-controls names the listbox. With no options listed it does not (PBT-013). */
export const controlsNamesListbox = always(() => {
  const current = view.current
  if (current === null || current.controls === '') {
    return true
  }
  if (current.options.length === 0 && relaxed(current)) {
    return true
  }
  return current.controlsRole === 'listbox'
})

/** aria-activedescendant names the selected option. With no options listed it does not (PBT-013). */
export const activeDescendantNamesSelectedOption = always(() => {
  const current = view.current
  if (current === null || current.activeDescendant === '') {
    return true
  }
  if (current.options.length === 0 && relaxed(current)) {
    return true
  }
  return current.activeRole === 'option' && current.activeSelected === 'true'
})

export const idsAreUnique = always(() => {
  const ids = view.current?.ids ?? []
  return new Set(ids).size === ids.length
})

// ---------------------------------------------------------------------------
// Suggestions

/**
 * README, Mention `data`: an array is filtered by the query, case-insensitively
 * (and ignoring accents when the trigger does). The async fixture's server
 * filters the same way.
 */
export const optionsMatchQuery = always(() => {
  const current = view.current
  if (current === null || current.busy || (current.options.length === 0 && !current.overlayOpen)) {
    return true
  }
  // A selection is not a query: selecting text closes the list.
  if (current.start !== current.end) {
    return current.options.length === 0
  }
  const typed = typedQuery(current)
  if (typed === null) {
    return current.options.length === 0
  }
  // README: array data is filtered by the query (maxSuggestions is unlimited by
  // default), so an open list that has settled holds every match, in data order.
  const query = fold(typed.query, typed.trigger.ignoreAccents)
  const expected = typed.trigger.displays.filter((display) =>
    fold(display, typed.trigger.ignoreAccents).includes(query)
  )
  return (
    current.options.length === expected.length &&
    current.options.every((option, index) => option.text === expected[index])
  )
})

/** The highlighted part of each option is the text the query matched. */
export const highlightIsTheMatch = always(() => {
  const current = view.current
  if (current === null || current.busy || current.options.length === 0) {
    return true
  }
  const typed = typedQuery(current)
  if (typed === null || typed.query === '') {
    return true
  }
  const query = fold(typed.query, typed.trigger.ignoreAccents)
  return current.options.every((option) =>
    option.highlighted.every((part) => fold(part, typed.trigger.ignoreAccents) === query)
  )
})

/** README, async data: a loading state ends once the request settles. */
export const loadingSettles = always(
  now(() => view.current?.busy === true).implies(
    eventually(() => view.current?.busy !== true).within(3, 'seconds')
  )
)

const optionsShown = (current: View | null): current is View =>
  current !== null && current.overlayOpen && current.options.length > 0

/**
 * README keyboard support: ArrowDown and ArrowUp move the active option. Right
 * while React owes a select event the first arrow key is lost (PBT-018).
 */
export const arrowKeysMoveActiveOption = always(
  now(() => {
    const before = view.current
    const owed = before?.owed === true
    return next(() => {
      const after = view.current
      const action = lastAction.current
      const step = isPress(action, KEY.down) ? 1 : isPress(action, KEY.up) ? -1 : 0
      if (!optionsShown(before) || !optionsShown(after) || step === 0) {
        return true
      }
      if (owed && relaxed(before)) {
        return true
      }
      const texts = (options: View['options']) => options.map((option) => option.text).join('\n')
      if (texts(before.options) !== texts(after.options)) {
        return true
      }
      const count = before.options.length
      const from = before.options.findIndex((option) => option.selected)
      return after.options.findIndex((option) => option.selected) === (from + step + count) % count
    })
  })
)

/**
 * README keyboard support: Escape closes the list, loading or not (and
 * tests/MentionsInput.spec.tsx keeps it closed when a late result arrives).
 * While React owes a select event it does not (PBT-018), nor while the list shows
 * only its loading status (PBT-022).
 */
export const escapeClosesList = always(
  now(() => {
    const before = view.current
    const owed = before?.owed === true
    const loadingOnly = before?.options.length === 0
    return next(() => {
      if (before?.overlayOpen !== true || !isPress(lastAction.current, KEY.escape)) {
        return true
      }
      return ((owed || loadingOnly) && relaxed(before)) || view.current?.overlayOpen === false
    })
  })
)

type ReportedMention = NonNullable<View['change']>['mentions'][number]

/**
 * The mention a collapsed caret touches: `behind` it (inside or at its end,
 * where Backspace reaches it) or `ahead` of it (inside or at its start, for Delete).
 */
const mentionTouching = (
  current: View | null,
  side: 'behind' | 'ahead'
): ReportedMention | null => {
  if (current === null || current.start !== current.end) {
    return null
  }
  const caret = current.start
  return (
    (current.change?.mentions ?? []).find((mention) => {
      const end = mention.plainTextIndex + mention.display.length
      return side === 'behind'
        ? mention.plainTextIndex < caret && caret <= end
        : mention.plainTextIndex <= caret && caret < end
    }) ?? null
  )
}

/**
 * Deleting into a mention removes it whole (applyChangeToValue.spec: "should
 * remove mentions markup contained in deleted text ranges", and the
 * 'mention-remove' trigger in the README): Backspace with the caret inside or
 * at the end of a mention, or Delete with it inside or at the start, takes out
 * the mention's text and leaves the caret where the mention began.
 */
export const deletingRemovesWholeMention = always(
  now(() => {
    const before = view.current
    const behind = mentionTouching(before, 'behind')
    const ahead = mentionTouching(before, 'ahead')
    return next(() => {
      const action = lastAction.current
      const removed = isPress(action, KEY.backspace)
        ? behind
        : isPress(action, KEY.delete)
          ? ahead
          : null
      const after = view.current
      if (before === null || removed === null || after === null) {
        return true
      }
      const start = removed.plainTextIndex
      const expected =
        before.value.slice(0, start) + before.value.slice(start + removed.display.length)
      // Delete at a mention's start loses the caret (PBT-021).
      const caretLost = before.start === start && relaxed(before)
      return (
        after.value === expected && (caretLost || (after.start === start && after.end === start))
      )
    })
  })
)

/**
 * README, onMentionsChange: `trigger.type` is 'mention-remove' for an edit that
 * removes a mention (the cut and paste examples in tests/MentionsInput.spec.tsx).
 */
export const removalReportsMentionRemove = always(
  now(() => {
    const before = view.current?.change ?? null
    return next(() => {
      const after = view.current?.change ?? null
      if (before === null || after === null || after.value === before.value) {
        return true
      }
      return after.mentions.length >= before.mentions.length || after.trigger === 'mention-remove'
    })
  })
)

/**
 * What a pick inserts: the chosen option's text, or `{ display: null }` for an
 * inline hint, which shows only part of the name.
 */
const pickedBy = (action: Action | null, before: View): { display: string | null } | null => {
  const accepts = isPress(action, KEY.enter) || isPress(action, KEY.tab)
  // README, inline autocomplete: Tab, Enter or the right arrow key accepts the hint.
  if (before.inlineHint !== null && (accepts || isPress(action, KEY.right))) {
    return { display: null }
  }
  if (accepts) {
    const selected = before.options.find((option) => option.selected)
    return selected === undefined ? null : { display: selected.text }
  }
  if (action !== null && typeof action === 'object' && 'Click' in action) {
    const { role, textContent } = action.Click.fingerprint
    return role === 'option' ? { display: textContent } : null
  }
  return null
}

/**
 * README: picking a suggestion (Enter, Tab or a click) inserts one mention,
 * shows its display (its id when the markup has no `__display__`), adds a
 * space when appendSpaceOnAdd is set, and leaves the caret after it.
 */
export const pickInsertsMention = always(
  now(() => {
    const before = view.current
    const typed = before === null ? null : typedQuery(before)
    return next(() => {
      const after = view.current
      const offered = before !== null && (before.inlineHint !== null || optionsShown(before))
      if (before === null || !offered || after === null || typed === null) {
        return true
      }
      const picked = pickedBy(lastAction.current, before)
      if (picked === null) {
        return true
      }
      const mentions = after.change?.mentions ?? []
      const added = mentions
        .filter((mention) => mention.plainTextIndex + mention.display.length <= after.start)
        .at(-1)
      if (added === undefined || mentions.length !== (before.change?.mentions.length ?? 0) + 1) {
        return false
      }
      const space = typed.trigger.appendSpaceOnAdd ? 1 : 0
      const caretAfter = after.start === added.plainTextIndex + added.display.length + space
      const shown = picked.display === null || added.display === picked.display
      return caretAfter && (!typed.trigger.showsDisplay || shown)
    })
  })
)

// ---------------------------------------------------------------------------
// Layout (README "Styling": consumer classes on the input keep the overlay aligned)

const TOLERANCE = 1.5

/** The highlighter lays text out in the same box, with the same typography, as the input. */
export const highlighterMirrorsInputBox = always(() => {
  const current = layout.current
  if (current === null) {
    return true
  }
  const { input, highlighter } = current
  return (
    Math.abs(input.left - highlighter.left) <= TOLERANCE &&
    Math.abs(input.top - highlighter.top) <= TOLERANCE &&
    Math.abs(input.width - highlighter.width) <= TOLERANCE &&
    input.typography.join('|') === highlighter.typography.join('|')
  )
})

/** README: "Textarea and highlighter stay in sync while scrolling". */
export const highlighterScrollsWithInput = always(() => {
  const current = layout.current
  return current === null || Math.abs(current.scroll.input - current.scroll.highlighter) <= 1
})

/** README, autoResize: the textarea grows to its content. */
export const autoResizeFitsContent = always(
  () => view.current?.fixture !== 'auto-resize' || layout.current?.fits !== false
)

/** The overlay sits at the caret: below its line (or above it when there is no room below). */
const overlayAligned = (): boolean => {
  const current = layout.current
  if (current?.overlay == null || current.marker === null) {
    return true
  }
  const { overlay, marker } = current
  const below = Math.abs(overlay.top - marker.lineBottom) <= TOLERANCE
  const above = overlay.bottom <= marker.lineBottom - current.lineHeight + TOLERANCE
  return (
    (below || above) &&
    overlay.left <= marker.left + TOLERANCE &&
    marker.left <= overlay.right + TOLERANCE
  )
}

/**
 * README, anchorMode 'caret': the overlay follows the caret. When the list
 * opens after a caret move it is painted for a frame or two where the caret
 * was (PBT-020), so outside strict mode it has 200 ms to get there.
 */
export const overlayAtCaret = always(
  now(overlayAligned).or(
    now(() => view.current?.strict !== true).and(
      eventually(overlayAligned).within(200, 'milliseconds')
    )
  )
)

// ---------------------------------------------------------------------------
// Actions

/**
 * Pastes text, as a ClipboardEvent with the text in its DataTransfer: no
 * built-in action reaches the paste handler.
 */
const paste = registerCustomAction<[string]>('paste', async (document, _window, text) => {
  const target = document.activeElement
  if (target === null) {
    return
  }
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', text)
  target.dispatchEvent(
    new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
  )
})

const focused = extract((state) => {
  const input = findInput(state.document)
  return input !== null && state.document.activeElement === input
})

const KEYS = [
  KEY.backspace,
  KEY.delete,
  KEY.left,
  KEY.right,
  KEY.up,
  KEY.down,
  KEY.enter,
  KEY.escape,
  KEY.tab,
  KEY.home,
  KEY.end,
]

/**
 * Enter or Tab on an open list while React owes a select event (PBT-018): when the caret stays put the list stays open, and
 * the next Enter breaks the mention. Outside strict mode they wait for another key.
 */
const owedPick = (code: number): boolean =>
  (code === KEY.enter || code === KEY.tab) &&
  view.current?.strict !== true &&
  view.current?.owed === true &&
  view.current.overlayOpen

/**
 * Delete that empties the last line leaves the highlighter scrolled a line
 * above the input until the next edit (PBT-023). Outside strict mode Delete
 * waits while the caret starts a last line of one character.
 */
const emptiesLastLine = (current: View | null): boolean => {
  if (current === null || current.strict || current.start !== current.end) {
    return false
  }
  const rest = current.value.slice(current.start)
  const startsLine = current.start === 0 || current.value[current.start - 1] === '\n'
  return startsLine && rest !== '' && rest === current.graphemeAhead
}

/** Escapes text for a Rust regex, which Bombadil's Regexp generator uses. */
const escapeForRust = (text: string): string => text.replace(/[\\.+*?()|[\]{}^$#&\-~]/g, '\\$&')

/**
 * A space (unless the caret follows whitespace), one of the page's triggers,
 * and the first letters of one of its names: what someone mentioning a person
 * types. The names come from the page, not from this spec.
 */
const mentionQueries = actions(() => {
  const current = view.current
  if (current === null) {
    return []
  }
  const separator = /(^|\s)$/u.test(current.value.slice(0, current.start)) ? '' : ' '
  return current.triggers.map((trigger) => {
    const prefixes = trigger.displays.map((display) =>
      escapeForRust(Array.from(display).slice(0, 2).join(''))
    )
    return {
      TypeText: {
        text: { Regexp: `${separator}${escapeForRust(trigger.trigger)}(${prefixes.join('|')})?` },
      },
    }
  })
})

/** The key press that types a character on a US layout, for the characters it can. */
const keyFor = (character: string): { code: number; shift: boolean } | null => {
  if (/^[a-z0-9]$/u.test(character)) {
    return { code: character.toUpperCase().charCodeAt(0), shift: false }
  }
  if (/^[A-Z]$/u.test(character)) {
    return { code: character.charCodeAt(0), shift: true }
  }
  const shifted: Record<string, { code: number; shift: boolean }> = {
    ' ': { code: 32, shift: false },
    '@': { code: 50, shift: true },
    '#': { code: 51, shift: true },
  }
  return shifted[character] ?? null
}

const pressFor = (character: string) => {
  const key = keyFor(character)
  return key === null ? [] : [{ PressKey: key }]
}

/**
 * Typing with key presses, one character at a time: the next character of a
 * name that matches the query typed so far, or else a trigger (after a space).
 * Names and triggers come from the page.
 */
const keyedMentions = actions(() => {
  const current = view.current
  if (current === null) {
    return []
  }
  const typed = typedQuery(current)
  if (typed !== null) {
    const query = fold(typed.query, typed.trigger.ignoreAccents)
    return typed.trigger.displays
      .filter((display) => fold(display, typed.trigger.ignoreAccents).startsWith(query))
      .flatMap((display) => pressFor(Array.from(display)[Array.from(typed.query).length] ?? ' '))
  }
  const afterSpace = /(^|\s)$/u.test(current.value.slice(0, current.start))
  return afterSpace ? current.triggers.flatMap(({ trigger }) => pressFor(trigger)) : pressFor(' ')
})

/** Letters, digits, spaces and the triggers, typed with key presses. */
const keyedText = actions(() =>
  Array.from('abeilnoxzAB09 @#').flatMap((character) => pressFor(character))
)

/** Backspace or Delete when the caret touches a mention, which random keys seldom do. */
const deleteIntoMention = actions(() => [
  ...(mentionTouching(view.current, 'behind') === null
    ? []
    : [{ PressKey: { code: KEY.backspace } }]),
  ...(mentionTouching(view.current, 'ahead') === null || emptiesLastLine(view.current)
    ? []
    : [{ PressKey: { code: KEY.delete } }]),
])

export const exploration = weighted([
  [8, keyedMentions.when(focused)],
  [4, keyedText.when(focused)],
  [
    2,
    deleteIntoMention.when(
      () =>
        focused.current &&
        (mentionTouching(view.current, 'behind') !== null ||
          mentionTouching(view.current, 'ahead') !== null)
    ),
  ],
  // Text inserted without key events, as dictation and emoji keyboards insert it.
  [3, mentionQueries.when(focused)],
  // Text with the fixtures' triggers, letters the names share, spaces, and
  // characters README's markup and filters treat specially.
  [2, actions(() => [{ TypeText: { text: { Regexp: '[@#]?[a-zA-Z0-9 ]{1,3}' } } }]).when(focused)],
  [
    2,
    actions(() => [{ TypeText: { text: { Regexp: '[@#]?[éëñçÑ李👍🎉 \\]\\)$&.,-]{1,2}' } } }]).when(
      focused
    ),
  ],
  [1, actions(() => [{ TypeText: { text: { Text: [1, 3] } } }]).when(focused)],
  [
    8,
    actions(() => [
      ...KEYS.filter(
        (code) => !owedPick(code) && !(code === KEY.delete && emptiesLastLine(view.current))
      ).map((code) => ({ PressKey: { code } })),
      ...[KEY.left, KEY.right, KEY.home, KEY.end].map((code) => ({
        PressKey: { code, shift: true },
      })),
    ]).when(focused),
  ],
  // Boundary values for the paste handler: a line break in each of its
  // CRLF, CR and LF forms, and a trigger on its own. A paste leaves an open
  // list stale (PBT-019), so outside strict mode it waits for the list to close.
  [
    1,
    actions(() => [paste('a\r\nb'), paste('c\rd'), paste('e\nf'), paste('@')]).when(
      () =>
        focused.current && (view.current?.strict === true || view.current?.overlayOpen === false)
    ),
  ],
  // Clicks focus the input, pick options and move focus away.
  [3, clicks],
  [1, waitOnce],
  // A fresh, empty input now and then.
  [1, reload],
])

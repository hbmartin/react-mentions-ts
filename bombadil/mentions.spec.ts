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
// On 7.0.0 every property checks every case: the gates that kept 6.0.0's known bugs
// (PBT-013 and PBT-018 to PBT-023) out of relaxed runs are gone, because those bugs are
// fixed. The `&strict=1` page parameter (PBT_INCLUDE_KNOWN_BUGS=1 for the runner) stays as
// the switch for a future known bug: gate its exact case on `!view.current.strict`, and list
// it in its fixture's `expected` map (demo/src/bombadil/fixtures.ts).

// Default properties, named: `export *` would also export defaultActions.
export {
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from '@antithesishq/bombadil/browser/defaults/properties'
export { fixtureMounts } from './mount.ts'

// ---------------------------------------------------------------------------
// Observations

// eslint-disable-next-line typescript/consistent-type-definitions -- an interface does not fit Bombadil's `JSON`; a type does.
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
    // eslint-disable-next-line unicorn/prefer-query-selector -- React's ids need escaping in a selector.
    id(attribute) === '' ? null : document.getElementById(id(attribute))
  const params = new URLSearchParams(state.window.location.search)
  const overlay = document.querySelector('[data-slot="suggestions"]')
  return {
    fixture: params.get('fixture') ?? 'default',
    // Opened with &strict=1: a known bug's gate, when there is one, is off.
    strict: params.get('strict') === '1',
    inline: probe.inline,
    // Escape closed the list at this text and caret (StateProbe's `recordInputEvents`).
    dismissed:
      readEvents(document).dismissedAt ===
      JSON.stringify([input.value, input.selectionStart, input.selectionEnd]),
    value: input.value,
    start: input.selectionStart ?? 0,
    end: input.selectionEnd ?? 0,
    focused: document.activeElement === input,
    highlighterText: document.querySelector('[data-slot="highlighter"]')?.textContent ?? null,
    expanded: id('aria-expanded'),
    // The overlay, not the input, says when a query is loading.
    busy: overlay?.getAttribute('aria-busy') === 'true',
    // The async fixture's latest request, and the latest it answered (fixtures.ts).
    request: document.documentElement.dataset.requests ?? null,
    answered: document.documentElement.dataset.answered ?? null,
    overlayOpen: overlay !== null,
    // The ghost text inline mode shows at the caret.
    inlineHint: document.querySelector('[data-slot="inline-suggestion"]')?.textContent ?? null,
    controls: id('aria-controls'),
    controlsRole: named('aria-controls')?.getAttribute('role') ?? null,
    activeDescendant: id('aria-activedescendant'),
    activeRole: named('aria-activedescendant')?.getAttribute('role') ?? null,
    activeSelected: named('aria-activedescendant')?.getAttribute('aria-selected') ?? null,
    options: [...document.querySelectorAll('[role="option"]')].map((option): OptionView => ({
      text: option.textContent ?? '',
      highlighted: [...option.querySelectorAll('b')].map((part) => part.textContent ?? ''),
      selected: option.getAttribute('aria-selected') === 'true',
    })),
    ids: [...document.querySelectorAll('[id]')].map((element) => element.id),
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
  (ignoreAccents ? text.normalize('NFD').replaceAll(/\p{M}/gu, '') : text).toLowerCase()

const escapeForRegExp = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')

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
    // eslint-disable-next-line security/detect-non-literal-regexp -- the trigger in it is escaped.
    const match = new RegExp(`(?:^|\\s)${escaped}(${body})$`, 'u').exec(text)
    return match === null ? [] : [{ trigger, query: match[1], at: match.index }]
  })
  found.sort((left, right) => right.at - left.at)
  return found[0] ?? null
}

// ---------------------------------------------------------------------------
// What the input shows

/** README: the highlighter mirrors the input's text to draw mentions under it. */
export const highlighterShowsInputText = always(() => {
  const current = view.current
  if (current === null) {
    return true
  }
  const { highlighterText, value } = current
  return (
    highlighterText === null ||
    (highlighterText.startsWith(value) && highlighterText.slice(value.length).trim() === '')
  )
})

/**
 * README, onMentionsChange: `plainTextValue` uses the display labels, so it is the text the
 * input shows, once line breaks are drawn as the control keeps them (v7: a single-line input
 * hides them, a textarea folds CRLF; see StateProbe's `controlText`).
 */
export const changeMatchesInput = always(() => {
  const current = view.current
  if (current === null) {
    return true
  }
  const { change, value } = current
  return change === null || change.controlText === value
})

/**
 * Types: each mention's `plain.start` is where its display starts in the plain text (and,
 * mapped to the control, where it starts in the text the input shows).
 */
export const mentionsSitInPlainText = always(() => {
  const change = view.current?.change ?? null
  if (change === null) {
    return true
  }
  let previousEnd = 0
  return change.mentions.every((mention) => {
    const start = mention.plainStart
    const end = start + mention.display.length
    const shownAt = mention.plainTextIndex
    const inPlace =
      start >= previousEnd &&
      change.plainTextValue.slice(start, end) === mention.display &&
      change.controlText.slice(shownAt, shownAt + mention.display.length) === mention.display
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

/** aria-controls names the listbox, also while no options are listed (6.0.0: PBT-013). */
export const controlsNamesListbox = always(() => {
  const current = view.current
  if (current === null || current.controls === '') {
    return true
  }
  return current.controlsRole === 'listbox'
})

/** aria-activedescendant names the selected option (6.0.0: PBT-013 named a missing one). */
export const activeDescendantNamesSelectedOption = always(() => {
  const current = view.current
  if (current === null || current.activeDescendant === '') {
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
 * README: array data is filtered by the query (maxSuggestions is unlimited by default), so
 * an open list that has settled holds every match, in data order.
 */
const matchesOf = ({ trigger, query }: { trigger: Trigger; query: string }): string[] => {
  const needle = fold(query, trigger.ignoreAccents)
  return trigger.displays.filter((display) => fold(display, trigger.ignoreAccents).includes(needle))
}

const listsExactly = (current: View, expected: ReadonlyArray<string>): boolean =>
  current.options.length === expected.length &&
  current.options.every((option, index) => option.text === expected[index])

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
  return listsExactly(current, matchesOf(typed))
})

/** Whether the collapsed caret sits strictly inside a mention, where no query starts. */
const insideMention = (current: View): boolean =>
  (current.change?.mentions ?? []).some(
    (mention) =>
      mention.plainTextIndex < current.start &&
      current.start < mention.plainTextIndex + mention.display.length
  )

/**
 * A query that should list suggestions: the focused input's collapsed caret ends a trigger
 * and query (outside any mention), some suggestion matches, and Escape has not dismissed it.
 * `key` tells one such query from the next.
 */
const eligibleQuery = (current: View | null) => {
  if (current === null || !current.focused || current.start !== current.end) {
    return null
  }
  const typed = typedQuery(current)
  if (typed === null || current.dismissed || insideMention(current)) {
    return null
  }
  const expected = matchesOf(typed)
  return expected.length === 0
    ? null
    : {
        ...typed,
        expected,
        key: JSON.stringify([current.value, current.start, typed.trigger.trigger, typed.query]),
      }
}

/**
 * README: typing a trigger and a query lists the matching suggestions, and inline mode
 * shows the first as a hint at the caret. A query gets one step to settle (array data is
 * filtered on a microtask, a provider's answer shows loading first). From then on, until
 * the query changes or Escape dismisses it, the list holds exactly the matches, or the hint
 * shows. Every other property passes when no list shows at all, so this is the one that
 * notices suggestions going missing.
 */
export const eligibleQueryListsMatches = always(
  now(() => {
    const before = eligibleQuery(view.current)
    if (before === null) {
      return true
    }
    return next(() => {
      const current = view.current
      const after = eligibleQuery(current)
      if (current === null || after === null || after.key !== before.key) {
        return true
      }
      if (current.busy) {
        return true
      }
      if (current.inline) {
        // A hint shows what the name adds to the query, so a query that is a whole name
        // (with no space to append) shows none. Hints for a provider are not checked: their
        // loading state has no busy flag to wait on.
        const whole = after.expected.some(
          (display) =>
            !after.trigger.appendSpaceOnAdd &&
            fold(display, after.trigger.ignoreAccents) ===
              fold(after.query, after.trigger.ignoreAccents)
        )
        return current.inlineHint !== null || whole || !after.trigger.staticData
      }
      return current.overlayOpen && listsExactly(current, after.expected)
    })
  })
)

/**
 * The highlighted part of each option is the text the query matched. MentionsInput
 * highlights array data itself, so there every option for a nonempty query has a highlight
 * (6.0.0: PBT-012). A provider's options carry the highlights it returns, if any.
 */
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
  return current.options.every(
    (option) =>
      (option.highlighted.length > 0 || !typed.trigger.staticData) &&
      option.highlighted.every((part) => fold(part, typed.trigger.ignoreAccents) === query)
  )
})

/**
 * README, async data: a loading state ends once the request settles. A new query replaces
 * the request (the old one is aborted), so each deadline belongs to one request: typing on
 * while a slow provider answers is not a loading state that never ends. Once the provider
 * has answered the latest request, the list shows the answer by the next state. That is the
 * case Bombadil sees most: it changes the query every few dozen milliseconds, which seldom
 * leaves one request out for the whole deadline.
 */
export const loadingSettles = always(
  now(() => {
    const current = view.current
    if (current?.busy !== true) {
      return true
    }
    const { request } = current
    const settled = () => view.current?.busy !== true || view.current.request !== request
    return request !== null && current.answered === request
      ? next(settled)
      : eventually(settled).within(3, 'seconds')
  })
)

const optionsShown = (current: View | null): current is View =>
  current !== null && current.overlayOpen && current.options.length > 0

/**
 * README keyboard support: ArrowDown and ArrowUp move the active option, also right after
 * text that came without key events (6.0.0: PBT-018 lost the first arrow key then).
 */
export const arrowKeysMoveActiveOption = always(
  now(() => {
    const before = view.current
    return next(() => {
      const after = view.current
      const action = lastAction.current
      const step = isPress(action, KEY.down) ? 1 : isPress(action, KEY.up) ? -1 : 0
      if (!optionsShown(before) || !optionsShown(after) || step === 0) {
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
 * packages/core/tests/MentionsInput.spec.tsx keeps it closed when a late result
 * arrives). 6.0.0 missed it after keyless text (PBT-018) and while only the loading
 * status showed (PBT-022).
 */
export const escapeClosesList = always(
  now(() => {
    const before = view.current
    return next(() => {
      if (before?.overlayOpen !== true || !isPress(lastAction.current, KEY.escape)) {
        return true
      }
      return view.current?.overlayOpen === false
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
      // 6.0.0 lost the caret after Delete at a mention's start (PBT-021).
      return after.value === expected && after.start === start && after.end === start
    })
  })
)

/**
 * README, onMentionsChange (v7): an edit that removes mentions lists them in
 * `removedAtomic` (6.0 reported `trigger.type` 'mention-remove').
 */
export const removalReportsMentionRemove = always(
  now(() => {
    const before = view.current?.change ?? null
    return next(() => {
      const after = view.current?.change ?? null
      if (before === null || after === null || after.value === before.value) {
        return true
      }
      return after.mentions.length >= before.mentions.length || after.removed > 0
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
      const added = mentions.findLast(
        (mention) => mention.plainTextIndex + mention.display.length <= after.start
      )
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
  if (current === null) {
    return true
  }
  const { overlay, marker, lineHeight } = current
  if (overlay === null || marker === null) {
    return true
  }
  const below = Math.abs(overlay.top - marker.lineBottom) <= TOLERANCE
  const above = overlay.bottom <= marker.lineBottom - lineHeight + TOLERANCE
  return (
    (below || above) &&
    overlay.left <= marker.left + TOLERANCE &&
    marker.left <= overlay.right + TOLERANCE
  )
}

/**
 * README, anchorMode 'caret': the overlay follows the caret, from the first frame after a
 * caret move (6.0.0 painted it where the caret was for a frame or two: PBT-020).
 */
export const overlayAtCaret = always(overlayAligned)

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

/** The characters of a text, each of which one key press types. */
const characters = (text: string): string[] =>
  // eslint-disable-next-line typescript/no-misused-spread -- code points are what is wanted.
  [...text]

/** Escapes text for a Rust regex, which Bombadil's Regexp generator uses. */
const escapeForRust = (text: string): string => text.replaceAll(/[\\.+*?()|[\]{}^$#&\-~]/g, '\\$&')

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
      escapeForRust(characters(display).slice(0, 2).join(''))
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
  const code = character.toUpperCase().codePointAt(0)
  if (code !== undefined && /^[a-zA-Z0-9]$/u.test(character)) {
    return { code, shift: /^[A-Z]$/u.test(character) }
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
      .flatMap((display) => pressFor(characters(display)[characters(typed.query).length] ?? ' '))
  }
  const afterSpace = /(^|\s)$/u.test(current.value.slice(0, current.start))
  return afterSpace ? current.triggers.flatMap(({ trigger }) => pressFor(trigger)) : pressFor(' ')
})

/** Letters, digits, spaces and the triggers, typed with key presses. */
const keyedText = actions(() =>
  characters('abeilnoxzAB09 @#').flatMap((character) => pressFor(character))
)

/** Backspace or Delete when the caret touches a mention, which random keys seldom do. */
const deleteIntoMention = actions(() => [
  ...(mentionTouching(view.current, 'behind') === null
    ? []
    : [{ PressKey: { code: KEY.backspace } }]),
  ...(mentionTouching(view.current, 'ahead') === null ? [] : [{ PressKey: { code: KEY.delete } }]),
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
      ...KEYS.map((code) => ({ PressKey: { code } })),
      ...[KEY.left, KEY.right, KEY.home, KEY.end].map((code) => ({
        PressKey: { code, shift: true },
      })),
    ]).when(focused),
  ],
  // Boundary values for the paste handler: a line break in each of its
  // CRLF, CR and LF forms, and a trigger on its own, with the list open or not
  // (6.0.0 left an open list stale after a paste: PBT-019).
  [1, actions(() => [paste('a\r\nb'), paste('c\rd'), paste('e\nf'), paste('@')]).when(focused)],
  // Clicks focus the input, pick options and move focus away.
  [3, clicks],
  [1, waitOnce],
  // A fresh, empty input now and then.
  [1, reload],
])

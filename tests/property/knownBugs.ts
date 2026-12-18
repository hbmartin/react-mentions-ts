import { it } from 'vitest'
import { isEnabled } from './env'

/**
 * Bugs the property suites found in 6.0.0. Each one is pinned by an expected
 * failure (`knownBug`), so a fix turns that test red, and while `active` the
 * general properties leave its input class out so they keep searching the rest
 * of the domain. Port to master: set `active: false` for bugs fixed there, and
 * delete their `knownBug` tests.
 *
 * Details, counterexamples and reproduce commands: tests/property/FINDINGS.md.
 */
export interface KnownBug {
  readonly id: string
  readonly title: string
  readonly active: boolean
}

const bug = (id: string, title: string): KnownBug => ({ id, title, active: true })

export const KNOWN_BUGS = {
  trailingPlaceholder: bug(
    'PBT-001',
    'a placeholder at the end of a template reads only one UTF-16 code unit'
  ),
  replacementPatterns: bug(
    'PBT-002',
    "insert treats $&, $`, $' and $$ in an id or display as String.replace patterns"
  ),
  placeholderInId: bug(
    'PBT-003',
    'insert substitutes the display into an id that contains the text __display__'
  ),
  unicodeEscapes: bug(
    'PBT-004',
    'escapeRegex writes escapes the u flag rejects, so makeTriggerRegex throws with ignoreAccents'
  ),
  astralTrigger: bug(
    'PBT-005',
    'an astral trigger without ignoreAccents blocks queries that share a UTF-16 surrogate with it'
  ),
  cutWithoutSelection: bug(
    'PBT-006',
    'cut with nothing selected and the caret inside a mention removes the mention'
  ),
  caretAfterMentionEdit: bug(
    'PBT-007',
    'after an edit that removes a mention the caret can land past the inserted text'
  ),
  caretAfterCut: bug(
    'PBT-008',
    'after cutting a selection that starts inside a mention the caret is not where the text was'
  ),
  protoKey: bug(
    'PBT-009',
    'mergeDeep and omit drop an own __proto__ key and set the prototype of the result instead'
  ),
  undefinedSubstringIndex: bug(
    'PBT-010',
    'getSubstringIndex returns undefined with ignoreAccents when both texts fold to empty'
  ),
  lowercaseLength: bug(
    'PBT-011',
    'case-insensitive getSubstringIndex counts in the lowercased text, so İ before a match shifts it'
  ),
  accentHighlightLength: bug(
    'PBT-012',
    'with ignoreAccents a highlight spans query.length code units, not the matched text'
  ),
  ariaRefsWithoutOptions: bug(
    'PBT-013',
    'with no options listed, aria-controls and aria-activedescendant name elements that do not exist'
  ),
  singleLineNewlines: bug(
    'PBT-014',
    'in singleLine mode, paste and insertText store line breaks the <input> cannot show'
  ),
  caretAfterPick: bug(
    'PBT-015',
    'after picking a suggestion the caret moves by the display length, not by the text the input shows'
  ),
  staleSuggestionsAfterValueChange: bug(
    'PBT-016',
    'when the parent replaces value the open list keeps the old suggestions, and Enter overwrites the new text'
  ),
  highlighterIgnoresInputBox: bug(
    'PBT-017',
    'the highlighter copies the input font but not its padding and border, so mentions and the caret drift'
  ),
  escapeReopenedBySelect: bug(
    'PBT-018',
    'when text arrives without key events (the insertText handle, dictation, an emoji picker), or a click collapses a selected range (Chrome applies it after mouseup), React sends the select event at the next keydown and the list refreshes from the text as it was: Escape is undone, arrow-key focus resets, a pick that leaves the caret where it was leaves the list open (the next Enter writes into the mention and breaks its markup), and under a parent that re-renders on keydown an Enter pick leaves the caret inside the new mention'
  ),
  staleSuggestionsAfterPaste: bug(
    'PBT-019',
    'a paste leaves an open list as it was, so Enter picks for the old query and overwrites the pasted text around it'
  ),
  overlayLagsCaret: bug(
    'PBT-020',
    'when the list opens after a caret move, the overlay is painted where the caret was for a frame or two'
  ),
  caretLostAfterMentionDelete: bug(
    'PBT-021',
    'deleting text that reaches into a mention from its start or from before it removes the mention but does not put the caret back, so it jumps to the end of the text'
  ),
  escapeIgnoredWhileLoading: bug(
    'PBT-022',
    'Escape does nothing while the list shows no options, only its loading status, so the results that arrive open it'
  ),
  scrollDesyncAfterEmptyingLastLine: bug(
    'PBT-023',
    'after Delete empties the last line of a scrolled textarea, the highlighter scrolls a line above the input until the next edit'
  ),
} as const satisfies Record<string, KnownBug>

// PBT_SHOW_KNOWN_BUGS=1 runs each pinned reproduction as an ordinary test, so it
// fails and prints the assertion that shows the bug.
const showKnownBugs = isEnabled('PBT_SHOW_KNOWN_BUGS')

/** An expected failure: passes while the bug is present, fails once it is fixed. */
export const knownBug = (
  knownBugEntry: KnownBug,
  name: string,
  reproduce: () => void | Promise<void>
): void => {
  const title = `${knownBugEntry.id} (known bug): ${name}`
  if (showKnownBugs) {
    it(title, reproduce)
  } else {
    it.fails(title, reproduce)
  }
}

// PBT_INCLUDE_KNOWN_BUGS=1 turns every exclusion off: the general properties then
// search the whole domain again, and a discovery seed in FINDINGS.md replays.
const includeKnownBugs = isEnabled('PBT_INCLUDE_KNOWN_BUGS')

/** Whether to keep an input class out of the general properties. */
export const avoids = (knownBugEntry: KnownBug): boolean =>
  knownBugEntry.active && !includeKnownBugs

const PLACEHOLDER_AT_END = /__(id|display)__$/

export const endsWithPlaceholder = (markup: string): boolean => PLACEHOLDER_AT_END.test(markup)

/** Whether a string contains a placeholder literal. */
export const containsPlaceholder = (text: string): boolean => /__(id|display)__/.test(text)

/** Characters escapeRegex escapes that are not valid identity escapes under the `u` flag. */
export const INVALID_UNICODE_ESCAPES = /[\s#,-]/u

/** Characters that start a `String.prototype.replace` replacement pattern. */
export const REPLACEMENT_PATTERN_CHARS: ReadonlySet<string> = new Set(['$'])

import type { MentionDataItem } from '../../../src/types'
import type { ConfigCase } from '../arbitraries/config'
import { applyEditToModel, isInsideMention, snapOutOfMentions } from '../arbitraries/edits'
import { normalizeNewlines } from '../arbitraries/text'
import { buildValueModel, createMentionSegment } from '../arbitraries/value'
import type { Segment, ValueModel } from '../arbitraries/value'
import { scenarioConfigCase, usableItems } from './scenarios'
import type { Scenario } from './scenarios'

/**
 * How closely the suggestions list can be predicted after a step:
 * - `exact`: the step refreshed the queries (typing, selecting, picking, Escape),
 *   so the list is exactly the model's suggestions, or empty once dismissed.
 * - `current`: the step changed the value without a documented refresh (paste,
 *   cut, a new value from the parent). Whatever is listed must still match the
 *   query at the caret: the list may be closed, but never stale.
 * - `unchecked`: the caret is not known (a known bug moved it), so neither is the query.
 */
export type SuggestionsCheck = 'exact' | 'current' | 'unchecked'

/**
 * The model the component is checked against: the value as segments, the
 * selection the input should have, the suggestions state, and what the last
 * cut put on the clipboard.
 */
export interface EditorModel {
  readonly scenario: Scenario
  value: ValueModel
  selectionStart: number
  selectionEnd: number
  /** False after a step whose caret a known bug moves: the harness then reads the caret back. */
  selectionKnown: boolean
  /** Escape or a pick closed the list; the next refresh opens it again. */
  dismissed: boolean
  suggestionsCheck: SuggestionsCheck
  clipboard: ReadonlyArray<Segment> | null
}

export const createEditorModel = (scenario: Scenario): EditorModel => ({
  scenario,
  value: buildValueModel(scenarioConfigCase(scenario), []),
  selectionStart: 0,
  selectionEnd: 0,
  selectionKnown: true,
  dismissed: false,
  suggestionsCheck: 'exact',
  clipboard: null,
})

export const configCaseOf = (model: EditorModel): ConfigCase => scenarioConfigCase(model.scenario)

export const isCollapsed = (model: EditorModel): boolean =>
  model.selectionStart === model.selectionEnd

export const shownLength = (segments: ReadonlyArray<Segment>): number =>
  segments.reduce(
    (length, segment) =>
      length + (segment.kind === 'text' ? segment.text.length : segment.shown.length),
    0
  )

export interface ExpectedQuery {
  readonly childIndex: number
  readonly query: string
  /** Where the trigger starts in the plain text. */
  readonly start: number
}

/**
 * The open queries at a collapsed caret (README "Triggers"): each child's
 * trigger regex runs on the text between the end of the last mention before
 * the caret and the caret. A caret inside a mention opens nothing.
 */
export const expectedQueries = (value: ValueModel, caret: number): ExpectedQuery[] => {
  if (isInsideMention(value, caret)) {
    return []
  }
  const lastMentionEnd = value.mentions
    .map(({ plainTextIndex, display }) => plainTextIndex + display.length)
    .filter((end) => end <= caret)
    .reduce((latest, end) => Math.max(latest, end), 0)
  const substring = value.plain.slice(lastMentionEnd, caret)
  return value.configCase.config.flatMap((child, childIndex) => {
    const match = child.query?.regex.exec(substring)
    if (!match || typeof match[1] !== 'string' || typeof match[2] !== 'string') {
      return []
    }
    return [
      {
        childIndex,
        query: match[2],
        start: lastMentionEnd + substring.indexOf(match[1], match.index),
      },
    ]
  })
}

export interface ExpectedSuggestion {
  readonly childIndex: number
  readonly item: MentionDataItem
  readonly query: ExpectedQuery
}

export const displayOf = (item: MentionDataItem): string => item.display ?? String(item.id)

const fold = (text: string, ignoreAccents: boolean): string =>
  (ignoreAccents ? text.normalize('NFD').replaceAll(/\p{M}/gu, '') : text).toLowerCase()

/**
 * The suggestions at a caret (README "Data"): for each open query, the child's
 * items whose display contains the query, ignoring case (and accents when the
 * trigger regex is Unicode-aware), in data order, children in order.
 */
export const suggestionsAt = (
  scenario: Scenario,
  value: ValueModel,
  caret: number
): ExpectedSuggestion[] =>
  expectedQueries(value, caret).flatMap((query) => {
    const ignoreAccents = value.configCase.config[query.childIndex].query?.ignoreAccents ?? false
    const needle = fold(query.query, ignoreAccents)
    return usableItems(scenario, query.childIndex)
      .filter((item) => fold(displayOf(item), ignoreAccents).includes(needle))
      .map((item) => ({ childIndex: query.childIndex, item, query }))
  })

export const expectedSuggestions = (model: EditorModel): ExpectedSuggestion[] =>
  isCollapsed(model) ? suggestionsAt(model.scenario, model.value, model.selectionStart) : []

/** The list the model predicts is open: only meaningful when `suggestionsCheck` is `exact`. */
export const openSuggestions = (model: EditorModel): ExpectedSuggestion[] =>
  model.dismissed ? [] : expectedSuggestions(model)

/** Picking a suggestion: the trigger and query become the mention, and the caret goes after it. */
export const pickSuggestion = (
  model: EditorModel,
  suggestion: ExpectedSuggestion
): { value: ValueModel; caret: number; inserted: ReadonlyArray<Segment> } => {
  const mention = createMentionSegment(
    configCaseOf(model),
    suggestion.childIndex,
    String(suggestion.item.id),
    displayOf(suggestion.item)
  )
  const inserted: Segment[] = [mention]
  if (model.scenario.children[suggestion.childIndex].appendSpaceOnAdd === true) {
    inserted.push({ kind: 'text', text: ' ' })
  }
  return {
    value: applyEditToModel(model.value, suggestion.query.start, model.selectionStart, inserted),
    caret: suggestion.query.start + shownLength(inserted),
    inserted,
  }
}

/** Replacing the selection, grown to whole mentions, with segments; the caret goes after them. */
export const replaceSelection = (
  model: EditorModel,
  inserted: string | ReadonlyArray<Segment>
): { value: ValueModel; caret: number } => {
  const segments: ReadonlyArray<Segment> =
    typeof inserted === 'string' ? [{ kind: 'text', text: inserted }] : inserted
  const snapped = snapOutOfMentions(model.value.segments, model.selectionStart, model.selectionEnd)
  return {
    value: applyEditToModel(model.value, model.selectionStart, model.selectionEnd, segments),
    caret: snapped.start + shownLength(segments),
  }
}

/** Replacing the selection with pasted or inserted text: line breaks become `\n`. */
export const replaceSelectionWithText = (
  model: EditorModel,
  text: string
): { value: ValueModel; caret: number } => replaceSelection(model, normalizeNewlines(text))

/** The segments a selection covers once grown to whole mentions: what a cut puts on the clipboard. */
export const segmentsBetween = (value: ValueModel, start: number, end: number): Segment[] => {
  const snapped = snapOutOfMentions(value.segments, start, end)
  const covered: Segment[] = []
  let offset = 0
  for (const segment of value.segments) {
    const length = segment.kind === 'text' ? segment.text.length : segment.shown.length
    const segmentStart = offset
    offset += length
    if (segment.kind === 'mention') {
      if (segmentStart >= snapped.start && offset <= snapped.end && length > 0) {
        covered.push(segment)
      }
      continue
    }
    const from = Math.max(snapped.start, segmentStart) - segmentStart
    const to = Math.min(snapped.end, offset) - segmentStart
    if (to > from) {
      covered.push({ kind: 'text', text: segment.text.slice(from, to) })
    }
  }
  return covered
}

/** Collapses the model selection to `caret`; `known` false when a known bug makes it unpredictable. */
export const setCaret = (model: EditorModel, caret: number, known: boolean): void => {
  model.selectionStart = caret
  model.selectionEnd = caret
  model.selectionKnown = known
}

/**
 * After paste or cut, which change the value without refreshing the queries:
 * the list must not be stale, unless it already was before the step (an
 * excluded known bug left it so), in which case it stays unchecked.
 */
export const afterUnrefreshedEdit = (model: EditorModel): SuggestionsCheck =>
  model.suggestionsCheck === 'unchecked' ? 'unchecked' : 'current'

/** After a step that refreshed the queries at the caret. */
export const refreshed = (model: EditorModel): void => {
  model.dismissed = false
  model.suggestionsCheck = model.selectionKnown ? 'exact' : 'unchecked'
}

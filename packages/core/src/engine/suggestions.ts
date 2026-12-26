import { findSubstring } from '../utils/getSubstringIndex'
import { kindOf } from '../utils/iterateMentionsMarkup'
import {
  resolveRange,
  toControl,
  type Control,
  type Projection,
  type RangeAt,
  type Stored,
} from './document'
import type {
  MentionChoice,
  MentionIdentifier,
  DisplayTransform,
  MentionPageCursor,
  NormalizedMentionDataPage,
  PreparedMentionChildConfig,
  QueryInfo,
  SuggestionDataItem,
} from '../types'

type Fields = Record<string, unknown>
type Rule<Extra extends Fields> = PreparedMentionChildConfig<Extra>
export interface Context<Extra extends Fields> {
  view: Projection
  config: readonly Rule<Extra>[]
  caret: Control
  inline: boolean
}
export interface Query extends QueryInfo {
  kind: string
  replace: RangeAt<Stored>
}
export type Request =
  | { type: 'first'; query: Query }
  | { type: 'page'; query: Query; cursor: MentionPageCursor }
type Phase =
  | { status: 'loading'; request: Request & { type: 'first' } }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; next: MentionPageCursor | null }
  | { status: 'paging'; request: Request & { type: 'page' } }
  | { status: 'page-failed'; error: unknown; cursor: MentionPageCursor }
export interface Session<Extra extends Fields> {
  query: Query
  items: SuggestionDataItem<Extra>[]
  phase: Phase
}
export interface RowKey {
  kind: string
  id: string | number
}
export interface Row<Extra extends Fields> {
  queryInfo: Query
  result: SuggestionDataItem<Extra>
  hint: InlineSuggestionDetails<Extra> | null
}
export type Suggestions<Extra extends Fields> = {
  context: Context<Extra>
  sessions: ReadonlyMap<string, Session<Extra>>
  visible: Row<Extra>[]
  // Null follows the first eligible result until the user navigates.
  focusIndex: number | null
} | null
export type Action<Extra extends Fields> =
  | { type: 'observe'; context: Context<Extra>; reason: 'edit' | 'move' | 'external' }
  | { type: 'close' }
  | { type: 'focus'; key: RowKey }
  | { type: 'more'; kind: string }
  | { type: 'resolved'; request: Request; page: NormalizedMentionDataPage<Extra> }
  | { type: 'failed'; request: Request; error: unknown }
interface Effect {
  type: 'start' | 'cancel'
  request: Request
}

export function contextAt<Extra extends Fields>(
  view: Projection,
  config: readonly Rule<Extra>[],
  caret: number,
  inline: boolean
): Context<Extra> {
  const point = caret as Control
  const location = resolveRange(view, { start: point, end: point }, 'selection')
  const inside =
    inline &&
    location !== null &&
    view.doc.occurrences.some(
      (item) =>
        item.editing === 'text' &&
        item.plain.start < location.plain.start &&
        location.plain.end < item.plain.end
    )
  return { view, config, caret: point, inline: inline && !inside }
}

function sameRule<Extra extends Fields>(left: Rule<Extra>, right: Rule<Extra>) {
  return (
    left.data === right.data &&
    left.debounceMs === right.debounceMs &&
    left.maxSuggestions === right.maxSuggestions &&
    left.appendSpaceOnAdd === right.appendSpaceOnAdd &&
    left.query.regex.source === right.query.regex.source &&
    left.query.regex.flags === right.query.regex.flags &&
    left.query.ignoreAccents === right.query.ignoreAccents &&
    left.definition?.kind === right.definition?.kind &&
    left.displayTransform === right.displayTransform &&
    left.definition?.serializer === right.definition?.serializer
  )
}
export function sameConfig<Extra extends Fields>(
  left: readonly Rule<Extra>[],
  right: readonly Rule<Extra>[]
): boolean {
  return (
    left === right ||
    (left.length === right.length && left.every((rule, index) => sameRule(rule, right[index])))
  )
}
export function matches<Extra extends Fields>(
  current: Context<Extra>,
  previous: Context<Extra>
): boolean {
  return (
    current.view.doc === previous.view.doc &&
    current.view.singleLine === previous.view.singleLine &&
    current.caret === previous.caret &&
    current.inline === previous.inline &&
    sameConfig(current.config, previous.config)
  )
}

export function readQueries<Extra extends Fields>({
  view,
  config,
  caret,
  inline,
}: Context<Extra>): Query[] {
  const { doc } = view
  const location = resolveRange(view, { start: caret, end: caret }, 'selection')
  if (!location) {
    return []
  }
  const point = location.plain.start
  let from = 0
  let inside
  for (const item of doc.occurrences) {
    if (item.plain.start > point) {
      break
    }
    if (item.editing === 'atomic') {
      if (item.plain.end > point) {
        if (item.plain.start < point) {
          return []
        }
        break
      }
      from = toControl(view, item.plain.end)
    } else if (item.plain.start < point && point < item.plain.end) {
      inside = item
    }
  }
  const prefix = view.text.slice(from, caret)
  const result: Query[] = []
  for (const [childIndex, rule] of config.entries()) {
    const match = rule.query.regex.exec(prefix)
    const indices = match?.indices?.at(1)
    const query = match?.at(2)
    if (
      !match ||
      !indices ||
      query === undefined ||
      match.index + match[0].length !== prefix.length
    ) {
      continue
    }
    const start = (from + indices[0]) as Control
    const end = (from + indices[1]) as Control
    if (start === end || end > caret || (inline && end !== caret)) {
      continue
    }
    const extent = resolveRange(view, { start, end }, 'query')
    if (!extent) {
      continue
    }
    // A rule that cannot determine eligibility cannot start a session.
    // Isolate the extension from the edit and from sibling rules.
    try {
      if (rule.serializer.canStart?.(doc.value, extent.stored.start) === false) {
        continue
      }
    } catch {
      continue
    }
    const kind = kindOf(rule)
    const replace =
      inside?.kind === kind && inside.stored.start === extent.stored.start && end === caret
        ? inside.stored
        : extent.stored
    result.push({
      kind,
      childIndex,
      query,
      querySequenceStart: start,
      querySequenceEnd: end,
      replace,
    })
  }
  return result
}
export function pending(phase?: Phase) {
  return phase && 'request' in phase ? phase.request : null
}
function unique<Extra extends Fields>(items: SuggestionDataItem<Extra>[]) {
  const ids = new Set<string | number>()
  return items.filter((item) => {
    if (ids.has(item.id)) {
      return false
    }
    ids.add(item.id)
    return true
  })
}

// Materialize once per change to the sessions. Navigation reuses these rows.
// A missing key is replaced immediately, so it cannot reclaim focus later.
function present<Extra extends Fields>(
  context: Context<Extra>,
  sessions: ReadonlyMap<string, Session<Extra>>,
  previous: Suggestions<Extra>
): Suggestions<Extra> {
  const visible: Row<Extra>[] = []
  const focused =
    previous && previous.focusIndex !== null ? previous.visible[previous.focusIndex] : undefined
  let focusIndex: number | null = null
  for (const { query, items } of sessions.values()) {
    const rule = context.config[query.childIndex]
    for (const result of items) {
      const hint = context.inline
        ? inlineDetails(
            query,
            result,
            rule.displayTransform,
            rule.appendSpaceOnAdd === true,
            rule.serializer,
            context.view.text,
            rule.query.ignoreAccents
          )
        : null
      if (context.inline && !hint) {
        continue
      }
      if (focused?.queryInfo.kind === query.kind && focused.result.id === result.id) {
        focusIndex = visible.length
      }
      visible.push({ queryInfo: query, result, hint })
    }
  }
  return {
    context,
    sessions,
    visible,
    focusIndex: focusIndex ?? (focused && visible.length > 0 ? 0 : null),
  }
}

export function transition<Extra extends Fields>(
  state: Suggestions<Extra>,
  action: Action<Extra>
): { next: Suggestions<Extra>; effects: Effect[] } {
  const effects: Effect[] = []
  const unchanged = { next: state, effects }
  if (action.type === 'close' || action.type === 'observe') {
    if (action.type === 'observe') {
      if (!state && action.reason === 'external') {
        return unchanged
      }
      if (state && matches(action.context, state.context)) {
        return unchanged
      }
    }
    const sessions = new Map<string, Session<Extra>>()
    if (action.type === 'observe') {
      const { context, reason } = action
      for (const query of readQueries(context)) {
        const { kind, childIndex } = query
        const old = state?.sessions.get(kind)
        const related =
          state !== null &&
          old !== undefined &&
          sameRule(context.config[childIndex], state.context.config[old.query.childIndex]) &&
          old.query.querySequenceStart === query.querySequenceStart
        const identical =
          related &&
          old.query.query === query.query &&
          old.query.querySequenceEnd === query.querySequenceEnd
        if (identical && old.phase.status === 'ready') {
          sessions.set(kind, { ...old, query })
          continue
        }
        if (
          identical &&
          old.query.childIndex === childIndex &&
          state.context.view.doc === context.view.doc &&
          state.context.caret === context.caret &&
          state.context.inline === context.inline
        ) {
          sessions.set(kind, old)
          continue
        }
        const request = { type: 'first' as const, query }
        sessions.set(kind, {
          query,
          items: related && (reason !== 'external' || identical) ? old.items : [],
          phase: { status: 'loading', request },
        })
        effects.push({ type: 'start', request })
      }
    }
    if (state) {
      for (const [kind, old] of state.sessions) {
        const request = pending(old.phase)
        if (request && sessions.get(kind) !== old) {
          effects.unshift({ type: 'cancel', request })
        }
      }
    }
    return {
      next:
        action.type === 'close' || sessions.size === 0
          ? null
          : present(action.context, sessions, state),
      effects,
    }
  }
  if (!state) {
    return unchanged
  }
  if (action.type === 'focus') {
    const focusIndex = state.visible.findIndex(
      (row) => row.queryInfo.kind === action.key.kind && row.result.id === action.key.id
    )
    return focusIndex === -1 || focusIndex === state.focusIndex
      ? unchanged
      : { next: { ...state, focusIndex }, effects }
  }
  const kind = action.type === 'more' ? action.kind : action.request.query.kind
  const session = state.sessions.get(kind)
  if (!session) {
    return unchanged
  }
  const { phase, query } = session
  let items = session.items
  let nextPhase: Phase
  if (action.type === 'more') {
    const cursor =
      phase.status === 'ready' ? phase.next : phase.status === 'page-failed' ? phase.cursor : null
    if (state.context.inline || cursor === null) {
      return unchanged
    }
    const request = { type: 'page' as const, query, cursor }
    effects.push({ type: 'start', request })
    nextPhase = { status: 'paging', request }
  } else {
    const { request } = action
    if (pending(phase) !== request) {
      return unchanged
    }
    if (action.type === 'failed') {
      if (request.type === 'first') {
        items = []
        nextPhase = { status: 'failed', error: action.error }
      } else {
        nextPhase = { status: 'page-failed', error: action.error, cursor: request.cursor }
      }
    } else {
      const { page } = action
      items = unique(request.type === 'first' ? page.items : [...items, ...page.items])
      nextPhase = { status: 'ready', next: page.hasMore ? page.nextCursor : null }
    }
  }
  const sessions = new Map([...state.sessions, [kind, { query, items, phase: nextPhase }] as const])
  return { next: present(state.context, sessions, state), effects }
}

/** What a pick reports: the suggestion with its display filled in, less the list's own field. */
export const choiceOf = <Extra extends Record<string, unknown>>(
  suggestion: SuggestionDataItem<Extra>
): MentionChoice<Extra> => {
  const data = getSuggestionData(suggestion)
  // A JavaScript provider can still return bare strings, which have no other fields. For
  // the rest, a generic hides that what is left is Extra less the names the list keeps.
  if (typeof suggestion === 'string') {
    return data as MentionChoice<Extra>
  }
  const { highlights: _highlights, ...fields }: Record<string, unknown> = suggestion
  return { ...fields, ...data } as MentionChoice<Extra>
}

export const getSuggestionData = <Extra extends Record<string, unknown>>(
  suggestion: SuggestionDataItem<Extra>
): {
  id: MentionIdentifier
  display: string
} => {
  if (typeof suggestion === 'string') {
    return { id: suggestion, display: suggestion }
  }

  return {
    id: suggestion.id,
    display: suggestion.display ?? String(suggestion.id),
  }
}

export function currentRow<Extra extends Fields>(
  context: Context<Extra>,
  state: Suggestions<Extra>,
  queryInfo: QueryInfo,
  item: SuggestionDataItem<Extra>
): Query | null {
  if (!state || !matches(context, state.context)) {
    return null
  }
  const row = state.context.inline
    ? state.visible[state.focusIndex ?? 0]
    : state.visible.find((entry) => entry.queryInfo === queryInfo && entry.result === item)
  return row?.queryInfo === queryInfo && row.result === item ? row.queryInfo : null
}

export interface InlineSuggestionDetails<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> {
  hiddenPrefix: string
  visibleText: string
  queryInfo: QueryInfo
  suggestion: SuggestionDataItem<Extra>
  announcement: string
}

export const getInlineSuggestionRemainder = (
  displayValue: string,
  queryInfo: QueryInfo,
  typed?: string,
  ignoreAccents = false
): string => {
  // Handles include the trigger. Labels (including transformed previews)
  // complete only the query, as they do for ordinary markup serializers.
  if (typed !== undefined) {
    const full = findSubstring(displayValue, typed, ignoreAccents)
    if (full?.start === 0) {
      return displayValue.slice(full.end)
    }
  }
  const prefix = findSubstring(displayValue, queryInfo.query, ignoreAccents)
  if (prefix?.start === 0) {
    return displayValue.slice(prefix.end)
  }
  return typed === undefined ? displayValue : ''
}

export function inlineDetails<Extra extends Fields>(
  queryInfo: QueryInfo,
  result: SuggestionDataItem<Extra>,
  transform: DisplayTransform,
  appendSpaceOnAdd: boolean,
  serializer?: Rule<Extra>['serializer'],
  text?: string,
  ignoreAccents = false
): InlineSuggestionDetails<Extra> | null {
  const choice = getSuggestionData(result)
  let displayValue: string
  let typed: string | undefined
  try {
    const preview = serializer?.preview?.(choice)
    displayValue = transform(choice.id, preview ?? choice.display)
    if (preview !== undefined) {
      typed = text?.slice(queryInfo.querySequenceStart, queryInfo.querySequenceEnd)
    }
  } catch {
    // A faulty preview invalidates one hint, never the provider's page.
    return null
  }

  if (appendSpaceOnAdd) {
    displayValue += ' '
  }

  const visibleText = getInlineSuggestionRemainder(displayValue, queryInfo, typed, ignoreAccents)
  if (!visibleText) {
    return null
  }

  const hiddenPrefixLength = displayValue.length - visibleText.length
  const hiddenPrefix = hiddenPrefixLength > 0 ? displayValue.slice(0, hiddenPrefixLength) : ''
  const announcement = displayValue.trimEnd()

  return {
    hiddenPrefix,
    visibleText,
    queryInfo,
    suggestion: result,
    announcement: announcement.length > 0 ? announcement : displayValue,
  }
}

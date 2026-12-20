import { accept, type EditResult } from './engine/edits'
import { useLayoutEffect, useRef, useState } from 'react'
import type React from 'react'
import {
  contextAt,
  matches,
  transition,
  type Request,
  type Action,
  type Suggestions,
  type Context,
} from './engine/suggestions'
import type { BoundFrame } from './engine/adapter'
import type { Projection } from './engine/document'
import type {
  MentionComponentProps,
  MentionsInputProps,
  PreparedMentionChildConfig,
  QueryInfo,
  SuggestionDataItem,
  SuggestionQueryStateMap,
  SuggestionsMap,
} from './types'
import type { MentionsInputStatePatch, SetMentionsInputState } from './MentionsInputState'
import {
  getDataProvider,
  getInlineSuggestionsForMentionChildren,
  getSuggestionsStatusContentForMentionChildren,
} from './MentionsInputSelectors'
import getSubstringIndex from './utils/getSubstringIndex'
import { useEventCallback } from './utils/useEventCallback'

type Fields = Record<string, unknown>
interface Args<Extra extends Fields> {
  owner: { frame: BoundFrame; committed: React.RefObject<BoundFrame | null>; rejected: boolean }
  props: MentionsInputProps<Extra>
  setState: SetMentionsInputState<Extra>
  mentionChildren: React.ReactElement<MentionComponentProps<Extra>>[]
  config: readonly PreparedMentionChildConfig<Extra>[]
}

function present<Extra extends Fields>(args: Args<Extra>, state: Suggestions<Extra>) {
  const { config, mentionChildren } = args
  const suggestions: SuggestionsMap<Extra> = {}
  const queryStates: SuggestionQueryStateMap<Extra> = {}
  const rows: { queryInfo: QueryInfo; result: SuggestionDataItem<Extra> }[] = []
  let isLoading = false
  if (state) {
    for (const { query, items, phase } of state.sessions.values()) {
      const { childIndex } = query
      const status =
        phase.status === 'failed' ? 'error' : phase.status === 'loading' ? 'loading' : 'success'
      queryStates[childIndex] = {
        queryInfo: query,
        results: items,
        status,
        error: 'error' in phase ? phase.error : undefined,
      }
      if ('request' in phase || config[childIndex].isLoading === true) {
        isLoading = true
      }
      if (items.length > 0) {
        suggestions[childIndex] = { queryInfo: query, results: items }
        for (const item of items) {
          rows.push({ queryInfo: query, result: item })
        }
      }
    }
  }
  const hints =
    state?.context.inline === true
      ? getInlineSuggestionsForMentionChildren(mentionChildren, suggestions)
      : []
  const visible =
    state?.context.inline === true
      ? hints.map((hint) => ({ queryInfo: hint.queryInfo, result: hint.suggestion }))
      : rows
  const key = state?.focus
  const focusIndex = key
    ? Math.max(
        0,
        visible.findIndex(
          ({ queryInfo, result }) =>
            result.id === key.id &&
            key.kind ===
              (config[queryInfo.childIndex].definition?.kind ??
                String(config[queryInfo.childIndex].trigger))
        )
      )
    : 0
  const inlineSuggestionDetails = hints.at(focusIndex) ?? null
  const suggestionsStatusContent = getSuggestionsStatusContentForMentionChildren(
    mentionChildren,
    suggestions,
    queryStates
  )
  const isOpened =
    state !== null && (rows.length > 0 || isLoading || suggestionsStatusContent.statusType !== null)
  return {
    suggestions,
    queryStates,
    visible,
    focusIndex,
    inlineSuggestionDetails,
    suggestionsStatusContent,
    isLoading,
    isOpened,
  }
}

export const useSuggestionsQuery = <Extra extends Fields>(args: Args<Extra>) => {
  const [sessions, setSessions] = useState<Suggestions<Extra>>(null)
  const live = useRef<Suggestions<Extra>>(null)
  const pending = useRef(new Map<Request, () => void>())
  const { config, props, owner } = args
  const projection = owner.frame.view
  const inline = props.suggestionsDisplay === 'inline'
  const observeFrame = (frame: BoundFrame | null) => {
    const range = frame?.selection
    return props.readOnly !== true &&
      props.disabled !== true &&
      frame &&
      range &&
      range.start === range.end
      ? contextAt(frame.view, config, range.start, inline)
      : null
  }
  const context = observeFrame(owner.frame)
  const valid =
    !owner.rejected && context && sessions && matches(context, sessions.context) ? sessions : null
  const presentation = present(args, valid)

  const dispatch = useEventCallback((action: Action<Extra>): void => {
    const { next, effects } = transition(live.current, action)
    if (next === live.current) {
      return
    }
    live.current = next
    setSessions(next)
    for (const { type, request } of effects) {
      if (type === 'cancel') {
        pending.current.get(request)?.()
        pending.current.delete(request)
      } else if (next) {
        launch(request, next.context)
      }
    }
  })
  const launch = useEventCallback((request: Request, source: Context<Extra>) => {
    const rule = source.config[request.query.childIndex]
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    pending.current.set(request, () => {
      clearTimeout(timer)
      controller.abort()
    })
    const run = async () => {
      try {
        const provider = getDataProvider<Extra>(rule.data, {
          ignoreAccents: rule.query.ignoreAccents,
          maxSuggestions: rule.maxSuggestions,
          signal,
          getSubstringIndex,
        })
        const page = await provider(
          request.query.query,
          request.type === 'page' ? { cursor: request.cursor, reason: 'page' } : undefined
        )
        if (!signal.aborted) {
          dispatch({ type: 'resolved', request, page })
        }
      } catch (error) {
        if (!signal.aborted) {
          dispatch({ type: 'failed', request, error })
        }
      } finally {
        pending.current.delete(request)
      }
    }
    const delay = request.type === 'first' ? (rule.debounceMs ?? 0) : 0
    if (delay > 0) {
      timer = setTimeout(() => {
        void run()
      }, delay)
    } else {
      void run()
    }
  })
  useLayoutEffect(() => {
    if (sessions && !valid && live.current === sessions) {
      const actual = observeFrame(owner.committed.current)
      dispatch(
        actual && !owner.rejected
          ? { type: 'observe', context: actual, reason: 'external' }
          : { type: 'close' }
      )
    }
  })
  useLayoutEffect(
    () => () => {
      live.current = null
      for (const cancel of pending.current.values()) {
        cancel()
      }
      pending.current.clear()
    },
    []
  )

  const updateMentionsQueries = useEventCallback(
    (view: Projection, caret: number, reason: 'edit' | 'move') => {
      if (props.disabled !== true && props.readOnly !== true) {
        dispatch({ type: 'observe', context: contextAt(view, config, caret, inline), reason })
      }
    }
  )
  const clearSuggestions = useEventCallback((patch?: MentionsInputStatePatch<Extra>) => {
    dispatch({ type: 'close' })
    if (patch) {
      args.setState(patch)
    }
  })
  const loadMoreSuggestions = useEventCallback(() => {
    if (valid && valid === live.current) {
      for (const kind of valid.sessions.keys()) {
        dispatch({ type: 'more', kind })
      }
    }
  })
  const focus = useEventCallback((index: number, scroll: boolean) => {
    const row = presentation.visible.at(index)
    if (!row || !valid || valid !== live.current) {
      return
    }
    const rule = config[row.queryInfo.childIndex]
    dispatch({
      type: 'focus',
      key: { kind: rule.definition?.kind ?? String(rule.trigger), id: row.result.id },
    })
    args.setState({ scrollFocusedIntoView: scroll })
  })
  const shiftFocus = useEventCallback((delta: number) => {
    const count = presentation.visible.length
    if (count > 0) {
      focus((count + presentation.focusIndex + delta) % count, true)
    }
  })
  const handleSuggestionsMouseEnter = useEventCallback((index: number) => focus(index, false))
  const getFocusedSuggestionEntry = useEventCallback(
    () => presentation.visible.at(presentation.focusIndex) ?? null
  )
  const getInlineSuggestionDetails = useEventCallback(() => presentation.inlineSuggestionDetails)
  const acceptRow = useEventCallback(
    (queryInfo: QueryInfo, item: SuggestionDataItem<Extra>, caret: number): EditResult<Extra> => {
      const hint = presentation.inlineSuggestionDetails
      if (
        !valid ||
        (valid.context.inline && (hint?.suggestion !== item || hint.queryInfo !== queryInfo))
      ) {
        return { type: 'rejected', reason: 'stale' }
      }
      return accept(contextAt(projection, config, caret, inline), live.current, {
        queryInfo,
        result: item,
      })
    }
  )
  return {
    ...presentation,
    active: valid !== null,
    acceptRow,
    updateMentionsQueries,
    clearSuggestions,
    loadMoreSuggestions,
    shiftFocus,
    handleSuggestionsMouseEnter,
    getFocusedSuggestionEntry,
    getInlineSuggestionDetails,
  }
}

import { accept, type EditResult } from './engine/edits'
import { useLayoutEffect, useRef, useState } from 'react'
import type React from 'react'
import {
  contextAt,
  matches,
  pending as pendingRequest,
  sameConfig,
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
  SuggestionQueryState,
} from './types'
import type { MentionsInputStatePatch, SetMentionsInputState } from './MentionsInputState'
import { getDataProvider, renderQueryStatus } from './MentionsInputSelectors'
import { useEventCallback } from './utils/useEventCallback'

type Fields = Record<string, unknown>
interface Args<Extra extends Fields> {
  composing: React.RefObject<boolean>
  owner: {
    frame: BoundFrame
    committed: React.RefObject<BoundFrame | null>
    rejected: boolean
    carriedRefresh: boolean
  }
  props: MentionsInputProps<Extra>
  setState: SetMentionsInputState
  mentionChildren: React.ReactElement<MentionComponentProps<Extra>>[]
  config: readonly PreparedMentionChildConfig<Extra>[]
}

// Status callbacks belong to the React adapter. The engine has already
// filtered, ordered and focused the rows, including eligible inline hints.
function renderStatus<Extra extends Fields>(
  args: Args<Extra>,
  state: Suggestions<Extra>,
  inline: boolean
) {
  let preferred: SuggestionQueryState<Extra> | null = null
  // The first query that is loading: its Mention says what shows that.
  let loading: QueryInfo | undefined
  if (state) {
    for (const { query, items, phase } of state.sessions.values()) {
      if ('request' in phase || args.config[query.childIndex].isLoading === true) {
        loading ??= query
      }
      if (!preferred && state.visible.length === 0 && items.length === 0) {
        preferred = {
          queryInfo: query,
          results: items,
          status:
            phase.status === 'failed'
              ? 'error'
              : phase.status === 'loading'
                ? 'loading'
                : 'success',
          error: 'error' in phase ? phase.error : undefined,
        }
      }
    }
  }
  const suggestionsStatusContent = renderQueryStatus(args.mentionChildren, preferred)
  const isLoading = loading !== undefined
  const isOpened =
    state !== null &&
    (state.visible.length > 0 || isLoading || suggestionsStatusContent.statusType !== null)
  return {
    isLoading,
    // Undefined, from the Mention or its function, is the indicator of the library's own.
    // Inline suggestions have no list to show one in.
    loadingContent:
      loading && !inline
        ? args.config[loading.childIndex].renderLoading?.(loading.query)
        : undefined,
    suggestionsStatusContent,
    isOpened,
  }
}

export const useSuggestionsQuery = <Extra extends Fields>(args: Args<Extra>) => {
  const [sessions, setSessions] = useState<Suggestions<Extra>>(null)
  // `undefined` marks that the unmount cleanup ran while sessions were open (e.g. Strict Mode
  // double-invocation during hydration), so the next layout commit re-observes or closes them.
  const live = useRef<Suggestions<Extra> | undefined>(null)
  const pending = useRef(new Map<Request, () => void>())
  const { config, props, owner } = args
  const projection = owner.frame.view
  const inline = props.suggestionsDisplay === 'inline'
  const canQuery = () =>
    props.readOnly !== true && props.disabled !== true && !args.composing.current
  const eligible = (view: Projection, caret: number) =>
    canQuery() ? contextAt(view, config, caret, inline) : null
  const observeFrame = (frame: BoundFrame | null) => {
    const range = frame?.selection
    return frame && range && range.start === range.end ? eligible(frame.view, range.start) : null
  }
  const context = observeFrame(owner.frame)
  const valid =
    !owner.rejected && context && sessions && matches(context, sessions.context) ? sessions : null
  // Keep the overlay mounted during the layout pass of a carried edit so the list
  // does not unmount and lose scroll state before the committed query refreshes it.
  // `valid` stays null so stale rows remain non-actionable during this render.
  const shown =
    valid ??
    (owner.carriedRefresh && sessions && canQuery() && sameConfig(config, sessions.context.config)
      ? sessions
      : null)
  const shownInline = (context ?? shown?.context)?.inline ?? inline
  const status = renderStatus(args, shown, shownInline)
  const visible = shown?.visible ?? []
  const focusIndex = shown?.focusIndex ?? 0
  const focused = visible.at(focusIndex)
  const inlineSuggestionDetails = focused?.hint ?? null

  const dispatch = useEventCallback((action: Action<Extra>): void => {
    const { next, effects } = transition(live.current ?? null, action)
    if (next === live.current) {
      return
    }
    live.current = next
    setSessions(next)
    for (const { type, request } of effects) {
      if (type === 'cancel') {
        pending.current.get(request)?.()
        pending.current.delete(request)
      } else {
        // A prior provider (or abort listener) may have reentered dispatch.
        const current = live.current
        if (
          current &&
          pendingRequest(current.sessions.get(request.query.kind)?.phase) === request
        ) {
          launch(request, current.context)
        }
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
    const detached = live.current === undefined
    if (
      (detached && sessions) ||
      (live.current === sessions && (owner.carriedRefresh || (sessions && !valid)))
    ) {
      const actual = observeFrame(owner.committed.current)
      dispatch(
        actual && !owner.rejected
          ? {
              type: 'observe',
              context: actual,
              reason: detached || owner.carriedRefresh ? 'edit' : 'external',
            }
          : { type: 'close' }
      )
    }
  })
  useLayoutEffect(
    () => () => {
      if (live.current) {
        live.current = undefined
      }
      for (const cancel of pending.current.values()) {
        cancel()
      }
      pending.current.clear()
    },
    []
  )

  const updateMentionsQueries = useEventCallback(
    (view: Projection, caret: number, reason: 'edit' | 'move') => {
      const next = eligible(view, caret)
      dispatch(next ? { type: 'observe', context: next, reason } : { type: 'close' })
    }
  )
  const clearSuggestions = useEventCallback((patch?: MentionsInputStatePatch) => {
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
    const row = visible.at(index)
    if (!row || !valid || valid !== live.current) {
      return
    }
    dispatch({ type: 'focus', key: { kind: row.queryInfo.kind, id: row.result.id } })
    args.setState({ scrollFocusedIntoView: scroll })
  })
  const shiftFocus = useEventCallback((delta: number) => {
    const count = visible.length
    if (count > 0) {
      focus((count + focusIndex + delta) % count, true)
    }
  })
  const handleSuggestionsMouseEnter = useEventCallback((index: number) => focus(index, false))
  const getFocusedSuggestionEntry = useEventCallback(() => focused ?? null)
  const getInlineSuggestionDetails = useEventCallback(() => inlineSuggestionDetails)
  const acceptRow = useEventCallback(
    (queryInfo: QueryInfo, item: SuggestionDataItem<Extra>, caret: number): EditResult<Extra> => {
      const current = eligible(projection, caret)
      if (!current || !valid) {
        return { type: 'rejected', reason: 'stale' }
      }
      // A hover can move focus between press and click. Validate the
      // actual row against the latest session, including the inline hint.
      return accept(current, live.current ?? null, {
        queryInfo,
        result: item,
      })
    }
  )
  return {
    ...status,
    visible,
    focusIndex,
    inlineSuggestionDetails,
    inline: shownInline,
    layoutKey: shown?.sessions ?? null,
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

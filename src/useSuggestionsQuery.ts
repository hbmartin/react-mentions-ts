import { useEffect, useRef } from 'react'
import type React from 'react'
import { DEFAULT_MENTION_PROPS } from './MentionDefaultProps'
import {
  deriveMentionValueSnapshot,
  findStoredAsShownMentionAround,
  getQueryCarets,
} from './MentionsInputDerived'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import {
  getDataProvider,
  getFocusedSuggestionEntryForMentionChildren,
  getInlineSuggestionDetailsForMentionChildren,
  getInlineSuggestionsForMentionChildren,
  getSuggestionData,
  getSuggestionQueryStateEntries,
  getSuggestionsStatusContentForMentionChildren,
} from './MentionsInputSelectors'
import type { InlineSuggestionDetails } from './MentionsInputSelectors'
import {
  applyErroredPageResult,
  applyErroredQueryResult,
  applyLoadingPageResult,
  applySuccessfulPageResult,
  applySuccessfulQueryResult,
  createClearedSuggestionsState,
  createLoadingQueryState,
  isAbortError,
} from './MentionsInputQueryState'
import type { MentionsInputStatePatch, SetMentionsInputState } from './MentionsInputState'
import type {
  MentionComponentProps,
  MentionPageCursor,
  MentionsInputProps,
  MentionsInputState,
  NormalizedMentionDataPage,
  PreparedMentionChildConfig,
  QueryInfo,
  SuggestionQueryState,
  SuggestionQueryStateMap,
  SuggestionsMap,
} from './types'
import {
  countSuggestions,
  getEndOfLastMention,
  getSubstringIndex,
  mapPlainTextIndices,
} from './utils'
import { toControlOffset } from './utils/controlText'
import { canSerializerStartAt } from './utils/serializerTraits'
import { useEventCallback } from './utils/useEventCallback'

interface ActiveSuggestionQuery<Extra extends Record<string, unknown>> {
  childIndex: number
  queryInfo: QueryInfo
  // The plain-text caret the query was read at.
  caret: number
  mentionChild: React.ReactElement<MentionComponentProps<Extra>>
  ignoreAccents: boolean
}

interface QueryReadOptions<Extra extends Record<string, unknown>> {
  // The value the plain text reads; the current one by default.
  value?: string
  // The only child to read.
  childIndex?: number
  // Whether a query read counts; one it doesn't is read on at the next caret.
  accepts?: (activeQuery: ActiveSuggestionQuery<Extra>) => boolean
}

// Where a caret in the plain text is in the value, and where the text a trigger reads up to it
// starts: after the last mention.
interface QueryReadPlace {
  caret: number
  position: number
  substringStart: number
}

// A string trigger's pattern matches text that ends in a line break only through a line break
// of its own.
const readsPastLineBreaks = <Extra extends Record<string, unknown>>(
  mentionChild: React.ReactElement<MentionComponentProps<Extra>>
): boolean => {
  const { trigger } = mentionChild.props
  return typeof trigger === 'string' ? /[\n\r]/.test(trigger) : trigger !== undefined
}

// The query a child's trigger reads at `place` in `plainTextValue`, or null where it reads
// none, or where its mention couldn't start.
const readChildQuery = <Extra extends Record<string, unknown>>(
  plainTextValue: string,
  value: string,
  place: QueryReadPlace,
  childIndex: number,
  childConfig: PreparedMentionChildConfig<Extra>,
  mentionChild: React.ReactElement<MentionComponentProps<Extra>>
): ActiveSuggestionQuery<Extra> | null => {
  const { caret, position, substringStart } = place
  const substring = plainTextValue.slice(substringStart, caret)
  const { regex, ignoreAccents } = childConfig.query
  const match = substring.match(regex)
  const replacementRange = match?.[1]
  const query = match?.[2]
  if (typeof replacementRange !== 'string' || typeof query !== 'string') {
    return null
  }

  const querySequenceStart = substringStart + substring.indexOf(replacementRange, match?.index ?? 0)
  // Since the last mention, plain text and value line up one to one. A pick where this
  // child's mention can't start (`#[Topic](42)@al` for plain text) wouldn't read back.
  const startInValue = position - (caret - querySequenceStart)
  if (!canSerializerStartAt(childConfig.serializer, value, startInValue)) {
    return null
  }
  return {
    childIndex,
    caret,
    queryInfo: {
      childIndex,
      query,
      querySequenceStart,
      querySequenceEnd: querySequenceStart + replacementRange.length,
    },
    mentionChild,
    ignoreAccents,
  }
}

interface UseSuggestionsQueryArgs<Extra extends Record<string, unknown>> {
  props: MentionsInputProps<Extra>
  state: MentionsInputState<Extra>
  stateRef: React.RefObject<MentionsInputState<Extra>>
  setState: SetMentionsInputState<Extra>
  mentionChildren: React.ReactElement<MentionComponentProps<Extra>>[]
  getMentionChildren: () => React.ReactElement<MentionComponentProps<Extra>>[]
  getCurrentConfig: () => PreparedConfig<Extra>
  isInlineAutocomplete: boolean
  // Whether the mounted control drops line breaks.
  isSingleLineControl: () => boolean
}

type PreparedConfig<Extra extends Record<string, unknown>> = ReadonlyArray<
  PreparedMentionChildConfig<Extra>
>

const getLoadingQueryStates = <Extra extends Record<string, unknown>>(
  activeQueries: ReadonlyArray<ActiveSuggestionQuery<Extra>>,
  nextSuggestions: SuggestionsMap<Extra>
): SuggestionQueryStateMap<Extra> =>
  activeQueries.reduce<SuggestionQueryStateMap<Extra>>((queryStates, activeQuery) => {
    const previousResults = Object.hasOwn(nextSuggestions, activeQuery.childIndex)
      ? nextSuggestions[activeQuery.childIndex].results
      : []
    queryStates[activeQuery.childIndex] = {
      ...createLoadingQueryState<Extra>(activeQuery.queryInfo, activeQuery.ignoreAccents),
      results: previousResults,
    }
    return queryStates
  }, {})

const getPreservedSuggestions = <Extra extends Record<string, unknown>>(
  activeQueries: ReadonlyArray<ActiveSuggestionQuery<Extra>>,
  currentSuggestions: SuggestionsMap<Extra>
): SuggestionsMap<Extra> =>
  activeQueries.reduce<SuggestionsMap<Extra>>((nextSuggestions, activeQuery) => {
    if (!Object.hasOwn(currentSuggestions, activeQuery.childIndex)) {
      return nextSuggestions
    }
    const previousSuggestion = currentSuggestions[activeQuery.childIndex]

    if (previousSuggestion.results.length === 0) {
      return nextSuggestions
    }

    nextSuggestions[activeQuery.childIndex] = {
      queryInfo: activeQuery.queryInfo,
      results: previousSuggestion.results,
    }

    return nextSuggestions
  }, {})

export const useSuggestionsQuery = <Extra extends Record<string, unknown>>(
  args: UseSuggestionsQueryArgs<Extra>
) => {
  const argsRef = useRef(args)
  argsRef.current = args

  const queryIdRef = useRef(0)
  // The plain-text caret each child's query was last read at, where its inline hint is read
  // again: one of several places an input shows as one caret.
  const queryCaretsRef = useRef(new Map<number, number>())
  const queryDebounceTimersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  const queryAbortControllersRef = useRef(new Map<number, AbortController>())
  const loadingPageChildrenRef = useRef(new Set<number>())

  const clearPendingSuggestionRequests = useEventCallback((): void => {
    for (const timeoutId of queryDebounceTimersRef.current.values()) {
      clearTimeout(timeoutId)
    }
    queryDebounceTimersRef.current.clear()

    for (const controller of queryAbortControllersRef.current.values()) {
      controller.abort()
    }
    queryAbortControllersRef.current.clear()
    loadingPageChildrenRef.current.clear()
  })

  const replaceSuggestions = useEventCallback(
    (
      computeNextState: (
        prevState: MentionsInputState<Extra>
      ) => Pick<MentionsInputState<Extra>, 'suggestions' | 'queryStates' | 'focusIndex'>
    ): void => {
      argsRef.current.setState((prevState) => computeNextState(prevState))
    }
  )

  // Each child's query read at the first of `carets` where it reads one `accepts` takes:
  // places in the plain text the control shows as one caret, in order, with only line breaks it
  // doesn't show between them. The value is mapped once for all of them, and where the last
  // mention ends is read again only where the value between two of them isn't the text shown,
  // as a mention there. A string trigger without a line break reads at the first only, as it
  // can't read past one.
  const getActiveSuggestionQueries = useEventCallback(
    (
      plainTextValue: string,
      carets: number | readonly number[],
      {
        value = argsRef.current.props.value ?? '',
        childIndex: onlyChild,
        accepts,
      }: QueryReadOptions<Extra> = {}
    ): ActiveSuggestionQuery<Extra>[] => {
      const mentionChildren = argsRef.current.getMentionChildren()
      const config = argsRef.current.getCurrentConfig()
      const caretList = [carets].flat()
      const positions = mapPlainTextIndices(
        value,
        config,
        caretList.map((caret) => ({ indexInPlainText: caret, inMarkupCorrection: 'NULL' }))
      )
      const found = new Map<number, ActiveSuggestionQuery<Extra>>()
      let previous: QueryReadPlace | undefined

      for (const [caretIndex, caret] of caretList.entries()) {
        const position = positions[caretIndex]
        if (position === null || position === undefined) {
          continue
        }
        const isFirst = previous === undefined
        const place: QueryReadPlace = {
          caret,
          position,
          substringStart:
            previous !== undefined &&
            value.slice(previous.position, position) === plainTextValue.slice(previous.caret, caret)
              ? previous.substringStart
              : getEndOfLastMention(value.slice(0, Math.max(0, position)), config),
        }
        previous = place

        let readsOn = false
        for (const [childIndex, childConfig] of config.entries()) {
          const mentionChild = mentionChildren[childIndex]
          if (
            found.has(childIndex) ||
            (onlyChild !== undefined && childIndex !== onlyChild) ||
            (!isFirst && !readsPastLineBreaks(mentionChild))
          ) {
            continue
          }
          const activeQuery = readChildQuery(
            plainTextValue,
            value,
            place,
            childIndex,
            childConfig,
            mentionChild
          )
          if (activeQuery !== null && (accepts?.(activeQuery) ?? true)) {
            found.set(childIndex, activeQuery)
          } else {
            readsOn ||= readsPastLineBreaks(mentionChild)
          }
        }
        if (!readsOn) {
          break
        }
      }

      const activeQueries = [...found.values()]
      activeQueries.sort((first, second) => first.childIndex - second.childIndex)
      return activeQueries
    }
  )

  const updateSuggestions = useEventCallback(
    async (
      queryId: number,
      childIndex: number,
      queryInfo: QueryInfo,
      results: NormalizedMentionDataPage<Extra> | Promise<NormalizedMentionDataPage<Extra>>,
      controller: AbortController
    ): Promise<void> => {
      if (queryId !== queryIdRef.current) {
        return
      }

      try {
        const page = await Promise.resolve(results)
        if (queryId !== queryIdRef.current || controller.signal.aborted) {
          return
        }

        if (queryAbortControllersRef.current.get(childIndex) === controller) {
          queryAbortControllersRef.current.delete(childIndex)
        }

        replaceSuggestions((prevState) =>
          applySuccessfulQueryResult(
            prevState.suggestions,
            prevState.queryStates,
            childIndex,
            queryInfo,
            page,
            prevState.focusIndex,
            argsRef.current.isInlineAutocomplete
          )
        )
      } catch (error) {
        if (queryAbortControllersRef.current.get(childIndex) === controller) {
          queryAbortControllersRef.current.delete(childIndex)
        }

        if (queryId !== queryIdRef.current || controller.signal.aborted || isAbortError(error)) {
          return
        }

        replaceSuggestions((prevState) =>
          applyErroredQueryResult(
            prevState.suggestions,
            prevState.queryStates,
            childIndex,
            queryInfo,
            error,
            prevState.focusIndex
          )
        )
      }
    }
  )

  const updatePageSuggestions = useEventCallback(
    async (
      queryId: number,
      childIndex: number,
      queryInfo: QueryInfo,
      results: NormalizedMentionDataPage<Extra> | Promise<NormalizedMentionDataPage<Extra>>,
      controller: AbortController
    ): Promise<void> => {
      const isStaleRequest = () => queryId !== queryIdRef.current || controller.signal.aborted

      try {
        if (isStaleRequest()) {
          return
        }

        const page = await Promise.resolve(results)
        if (isStaleRequest()) {
          return
        }

        replaceSuggestions((prevState) =>
          applySuccessfulPageResult(
            prevState.suggestions,
            prevState.queryStates,
            childIndex,
            queryInfo,
            page,
            prevState.focusIndex
          )
        )
      } catch (error) {
        if (isStaleRequest() || isAbortError(error)) {
          return
        }

        replaceSuggestions((prevState) =>
          applyErroredPageResult(
            prevState.suggestions,
            prevState.queryStates,
            childIndex,
            error,
            prevState.focusIndex
          )
        )
      } finally {
        if (queryAbortControllersRef.current.get(childIndex) === controller) {
          queryAbortControllersRef.current.delete(childIndex)
          loadingPageChildrenRef.current.delete(childIndex)
        }
      }
    }
  )

  const scheduleSuggestionQuery = useEventCallback(
    (
      queryId: number,
      childIndex: number,
      queryInfo: QueryInfo,
      mentionChild: React.ReactElement<MentionComponentProps<Extra>>,
      ignoreAccents: boolean
    ): void => {
      const debounceMs = mentionChild.props.debounceMs ?? DEFAULT_MENTION_PROPS.debounceMs
      const maxSuggestions =
        mentionChild.props.maxSuggestions ?? DEFAULT_MENTION_PROPS.maxSuggestions

      const pendingTimer = queryDebounceTimersRef.current.get(childIndex)
      if (pendingTimer !== undefined) {
        clearTimeout(pendingTimer)
        queryDebounceTimersRef.current.delete(childIndex)
      }

      const previousController = queryAbortControllersRef.current.get(childIndex)
      previousController?.abort()

      const controller = new AbortController()
      queryAbortControllersRef.current.set(childIndex, controller)

      const executeQuery = () => {
        queryDebounceTimersRef.current.delete(childIndex)

        const provideData = getDataProvider<Extra>(mentionChild.props.data, {
          ignoreAccents,
          maxSuggestions,
          signal: controller.signal,
          getSubstringIndex,
        })

        void updateSuggestions(
          queryId,
          childIndex,
          queryInfo,
          provideData(queryInfo.query),
          controller
        )
      }

      if (debounceMs > 0) {
        queryDebounceTimersRef.current.set(childIndex, setTimeout(executeQuery, debounceMs))
        return
      }

      executeQuery()
    }
  )

  const scheduleSuggestionPageQuery = useEventCallback(
    (
      queryId: number,
      childIndex: number,
      queryInfo: QueryInfo,
      mentionChild: React.ReactElement<MentionComponentProps<Extra>>,
      ignoreAccents: boolean,
      cursor: MentionPageCursor
    ): void => {
      if (loadingPageChildrenRef.current.has(childIndex)) {
        return
      }

      loadingPageChildrenRef.current.add(childIndex)

      const controller = new AbortController()
      queryAbortControllersRef.current.set(childIndex, controller)
      const maxSuggestions =
        mentionChild.props.maxSuggestions ?? DEFAULT_MENTION_PROPS.maxSuggestions

      replaceSuggestions((prevState) =>
        applyLoadingPageResult(
          prevState.suggestions,
          prevState.queryStates,
          childIndex,
          prevState.focusIndex
        )
      )

      const provideData = getDataProvider<Extra>(mentionChild.props.data, {
        ignoreAccents,
        maxSuggestions,
        signal: controller.signal,
        getSubstringIndex,
      })

      void updatePageSuggestions(
        queryId,
        childIndex,
        queryInfo,
        provideData(queryInfo.query, {
          cursor,
          reason: 'page',
        }),
        controller
      )
    }
  )

  // An inline hint completes a query only where its range ends at the caret the control shows.
  // Inside a mention stored as shown the list opens instead, which takes any: that is read at
  // the caret read, as the render the caret moved from may not show it there yet.
  const updateMentionsQueries = useEventCallback(
    (plainTextValue: string, carets: number | readonly number[], value?: string): void => {
      const singleLine = argsRef.current.isSingleLineControl()
      let snapshot: MentionValueSnapshot<Extra> | undefined
      const isListedOrAtCaret = ({ caret, queryInfo }: ActiveSuggestionQuery<Extra>): boolean =>
        toControlOffset(plainTextValue, queryInfo.querySequenceEnd, singleLine) ===
          toControlOffset(plainTextValue, caret, singleLine) ||
        findStoredAsShownMentionAround(
          (snapshot ??= deriveMentionValueSnapshot(
            value ?? argsRef.current.props.value ?? '',
            argsRef.current.getCurrentConfig()
          )),
          caret
        ) !== undefined
      const activeQueries = getActiveSuggestionQueries(plainTextValue, carets, {
        value,
        accepts:
          argsRef.current.props.suggestionsDisplay === 'inline' ? isListedOrAtCaret : undefined,
      })
      queryCaretsRef.current = new Map(
        activeQueries.map(({ childIndex, caret }) => [childIndex, caret])
      )
      const queryId = queryIdRef.current + 1
      queryIdRef.current = queryId
      clearPendingSuggestionRequests()

      if (activeQueries.length === 0) {
        replaceSuggestions(() => ({
          suggestions: {},
          queryStates: {},
          focusIndex: 0,
        }))
        return
      }

      replaceSuggestions((prevState) => {
        const suggestions = getPreservedSuggestions(activeQueries, prevState.suggestions)

        return {
          suggestions,
          queryStates: getLoadingQueryStates(activeQueries, suggestions),
          focusIndex: 0,
        }
      })

      for (const { childIndex, queryInfo, mentionChild, ignoreAccents } of activeQueries) {
        scheduleSuggestionQuery(queryId, childIndex, queryInfo, mentionChild, ignoreAccents)
      }
    }
  )

  const clearSuggestions = useEventCallback(
    (extraPatch: MentionsInputStatePatch<Extra> = {}): void => {
      queryIdRef.current += 1
      clearPendingSuggestionRequests()
      const clearedState = createClearedSuggestionsState<Extra>()
      argsRef.current.setState({
        suggestions: clearedState.suggestions,
        queryStates: clearedState.queryStates,
        focusIndex: clearedState.focusIndex,
        ...extraPatch,
      })
    }
  )

  const loadMoreSuggestions = useEventCallback((): void => {
    if (argsRef.current.isInlineAutocomplete) {
      return
    }

    const mentionChildren = argsRef.current.getMentionChildren()
    const queryId = queryIdRef.current

    for (const [childIndex, queryState] of getSuggestionQueryStateEntries(
      argsRef.current.stateRef.current.queryStates
    )) {
      const { pagination } = queryState

      if (queryState.status !== 'success' || pagination === undefined) {
        continue
      }

      if (!pagination.hasMore || pagination.isLoading || pagination.nextCursor === null) {
        continue
      }

      const mentionChild = mentionChildren.at(childIndex)
      if (mentionChild === undefined) {
        continue
      }

      scheduleSuggestionPageQuery(
        queryId,
        childIndex,
        queryState.queryInfo,
        mentionChild,
        queryState.ignoreAccents ?? false,
        pagination.nextCursor
      )
    }
  })

  // Inline, the focus moves among the hints the suggestions show. It moves from the one shown,
  // the first where the focus is past them, as after the display changed.
  const shiftFocus = useEventCallback((delta: number): void => {
    const { suggestions } = argsRef.current.stateRef.current
    const suggestionsCount = argsRef.current.isInlineAutocomplete
      ? getInlineSuggestionsForMentionChildren<Extra>(
          argsRef.current.getMentionChildren(),
          suggestions
        ).length
      : countSuggestions(suggestions)

    if (suggestionsCount === 0) {
      return
    }

    argsRef.current.setState((prevState) => ({
      focusIndex:
        (suggestionsCount +
          (prevState.focusIndex < suggestionsCount ? prevState.focusIndex : 0) +
          delta) %
        suggestionsCount,
      scrollFocusedIntoView: true,
    }))
  })

  const handleSuggestionsMouseEnter = useEventCallback((focusIndex: number): void => {
    argsRef.current.setState({
      focusIndex,
      scrollFocusedIntoView: false,
    })
  })

  const getInlineSuggestionDetails = useEventCallback((): InlineSuggestionDetails<Extra> | null =>
    argsRef.current.isInlineAutocomplete
      ? getInlineSuggestionDetailsForMentionChildren<Extra>(
          argsRef.current.getMentionChildren(),
          argsRef.current.stateRef.current.suggestions,
          argsRef.current.stateRef.current.focusIndex
        )
      : null
  )

  // The suggestion an inline hint shows, or else the focused one in the list.
  const getFocusedSuggestionEntry = useEventCallback(() => {
    const inlineSuggestion = getInlineSuggestionDetails()
    return inlineSuggestion === null
      ? getFocusedSuggestionEntryForMentionChildren<Extra>(
          argsRef.current.getMentionChildren(),
          argsRef.current.stateRef.current.suggestions,
          argsRef.current.stateRef.current.focusIndex
        )
      : { result: inlineSuggestion.suggestion, queryInfo: inlineSuggestion.queryInfo }
  })

  // The hint applies at a collapsed caret where its query ends, as the control shows it, while
  // the text still reads that query, the same range and text, at a place the caret shows:
  // where it was read, then any. A value changed since, also only in line breaks the control
  // doesn't show, may read another range, or none, there.
  const canApplyInlineSuggestion = useEventCallback(
    (snapshot: MentionValueSnapshot<Extra>): boolean => {
      if (!argsRef.current.isInlineAutocomplete) {
        return false
      }

      const inlineSuggestion = getInlineSuggestionDetails()
      if (!inlineSuggestion) {
        return false
      }

      const { selectionStart, selectionEnd } = argsRef.current.stateRef.current
      const { queryInfo } = inlineSuggestion
      const { plainText } = snapshot
      const singleLine = argsRef.current.isSingleLineControl()
      if (
        selectionStart === null ||
        selectionStart !== selectionEnd ||
        toControlOffset(plainText, queryInfo.querySequenceEnd, singleLine) !== selectionStart
      ) {
        return false
      }

      const carets = getQueryCarets(snapshot, selectionStart, singleLine)
      const readCaret = queryCaretsRef.current.get(queryInfo.childIndex)
      const readsHintAt = (places: readonly number[]): boolean =>
        getActiveSuggestionQueries(plainText, places, {
          childIndex: queryInfo.childIndex,
          accepts: ({ queryInfo: current }) =>
            current.querySequenceStart === queryInfo.querySequenceStart &&
            current.querySequenceEnd === queryInfo.querySequenceEnd &&
            current.query === queryInfo.query,
        }).length > 0
      return (
        (readCaret !== undefined && carets.includes(readCaret) && readsHintAt([readCaret])) ||
        readsHintAt(carets)
      )
    }
  )

  const getPreferredQueryState = useEventCallback((): SuggestionQueryState<Extra> | null => {
    const entries = getSuggestionQueryStateEntries(argsRef.current.stateRef.current.queryStates)
    return entries[0]?.[1] ?? null
  })

  const getSuggestionsStatusContent = useEventCallback(() =>
    getSuggestionsStatusContentForMentionChildren<Extra>(
      argsRef.current.getMentionChildren(),
      argsRef.current.stateRef.current.suggestions,
      argsRef.current.stateRef.current.queryStates
    )
  )

  const inlineSuggestionDetails = args.isInlineAutocomplete
    ? getInlineSuggestionDetailsForMentionChildren<Extra>(
        args.mentionChildren,
        args.state.suggestions,
        args.state.focusIndex
      )
    : null
  const suggestionsStatusContent = getSuggestionsStatusContentForMentionChildren<Extra>(
    args.mentionChildren,
    args.state.suggestions,
    args.state.queryStates
  )
  const isLoading =
    args.mentionChildren.some((child) => child.props.isLoading === true) ||
    getSuggestionQueryStateEntries(args.state.queryStates).some(
      ([, queryState]) =>
        queryState.status === 'loading' || queryState.pagination?.isLoading === true
    )
  const isOpened =
    typeof args.state.selectionStart === 'number' &&
    (countSuggestions(args.state.suggestions) !== 0 ||
      isLoading ||
      suggestionsStatusContent.statusType !== null)

  useEffect(() => clearPendingSuggestionRequests, [clearPendingSuggestionRequests])

  return {
    queryIdRef,
    queryDebounceTimersRef,
    queryAbortControllersRef,
    clearPendingSuggestionRequests,
    replaceSuggestions,
    getActiveSuggestionQueries,
    scheduleSuggestionQuery,
    updateSuggestions,
    updatePageSuggestions,
    updateMentionsQueries,
    clearSuggestions,
    loadMoreSuggestions,
    shiftFocus,
    handleSuggestionsMouseEnter,
    getFocusedSuggestionEntry,
    getSuggestionData,
    getInlineSuggestionDetails,
    inlineSuggestionDetails,
    canApplyInlineSuggestion,
    getPreferredQueryState,
    getSuggestionsStatusContent,
    suggestionsStatusContent,
    isLoading,
    isOpened,
  }
}

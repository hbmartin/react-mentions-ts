import { findSubstring } from './utils/getSubstringIndex'
import type { InlineSuggestionDetails } from './engine/suggestions'
export type { InlineSuggestionDetails } from './engine/suggestions'
import type React from 'react'
import { DEFAULT_MENTION_PROPS } from './MentionDefaultProps'
import type {
  MentionComponentProps,
  MentionDataItem,
  MentionDataPage,
  MentionDataProviderResult,
  MentionPageCursor,
  MentionSearchContext,
  MentionSearchReason,
  NormalizedMentionDataPage,
  SuggestionQueryState,
} from './types'
export interface SuggestionsStatusContent {
  statusContent: React.ReactNode
  statusType: 'empty' | 'error' | null
}

export const DEFAULT_EMPTY_SUGGESTIONS_MESSAGE = 'No suggestions found'
export const DEFAULT_ERROR_SUGGESTIONS_MESSAGE = 'Unable to load suggestions'
export const INLINE_AUTOCOMPLETE_FALLBACK_ANNOUNCEMENT = 'No inline suggestions available'
export const LOADING_SUGGESTIONS_MESSAGE = 'Loading suggestions'

const isMentionDataPage = <Extra extends Record<string, unknown>>(
  result: MentionDataProviderResult<Extra>
): result is MentionDataPage<Extra> => !Array.isArray(result)

export const normalizeMentionDataResult = <Extra extends Record<string, unknown>>(
  result: MentionDataProviderResult<Extra>,
  maxSuggestions?: number
): NormalizedMentionDataPage<Extra> => {
  if (!isMentionDataPage(result)) {
    return {
      items: maxSuggestions === undefined ? [...result] : result.slice(0, maxSuggestions),
      nextCursor: null,
      hasMore: false,
      paginated: false,
    }
  }

  const nextCursor = result.nextCursor ?? null

  return {
    items: [...result.items],
    nextCursor,
    hasMore: result.hasMore !== false && nextCursor !== null,
    paginated: true,
  }
}

export const renderQueryStatus = <Extra extends Record<string, unknown>>(
  mentionChildren: ReadonlyArray<React.ReactElement<MentionComponentProps<Extra>>>,
  preferredQueryState: SuggestionQueryState<Extra> | null
): SuggestionsStatusContent => {
  if (!preferredQueryState || preferredQueryState.status === 'loading') {
    return { statusContent: null, statusType: null }
  }

  const mentionChild = mentionChildren.at(preferredQueryState.queryInfo.childIndex)
  if (!mentionChild) {
    return { statusContent: null, statusType: null }
  }

  if (preferredQueryState.status === 'error') {
    const renderError = mentionChild.props.renderError ?? DEFAULT_MENTION_PROPS.renderError ?? null

    if (!renderError) {
      return {
        statusContent: DEFAULT_ERROR_SUGGESTIONS_MESSAGE,
        statusType: 'error',
      }
    }

    const statusContent = renderError(
      preferredQueryState.queryInfo.query,
      preferredQueryState.error
    )

    if (statusContent === null || statusContent === false) {
      return { statusContent: null, statusType: null }
    }

    return {
      statusContent:
        statusContent === undefined ? DEFAULT_ERROR_SUGGESTIONS_MESSAGE : statusContent,
      statusType: 'error',
    }
  }

  const renderEmpty = mentionChild.props.renderEmpty ?? DEFAULT_MENTION_PROPS.renderEmpty ?? null

  if (!renderEmpty) {
    return {
      statusContent: DEFAULT_EMPTY_SUGGESTIONS_MESSAGE,
      statusType: 'empty',
    }
  }

  const statusContent = renderEmpty(preferredQueryState.queryInfo.query)

  if (statusContent === null || statusContent === false) {
    return { statusContent: null, statusType: null }
  }

  return {
    statusContent: statusContent === undefined ? DEFAULT_EMPTY_SUGGESTIONS_MESSAGE : statusContent,
    statusType: 'empty',
  }
}

export const getInlineSuggestionAnnouncement = <Extra extends Record<string, unknown>>(
  inlineSuggestion: InlineSuggestionDetails<Extra> | null,
  statusContent: SuggestionsStatusContent,
  isLoading: boolean
): string => {
  if (inlineSuggestion) {
    return inlineSuggestion.announcement
  }

  // No hint yet is not the same as none to come.
  if (isLoading) {
    return LOADING_SUGGESTIONS_MESSAGE
  }

  if (statusContent.statusType !== null && typeof statusContent.statusContent === 'string') {
    return statusContent.statusContent
  }

  return INLINE_AUTOCOMPLETE_FALLBACK_ANNOUNCEMENT
}

export const getDataProvider = <Extra extends Record<string, unknown>>(
  data:
    | ReadonlyArray<MentionDataItem<Extra>>
    | ((
        query: string,
        context: MentionSearchContext
      ) => Promise<MentionDataProviderResult<Extra>> | MentionDataProviderResult<Extra>),
  options: {
    ignoreAccents: boolean
    maxSuggestions?: number
    signal: AbortSignal
    getSubstringIndex?: (
      string: string,
      substring: string,
      ignoreAccents: boolean,
      caseInsensitive: boolean
    ) => number
  }
): ((
  query: string,
  request?: { cursor?: MentionPageCursor | null; reason?: MentionSearchReason }
) => Promise<NormalizedMentionDataPage<Extra>>) => {
  const { ignoreAccents, maxSuggestions, signal, getSubstringIndex } = options

  if (Array.isArray(data)) {
    const items = data as ReadonlyArray<MentionDataItem<Extra>>

    return (query: string) => {
      return Promise.resolve().then(() => {
        const results: MentionDataItem<Extra>[] = []

        for (const item of items) {
          if (signal.aborted) {
            return normalizeMentionDataResult<Extra>([], maxSuggestions)
          }

          const match = findSubstring(
            item.display ?? String(item.id),
            query,
            ignoreAccents,
            true,
            getSubstringIndex
          )
          if (!match) {
            continue
          }

          results.push({
            ...item,
            highlights: [match],
          })

          if (maxSuggestions !== undefined && results.length >= maxSuggestions) {
            break
          }
        }

        return normalizeMentionDataResult<Extra>(results, maxSuggestions)
      })
    }
  }

  return async (query: string, request = {}) => {
    const isSignalAborted = () => signal.aborted

    if (isSignalAborted()) {
      return normalizeMentionDataResult<Extra>([], maxSuggestions)
    }

    const provider = data as (
      query: string,
      context: MentionSearchContext
    ) => Promise<MentionDataProviderResult<Extra>> | MentionDataProviderResult<Extra>
    const result = await Promise.resolve(
      provider(query, {
        signal,
        cursor: request.cursor ?? null,
        reason: request.reason ?? 'query',
      })
    )

    if (isSignalAborted()) {
      return normalizeMentionDataResult<Extra>([], maxSuggestions)
    }

    return normalizeMentionDataResult(result, maxSuggestions)
  }
}

import { Mention } from './index'
import {
  choiceOf,
  getSuggestionData,
  inlineDetails,
  getInlineSuggestionRemainder,
} from './engine/suggestions'
import {
  DEFAULT_EMPTY_SUGGESTIONS_MESSAGE,
  DEFAULT_ERROR_SUGGESTIONS_MESSAGE,
  INLINE_AUTOCOMPLETE_FALLBACK_ANNOUNCEMENT,
  getDataProvider,
  getInlineSuggestionAnnouncement,
  renderQueryStatus,
  normalizeMentionDataResult,
} from './MentionsInputSelectors'
const suggestions = {
  0: {
    queryInfo: {
      childIndex: 0,
      query: 'Al',
      querySequenceStart: 0,
      querySequenceEnd: 3,
    },
    results: [{ id: 'alice', display: 'Alice' }],
  },
}

describe('MentionsInputSelectors', () => {
  it('normalizes legacy suggestion data', () => {
    // @ts-expect-error Legacy JavaScript providers can still return bare strings.
    expect(getSuggestionData('alice')).toEqual({
      id: 'alice',
      display: 'alice',
    })
    // @ts-expect-error The same strings, as a pick reports them.
    expect(choiceOf('alice')).toEqual({ id: 'alice', display: 'alice' })
  })

  it('reports a pick as the item, with a display and without the match ranges', () => {
    const item = { id: 7, team: 'core', highlights: [{ start: 0, end: 1 }] }
    expect(choiceOf(item)).toEqual({ id: 7, display: '7', team: 'core' })
    expect(choiceOf({ ...item, display: 'Ada' })).toEqual({ id: 7, display: 'Ada', team: 'core' })
    expect(item).toHaveProperty('highlights')
  })

  it('copies the fields a picked item holds itself, and none that it inherits', () => {
    class Person {
      readonly id = 7
      readonly display = 'Ada'
      get team() {
        return 'core'
      }
    }
    expect(choiceOf<{ team: string }>(new Person())).toEqual({ id: 7, display: 'Ada' })
  })

  it('computes inline suggestion remainders and details', () => {
    expect(getInlineSuggestionRemainder('Alice', { ...suggestions[0].queryInfo, query: '' })).toBe(
      'Alice'
    )
    expect(getInlineSuggestionRemainder('Alice', suggestions[0].queryInfo)).toBe('ice')
    expect(
      getInlineSuggestionRemainder('Alice', { ...suggestions[0].queryInfo, query: 'zz' })
    ).toBe('Alice')

    const { queryInfo, results } = suggestions[0]
    expect(inlineDetails(queryInfo, results[0], () => 'Alice', true)).toMatchObject({
      visibleText: 'ice ',
      hiddenPrefix: 'Al',
      announcement: 'Alice',
    })
    expect(inlineDetails(queryInfo, results[0], () => 'Al', false)).toBeNull()
    expect(inlineDetails(queryInfo, results[0], () => '', true)?.announcement).toBe(' ')
  })

  const children = [
    <Mention key="default" data={[]} />,
    <Mention
      key="undefined"
      data={[]}
      renderEmpty={() => undefined}
      renderError={() => undefined}
    />,
    <Mention
      key="custom"
      data={[]}
      renderEmpty={() => 'Nothing here'}
      renderError={() => 'Broken'}
    />,
    <Mention key="hidden" data={[]} renderEmpty={() => false} renderError={() => null} />,
  ]
  it.each([
    [0, DEFAULT_EMPTY_SUGGESTIONS_MESSAGE, DEFAULT_ERROR_SUGGESTIONS_MESSAGE],
    [1, DEFAULT_EMPTY_SUGGESTIONS_MESSAGE, DEFAULT_ERROR_SUGGESTIONS_MESSAGE],
    [2, 'Nothing here', 'Broken'],
    [3, null, null],
    [99, null, null],
  ] as const)(
    'presents empty, error and loading states for child %i',
    (childIndex, empty, error) => {
      const entry = { results: [], queryInfo: { ...suggestions[0].queryInfo, childIndex } }
      expect(renderQueryStatus(children, { ...entry, status: 'success' })).toEqual({
        statusContent: empty,
        statusType: empty === null ? null : 'empty',
      })
      expect(
        renderQueryStatus(children, { ...entry, status: 'error', error: new Error('boom') })
      ).toEqual({ statusContent: error, statusType: error === null ? null : 'error' })
      expect(renderQueryStatus(children, { ...entry, status: 'loading' })).toEqual({
        statusContent: null,
        statusType: null,
      })
    }
  )

  it('prefers inline announcements, then string status text, then the fallback announcement', () => {
    expect(
      getInlineSuggestionAnnouncement(
        {
          announcement: 'Alice',
          hiddenPrefix: 'Al',
          queryInfo: suggestions[0].queryInfo,
          suggestion: suggestions[0].results[0],
          visibleText: 'ice',
        },
        { statusContent: 'ignored', statusType: 'empty' },
        false
      )
    ).toBe('Alice')

    expect(
      getInlineSuggestionAnnouncement(
        null,
        { statusContent: 'Nothing here', statusType: 'empty' },
        false
      )
    ).toBe('Nothing here')

    expect(
      getInlineSuggestionAnnouncement(
        null,
        { statusContent: <span>Nothing here</span>, statusType: 'empty' },
        false
      )
    ).toBe(INLINE_AUTOCOMPLETE_FALLBACK_ANNOUNCEMENT)
  })

  it('says that suggestions are loading while a request is pending and no hint shows', () => {
    const none = { statusContent: null, statusType: null }
    const hint = {
      announcement: 'Alice',
      hiddenPrefix: 'Al',
      queryInfo: suggestions[0].queryInfo,
      suggestion: suggestions[0].results[0],
      visibleText: 'ice',
    }

    // A hint that stays while its list is refreshed is still what there is to accept.
    expect(getInlineSuggestionAnnouncement(hint, none, true)).toBe('Alice')
    expect(getInlineSuggestionAnnouncement(null, none, true)).toBe('Loading suggestions')
    // What the last answer was is no longer what the next one will be.
    expect(
      getInlineSuggestionAnnouncement(
        null,
        { statusContent: 'Nothing here', statusType: 'empty' },
        true
      )
    ).toBe('Loading suggestions')
    expect(getInlineSuggestionAnnouncement(null, none, false)).toBe(
      INLINE_AUTOCOMPLETE_FALLBACK_ANNOUNCEMENT
    )
  })

  it('preserves empty display strings when filtering static suggestion data', async () => {
    const provider = getDataProvider([{ id: '123', display: '' }, { id: '123' }], {
      ignoreAccents: false,
      signal: new AbortController().signal,
      getSubstringIndex: (value: string, query: string) => value.indexOf(query),
      maxSuggestions: undefined,
    })

    await expect(provider('1')).resolves.toEqual({
      items: [
        {
          id: '123',
          highlights: [{ start: 0, end: 1 }],
        },
      ],
      nextCursor: null,
      hasMore: false,
      paginated: false,
    })
  })

  it('rejects instead of throwing synchronously when static data filtering fails', async () => {
    const provider = getDataProvider([{ id: '123', display: 'Alpha' }], {
      ignoreAccents: false,
      signal: new AbortController().signal,
      getSubstringIndex: () => {
        throw new Error('boom')
      },
      maxSuggestions: undefined,
    })

    await expect(provider('a')).rejects.toThrow('boom')
  })

  it('stops static filtering when the signal is already aborted and applies maxSuggestions', async () => {
    const controller = new AbortController()
    controller.abort()

    const abortedProvider = getDataProvider(
      [
        { id: 'alice', display: 'Alice' },
        { id: 'adam', display: 'Adam' },
      ],
      {
        ignoreAccents: false,
        signal: controller.signal,
        getSubstringIndex: (value: string, query: string) => value.indexOf(query),
        maxSuggestions: 1,
      }
    )

    await expect(abortedProvider('a')).resolves.toEqual({
      items: [],
      nextCursor: null,
      hasMore: false,
      paginated: false,
    })

    const limitedProvider = getDataProvider(
      [
        { id: 'alice', display: 'Alice' },
        { id: 'adam', display: 'Adam' },
      ],
      {
        ignoreAccents: false,
        signal: new AbortController().signal,
        getSubstringIndex: (value: string, query: string) => value.indexOf(query),
        maxSuggestions: 1,
      }
    )

    await expect(limitedProvider('A')).resolves.toMatchObject({
      items: [{ id: 'alice', display: 'Alice', highlights: [{ start: 0, end: 1 }] }],
    })
  })

  it('passes signals through async providers and limits the returned suggestions', async () => {
    const asyncData = vi.fn(async (_query: string, context: { signal: AbortSignal }) => [
      { id: 'alice', display: 'Alice', signalMatches: context.signal.aborted },
      { id: 'adam', display: 'Adam', signalMatches: context.signal.aborted },
    ])

    const controller = new AbortController()
    const provider = getDataProvider(asyncData, {
      ignoreAccents: true,
      signal: controller.signal,
      getSubstringIndex: () => 0,
      maxSuggestions: 1,
    })

    await expect(provider('a')).resolves.toEqual({
      items: [
        {
          id: 'alice',
          display: 'Alice',
          signalMatches: false,
        },
      ],
      nextCursor: null,
      hasMore: false,
      paginated: false,
    })
    expect(asyncData).toHaveBeenCalledWith('a', {
      signal: controller.signal,
      cursor: null,
      reason: 'query',
    })
  })

  it('does not invoke async providers when the signal is already aborted', async () => {
    const asyncData = vi.fn(() => [{ id: 'alice', display: 'Alice' }])
    const controller = new AbortController()
    controller.abort()

    const provider = getDataProvider(asyncData, {
      ignoreAccents: false,
      signal: controller.signal,
      getSubstringIndex: () => 0,
    })

    await expect(provider('a')).resolves.toEqual({
      items: [],
      nextCursor: null,
      hasMore: false,
      paginated: false,
    })
    expect(asyncData).not.toHaveBeenCalled()
  })

  it('drops async provider results when the signal aborts before resolution', async () => {
    let resolveProvider: (value: Array<{ id: string; display: string }>) => void = () => undefined
    const asyncData = vi.fn(
      () =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          resolveProvider = resolve
        })
    )
    const controller = new AbortController()
    const provider = getDataProvider(asyncData, {
      ignoreAccents: false,
      signal: controller.signal,
      getSubstringIndex: () => 0,
    })

    const result = provider('a')
    controller.abort()
    resolveProvider([{ id: 'alice', display: 'Alice' }])

    await expect(result).resolves.toEqual({
      items: [],
      nextCursor: null,
      hasMore: false,
      paginated: false,
    })
    expect(asyncData).toHaveBeenCalledTimes(1)
  })

  it('normalizes paginated provider results without applying maxSuggestions', () => {
    expect(
      normalizeMentionDataResult(
        {
          items: [
            { id: 'alice', display: 'Alice' },
            { id: 'adam', display: 'Adam' },
          ],
          nextCursor: 'cursor-2',
        },
        1
      )
    ).toEqual({
      items: [
        { id: 'alice', display: 'Alice' },
        { id: 'adam', display: 'Adam' },
      ],
      nextCursor: 'cursor-2',
      hasMore: true,
      paginated: true,
    })
  })

  it('passes cursor and reason through async providers', async () => {
    const asyncData = vi.fn(async () => ({
      items: [{ id: 'alice', display: 'Alice' }],
      nextCursor: null,
    }))
    const controller = new AbortController()
    const provider = getDataProvider(asyncData, {
      ignoreAccents: false,
      signal: controller.signal,
      getSubstringIndex: () => 0,
    })

    await expect(provider('a', { cursor: 'next-page', reason: 'page' })).resolves.toEqual({
      items: [{ id: 'alice', display: 'Alice' }],
      nextCursor: null,
      hasMore: false,
      paginated: true,
    })
    expect(asyncData).toHaveBeenCalledWith('a', {
      signal: controller.signal,
      cursor: 'next-page',
      reason: 'page',
    })
  })
})

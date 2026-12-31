import createMarkupSerializer from './createMarkupSerializer'
import iterateMentionsMarkup from './iterateMentionsMarkup'

const makeStubSerializer = (
  matches: Array<{ markup: string; index: number; id: string; display?: string | null }>
) => ({
  insert: () => {
    throw new Error('insert should not be called in this test')
  },
  findAll: () => matches,
})

describe('#iterateMentionsMarkup', () => {
  const userMarkup = '@[__display__](user:__id__)'
  const emailMarkup = '@[__display__](email:__id__)'
  const defaultDisplayTransform = (id: string | number, display?: string | null) =>
    display ?? String(id)
  const config = [
    {
      markup: userMarkup,
      displayTransform: defaultDisplayTransform,
      data: [],
      serializer: createMarkupSerializer(userMarkup),
    },
    {
      markup: emailMarkup,
      displayTransform: defaultDisplayTransform,
      data: [],
      serializer: createMarkupSerializer(emailMarkup),
    },
  ]

  const value =
    "Hi @[John Doe](user:johndoe), \n\nlet's add @[joe@smoe.com](email:joe@smoe.com) to this conversation..."
  const plainText = "Hi John Doe, \n\nlet's add joe@smoe.com to this conversation..."

  const displayTransform = (id: string | number) => `<--${id}-->`
  const plainTextDisplayTransform =
    "Hi <--johndoe-->, \n\nlet's add <--joe@smoe.com--> to this conversation..."

  it('prioritizes longer markup when patterns overlap', () => {
    const overlappingConfig = [
      {
        markup: '@[__display__]',
        displayTransform: defaultDisplayTransform,
        data: [],
        serializer: createMarkupSerializer('@[__display__]'),
      },
      {
        markup: '@[__display__](__id__)',
        displayTransform: defaultDisplayTransform,
        data: [],
        serializer: createMarkupSerializer('@[__display__](__id__)'),
      },
    ]

    const overlappingValue = 'Hello @[Ada](user:ada)'
    const markupIteratee = vi.fn()

    iterateMentionsMarkup(overlappingValue, overlappingConfig, markupIteratee)

    const matchedStrings = markupIteratee.mock.calls.map((call) => call[0])
    expect(matchedStrings).toContain('@[Ada](user:ada)')
    const shorterIndex = matchedStrings.indexOf('@[Ada]')
    if (shorterIndex !== -1) {
      // eslint-disable-next-line vitest/no-conditional-expect
      expect(matchedStrings.indexOf('@[Ada](user:ada)')).toBeLessThan(shorterIndex)
    }
    expect(markupIteratee).toHaveBeenCalledTimes(1)
    expect(markupIteratee.mock.calls[0][0]).toBe('@[Ada](user:ada)')
  })

  it('skips overlapping shorter markup without blocking later occurrences of the same text', () => {
    const overlappingConfig = [
      {
        markup: '@[__display__](user:__id__)',
        displayTransform: defaultDisplayTransform,
        data: [],
        serializer: createMarkupSerializer('@[__display__](user:__id__)'),
      },
      {
        markup: '@[__display__]',
        displayTransform: defaultDisplayTransform,
        data: [],
        serializer: createMarkupSerializer('@[__display__]'),
      },
    ]

    const overlappingValue = '@[Ada](user:ada) and @[Ada]'
    const markupIteratee = vi.fn()

    iterateMentionsMarkup(overlappingValue, overlappingConfig, markupIteratee)

    expect(markupIteratee).toHaveBeenCalledTimes(2)
    expect(markupIteratee.mock.calls[0]?.[0]).toBe('@[Ada](user:ada)')
    expect(markupIteratee.mock.calls[1]?.[0]).toBe('@[Ada]')
    expect(markupIteratee.mock.calls[1]?.[1]).toBe(overlappingValue.lastIndexOf('@[Ada]'))
  })

  it('falls back to child index when competing matches share length and start', () => {
    const configWithEqualLength = [
      {
        markup: 'not-used-0',
        displayTransform: defaultDisplayTransform,
        data: [],
        serializer: makeStubSerializer([
          { markup: 'mention', index: 0, id: 'first', display: 'first' },
        ]),
      },
      {
        markup: 'not-used-1',
        displayTransform: defaultDisplayTransform,
        data: [],
        serializer: makeStubSerializer([
          { markup: 'mention', index: 0, id: 'second', display: 'second' },
        ]),
      },
    ]

    const markupIteratee = vi.fn()
    iterateMentionsMarkup('mention', configWithEqualLength, markupIteratee)

    expect(markupIteratee.mock.calls).toHaveLength(1)
    expect(markupIteratee.mock.calls[0]?.[3]).toBe('first')
  })

  it('should call the `markupIteratee` for every markup occurrence', () => {
    const markupIteratee = vi.fn()
    iterateMentionsMarkup(value, config, markupIteratee)

    expect(markupIteratee.mock.calls.length).toEqual(2)
    expect(markupIteratee).toHaveBeenCalledWith(
      '@[John Doe](user:johndoe)',
      value.indexOf('@[John Doe](user:johndoe)'),
      plainText.indexOf('John Doe'),
      'johndoe',
      'John Doe',
      0,
      0
    )
    expect(markupIteratee).toHaveBeenCalledWith(
      '@[joe@smoe.com](email:joe@smoe.com)',
      value.indexOf('@[joe@smoe.com](email:joe@smoe.com)'),
      plainText.indexOf('joe@smoe.com'),
      'joe@smoe.com',
      'joe@smoe.com',
      1,
      value.indexOf('@[John Doe](user:johndoe)') + '@[John Doe](user:johndoe)'.length
    )
  })

  it('should call the `markupIteratee` with the correct plain text indices when a display transform is used', () => {
    const markupIteratee = vi.fn()
    const inBrackets = (_id: string | number, display?: string | null) => `[${display}]`
    iterateMentionsMarkup(
      value,
      config.map((c) => ({ ...c, displayTransform: inBrackets })),
      markupIteratee
    )
    const plainTextWithDisplayTransform =
      "Hi [John Doe], \n\nlet's add [joe@smoe.com] to this conversation..."

    expect(markupIteratee.mock.calls.length).toEqual(2)
    expect(markupIteratee).toHaveBeenCalledWith(
      '@[John Doe](user:johndoe)',
      value.indexOf('@[John Doe](user:johndoe)'),
      plainTextWithDisplayTransform.indexOf('[John Doe]'),
      'johndoe',
      '[John Doe]',
      0,
      0
    )
    expect(markupIteratee).toHaveBeenCalledWith(
      '@[joe@smoe.com](email:joe@smoe.com)',
      value.indexOf('@[joe@smoe.com](email:joe@smoe.com)'),
      plainTextWithDisplayTransform.indexOf('[joe@smoe.com]'),
      'joe@smoe.com',
      '[joe@smoe.com]',
      1,
      value.indexOf('@[John Doe](user:johndoe)') + '@[John Doe](user:johndoe)'.length
    )
  })

  it('should call the `textIteratee` for all plain text sub string between markups', () => {
    const textIteratee = vi.fn()
    iterateMentionsMarkup(value, config, () => {}, textIteratee)

    expect(textIteratee.mock.calls.length).toEqual(3)
    expect(textIteratee).toHaveBeenCalledWith('Hi ', 0, 0)
    expect(textIteratee).toHaveBeenCalledWith(
      ", \n\nlet's add ",
      value.indexOf(", \n\nlet's add "),
      plainText.indexOf(", \n\nlet's add ")
    )
    expect(textIteratee).toHaveBeenCalledWith(
      ' to this conversation...',
      value.indexOf(' to this conversation...'),
      plainText.indexOf(' to this conversation...')
    )
  })

  it('should call the `markupIteratee` for every markup occurrence with display transform', () => {
    const markupIteratee = vi.fn()
    iterateMentionsMarkup(
      value,
      config.map((c) => ({ ...c, displayTransform })),
      markupIteratee
    )

    expect(markupIteratee.mock.calls.length).toEqual(2)
    expect(markupIteratee).toHaveBeenCalledWith(
      '@[John Doe](user:johndoe)',
      value.indexOf('@[John Doe](user:johndoe)'),
      plainTextDisplayTransform.indexOf('<--johndoe-->'),
      'johndoe',
      '<--johndoe-->',
      0,
      0
    )
    expect(markupIteratee).toHaveBeenCalledWith(
      '@[joe@smoe.com](email:joe@smoe.com)',
      value.indexOf('@[joe@smoe.com](email:joe@smoe.com)'),
      plainTextDisplayTransform.indexOf('<--joe@smoe.com-->'),
      'joe@smoe.com',
      '<--joe@smoe.com-->',
      1,
      value.indexOf('@[John Doe](user:johndoe)') + '@[John Doe](user:johndoe)'.length
    )
  })

  it('should call the `textIteratee` for all plain text sub string between markups with display transform', () => {
    const textIteratee = vi.fn()
    iterateMentionsMarkup(
      value,
      config.map((c) => ({ ...c, displayTransform })),
      () => {},
      textIteratee
    )

    expect(textIteratee.mock.calls.length).toEqual(3)
    expect(textIteratee).toHaveBeenCalledWith('Hi ', 0, 0)
    expect(textIteratee).toHaveBeenCalledWith(
      ", \n\nlet's add ",
      value.indexOf(", \n\nlet's add "),
      plainTextDisplayTransform.indexOf(", \n\nlet's add ")
    )
    expect(textIteratee).toHaveBeenCalledWith(
      ' to this conversation...',
      value.indexOf(' to this conversation...'),
      plainTextDisplayTransform.indexOf(' to this conversation...')
    )
  })
})

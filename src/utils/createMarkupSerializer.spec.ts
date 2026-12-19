import createMarkupSerializer from './createMarkupSerializer'
import { getSerializerTemplate } from './serializerTraits'

describe('createMarkupSerializer', () => {
  it('inserts markup using the provided template', () => {
    const serializer = createMarkupSerializer('@[__display__](__id__)')

    expect(serializer.insert({ id: '123', display: 'Ada' }).markup).toBe('@[Ada](123)')
  })

  it('finds mentions and returns ids with displays', () => {
    const serializer = createMarkupSerializer('@[__display__](__id__)')
    const value = 'Hi @[Ada Lovelace](1) and @[Alan Turing](2)!'

    const matches = serializer.findAll(value)

    expect(matches).toEqual([
      {
        markup: '@[Ada Lovelace](1)',
        index: 3,
        id: '1',
        display: 'Ada Lovelace',
      },
      {
        markup: '@[Alan Turing](2)',
        index: 26,
        id: '2',
        display: 'Alan Turing',
      },
    ])
  })

  it('supports markups that only include an id placeholder', () => {
    const serializer = createMarkupSerializer('[__id__]')
    const value = 'Files [abc] loaded [xyz]'

    const matches = serializer.findAll(value)

    expect(matches).toEqual([
      {
        markup: '[abc]',
        index: 6,
        id: 'abc',
        display: null,
      },
      {
        markup: '[xyz]',
        index: 19,
        id: 'xyz',
        display: null,
      },
    ])
  })

  it('supports legacy duplicate-trigger serializer markup without returning duplicates', () => {
    const serializer = createMarkupSerializer('@[__display__](__id__)|0')
    const value = 'Hi @[Ada](1|0) and @[Ada](1)|0'

    expect(serializer.findAll(value)).toEqual([
      {
        markup: '@[Ada](1|0)',
        index: 3,
        id: '1',
        display: 'Ada',
      },
      {
        markup: '@[Ada](1)|0',
        index: 19,
        id: '1',
        display: 'Ada',
      },
    ])
  })

  it('treats duplicate suffixes as literal markup when no id placeholder exists', () => {
    const serializer = createMarkupSerializer('[[__display__]]|0')

    expect(serializer.findAll('[[Ada]]|0')).toEqual([
      {
        markup: '[[Ada]]|0',
        index: 0,
        id: 'Ada',
        display: 'Ada',
      },
    ])
  })

  it('sorts overlapping matches by index and longer markup first', () => {
    const serializer = createMarkupSerializer('@[__display__](__id__)|0')
    const value = '@[Ada](1|0)|0'

    expect(serializer.findAll(value)).toEqual([
      {
        markup: '@[Ada](1|0)|0',
        index: 0,
        id: '1|0',
        display: 'Ada',
      },
      {
        markup: '@[Ada](1|0)',
        index: 0,
        id: '1',
        display: 'Ada',
      },
    ])
  })

  describe('placeholders at the end of the markup', () => {
    // Before 6.1 a trailing placeholder built `[^]+?`, which stopped after one character
    // (one UTF-16 unit, so half of an emoji). Each row is a case from that report.
    it.each([
      ['@__id__', 'hi @alice and @bob_2', ['alice', 'bob_2']],
      [':__id__', 'Hello :wave and :smile', ['wave', 'smile']],
      [':__id__', ':👨‍👩‍👧', []],
      // A markup serializer has no notion of word boundaries; plain-text storage needs
      // createPlainTextSerializer, which skips addresses like this one.
      ['@__id__', 'mail bob@example.com today', ['example']],
      // Combining marks belong to the word they follow.
      ['@__id__', 'hi @नीरा', ['नीरा']],
      ['@__id__', 'hi @cafe\u0301 ok', ['cafe\u0301']],
    ])('%s finds %j in %j', (markup, value, expected) => {
      expect(
        createMarkupSerializer(markup)
          .findAll(value)
          .map((match) => match.id)
      ).toEqual(expected)
    })

    it('round-trips an id through insert and findAll', () => {
      const serializer = createMarkupSerializer(':__id__')
      const value = `say ${serializer.insert({ id: 'wave', display: 'Wave' }).markup} back`

      expect(serializer.findAll(value)).toEqual([
        { markup: ':wave', index: 4, id: 'wave', display: null },
      ])
    })

    it('stops a non-trailing placeholder at the whole character after it', () => {
      const serializer = createMarkupSerializer('__id__👋')

      expect(serializer.findAll('hi alice👋 there').map((match) => match.id)).toEqual(['hi alice'])
    })
  })

  describe('custom placeholder patterns', () => {
    it('matches ids against idPattern', () => {
      const serializer = createMarkupSerializer(':__id__', { idPattern: /[a-z0-9+-]+/ })

      expect(serializer.findAll('nice :+1 and :thumbs-up').map((match) => match.id)).toEqual([
        '+1',
        'thumbs-up',
      ])
    })

    it('matches displays against displayPattern', () => {
      const serializer = createMarkupSerializer('@__display__', { displayPattern: /[A-Z][a-z]+/ })

      expect(serializer.findAll('hi @Ada and @bob').map((match) => match.display)).toEqual(['Ada'])
    })

    it('keeps group positions when patterns use non-capturing groups', () => {
      const serializer = createMarkupSerializer('@[__display__](__id__)', {
        idPattern: /(?:user|team):\d+/,
      })

      expect(serializer.findAll('@[Ada](user:1) @[Ops](x:2)')).toEqual([
        { markup: '@[Ada](user:1)', index: 0, id: 'user:1', display: 'Ada' },
      ])
    })

    it('rejects a pattern with capturing groups', () => {
      expect(() => createMarkupSerializer('@__id__', { idPattern: /(\w+)/ })).toThrow(
        /idPattern must not contain capturing groups/
      )
      expect(() =>
        createMarkupSerializer('@__display__', { displayPattern: /(?<name>\w+)/ })
      ).toThrow(/displayPattern must not contain capturing groups/)
    })

    it('rejects flags it cannot honour', () => {
      expect(() => createMarkupSerializer('@__id__', { idPattern: /[a-z]+/i })).toThrow(/flags/)
    })

    it.each([/\w*/, /(?:)/, /a?/])('rejects %s, which matches an empty string', (idPattern) => {
      expect(() => createMarkupSerializer('@[__id__]', { idPattern })).toThrow(
        /idPattern must not match an empty string/
      )
    })

    it('returns when a pattern matches nothing at some positions', () => {
      // `(?=a)` passes the empty-string check but matches zero characters inside a value.
      const serializer = createMarkupSerializer('__id__', { idPattern: /(?=a)/ })

      expect(serializer.findAll('')).toEqual([])
      expect(serializer.findAll('banana')).toEqual([])
    })

    it('reads the legacy id|n form with idPattern', () => {
      const serializer = createMarkupSerializer('@[__display__](__id__)|0', {
        idPattern: /[0-9]+/,
      })

      expect(serializer.findAll('@[Ada](12|0) @[Bob](abc|0)')).toEqual([
        { markup: '@[Ada](12|0)', index: 0, id: '12', display: 'Ada' },
      ])
    })

    it('does not treat a placeholder name inside a pattern as a placeholder', () => {
      const serializer = createMarkupSerializer('@[__display__](__id__)', {
        displayPattern: /__id__|[A-Z][a-z]+/,
      })

      expect(serializer.findAll('@[__id__](1) @[Ada](2)')).toEqual([
        { markup: '@[__id__](1)', index: 0, id: '1', display: '__id__' },
        { markup: '@[Ada](2)', index: 13, id: '2', display: 'Ada' },
      ])
    })

    it('puts its patterns in its id and keeps its template readable', () => {
      const plain = createMarkupSerializer('@[__display__](__id__)')
      const digits = createMarkupSerializer('@[__display__](__id__)', { idPattern: /[0-9]+/ })
      const letters = createMarkupSerializer('@[__display__](__id__)', { idPattern: /[a-z]+/ })
      const displays = createMarkupSerializer('@[__display__](__id__)', {
        displayPattern: /[0-9]+/,
      })
      const serializers = [plain, digits, letters, displays]

      expect(plain.id).toBe('@[__display__](__id__)')
      expect(new Set(serializers.map(({ id }) => id)).size).toBe(4)
      // A wrapped serializer keeps both: the id, and the template carried with it.
      expect(
        [...serializers, { ...digits, insert: digits.insert }].map((serializer) =>
          getSerializerTemplate(serializer)
        )
      ).toEqual(Array.from({ length: 5 }, () => '@[__display__](__id__)'))
    })

    it("gives no template another serializer's id", () => {
      const patterned = createMarkupSerializer('@__id__', { idPattern: /a/ })
      const lookalike = createMarkupSerializer(patterned.id)
      const bracketed = createMarkupSerializer('["markup",__id__]')

      expect(lookalike.id).not.toBe(patterned.id)
      expect(getSerializerTemplate(lookalike)).toBe(patterned.id)
      expect(getSerializerTemplate(bracketed)).toBe('["markup",__id__]')
      expect(bracketed.findAll('["markup",x]')).toEqual([
        { markup: '["markup",x]', index: 0, id: 'x', display: null },
      ])
    })

    it('finds no mention where a pattern captures nothing', () => {
      expect(createMarkupSerializer('@__id__', { idPattern: /(?=\.)/ }).findAll('@.')).toEqual([])
      expect(createMarkupSerializer('@[__id__]', { idPattern: /(?=\])/ }).findAll('@[]')).toEqual(
        []
      )
      expect(
        createMarkupSerializer('@[__display__](__id__)', { displayPattern: /(?=\])/ }).findAll(
          '@[](1)'
        )
      ).toEqual([])
    })
  })

  it('treats whitespace and punctuation in markup literally', () => {
    const serializer = createMarkupSerializer('#{__id__}, ok')

    expect(serializer.findAll('see #{42}, ok').map((match) => match.id)).toEqual(['42'])
  })
})

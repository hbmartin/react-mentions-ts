import createMarkupSerializer from './createMarkupSerializer'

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

  describe('a display that holds its opening and closing characters', () => {
    const people = createMarkupSerializer('@[__display__](__id__)')
    const topics = createMarkupSerializer('#[__display__](__id__)')
    // What each value reads as: the kind, where it starts, the display and the id.
    const read = (value: string): string[] =>
      [
        ...people.findAll(value).map((match) => ({ ...match, kind: '@' })),
        ...topics.findAll(value).map((match) => ({ ...match, kind: '#' })),
      ].map(({ kind, index, display, id }) => `${kind}${index.toString()} ${String(display)} ${id}`)

    it.each([
      ['Price [USD]', 'price'],
      ['items[0]', 'id'],
      ['[x]', '1'],
      ['[]', '1'],
      ['a [b] c [d]', '1'],
      ['Rate (%)', 'rate'],
      ['Line\n[break\nhere]', 'id'],
      // A display may hold the opening text, in a pair or before one.
      ['a @[b] c', '1'],
      ['a@[b] c', '1'],
      // As before: with no `]`, a display holds any number of `[`.
      ['a [b [c', '1'],
    ])('reads %j back from what insert writes', (display, id) => {
      const { markup } = people.insert({ id, display })

      expect(people.findAll(markup)).toEqual([{ markup, index: 0, id, display }])
      expect(people.findAll(`Hi ${markup}, and ${markup}!`).map((match) => match.display)).toEqual([
        display,
        display,
      ])
    })

    it.each([
      // `](` ends a display wherever it stands, after a pair too.
      ['a](b', '1', ['@0 a b](1']],
      ['a [b](c', '1', ['@0 a [b c](1']],
      ['a [b] c](d', '1', ['@0 a [b] c d](1']],
      // A `]` closes a `[` of the display.
      ['a] b', '1', []],
      [']', '1', []],
      ['x]', '1', []],
      [']x', '1', []],
      ['a [b] c] d', '1', []],
      // Pairs are one level deep, and a display with pairs leaves no `[` open.
      ['[[x]]', '1', []],
      ['a [b [c]', '1', []],
      ['a [b] [c', '1', []],
    ])('does not read %j back', (display, id, expected) => {
      expect(read(people.insert({ id, display }).markup)).toEqual(expected)
    })

    it.each([
      // A stray opening text, closed or not, leaves the mentions after it as they were.
      ['@[x] see @[Bob](2)', ['@9 Bob 2']],
      ['@[x] @[y] @[Bob](2)', ['@10 Bob 2']],
      ['#[x] @[Bob](2)', ['@5 Bob 2']],
      ['@[a] #[T](1)', ['#5 T 1']],
      ['@[a] #[T [u](1)', ['#5 T [u 1']],
      ['@[x [y] @[Bob](2) [z]](9)', ['@8 Bob 2']],
      ['@[A](1)@[B [x]](2)', ['@0 A 1', '@7 B [x] 2']],
      // It takes in no mention whose display holds pairs: that mention's own `[` would stay open.
      ['@[x] @[Price [USD]](price)', ['@5 Price [USD] price']],
      ['#[x] @[Price [USD]](price)', ['@5 Price [USD] price']],
      ['@[note] #[Ops [West]](ops)', ['#8 Ops [West] ops']],
      ['@[note #[Ops [West]](ops)', ['#7 Ops [West] ops']],
      ['@[note [x] #[Ops [West]](ops)', ['#11 Ops [West] ops']],
      // A `]` that closes nothing ends no display and is part of none.
      ['@[a] b](id)', []],
      ['@[note] #[Ops] West](ops)', []],
      ['@[a] b](x @[C](1)', ['@10 C 1']],
      // As before: without a `]` of its own, a stray opening text takes in the next mention.
      ['@[x see @[Bob](2)', ['@0 x see @[Bob 2']],
      ['@[a@[b](1)', ['@0 a@[b 1']],
      ['@[a[b](1)', ['@0 a[b 1']],
      ['@[a](b](c)', ['@0 a b](c']],
      // And an id runs to the first `)`, through a mention that starts later.
      ['@[a](x @[C](1)', ['@0 a x @[C](1']],
      ['@[a [b] c](x @[C](1)', ['@0 a [b] c x @[C](1']],
      ['@[](1)', []],
    ])('reads %j as %j', (value, expected) => {
      expect(read(value)).toEqual(expected)
    })

    it('takes in no mention of a template that ends its display the same way', () => {
      const person = createMarkupSerializer('@[__display__](user:__id__)')
      const email = createMarkupSerializer('[__display__](email:__id__)')
      const mention = '@[John Doe](user:johndoe)'

      // A stray `[Draft [USD] ` before a person, and what ends an email after.
      for (const value of [
        `[Draft [USD] ${mention}](email:joe@smoe.com)`,
        `[Draft [USD] see ${mention} and [more]](email:joe@smoe.com)`,
      ]) {
        expect(email.findAll(value)).toEqual([])
        expect(person.findAll(value)).toEqual([
          { markup: mention, index: value.indexOf(mention), id: 'johndoe', display: 'John Doe' },
        ])
      }
      // And in reverse: a stray `@[Draft [USD] ` before an email, and what ends a person after.
      const emailMention = '[joe@smoe.com](email:joe@smoe.com)'
      const reverseValue = `@[Draft [USD] ${emailMention}](user:johndoe)`
      expect(person.findAll(reverseValue)).toEqual([])
      expect(email.findAll(reverseValue)).toEqual([
        {
          markup: emailMention,
          index: reverseValue.indexOf(emailMention),
          id: 'joe@smoe.com',
          display: 'joe@smoe.com',
        },
      ])
      expect(email.findAll('[Fees [USD]](email:fees@smoe.com)')).toMatchObject([
        { index: 0, id: 'fees@smoe.com', display: 'Fees [USD]' },
      ])
      // So a pair is followed by no `(`, even where more than `](` ends the display.
      expect(email.findAll(email.insert({ id: 'a@b.co', display: 'f[x](y)' }).markup)).toEqual([])
    })

    it('reads pairs in templates with doubled closing characters or space-prefixed separators', () => {
      const doubled = createMarkupSerializer('[[__display__]](email:__id__)')
      expect(doubled.findAll('[[Price [USD]]](email:fees@smoe.com)')).toEqual([
        {
          markup: '[[Price [USD]]](email:fees@smoe.com)',
          index: 0,
          id: 'fees@smoe.com',
          display: 'Price [USD]',
        },
      ])
      expect(doubled.findAll('[[items[0]]](email:fees@smoe.com)')).toMatchObject([
        { index: 0, id: 'fees@smoe.com', display: 'items[0]' },
      ])
      // Doubled delimiters still refuse unpaired brackets and a pair followed by `(` from another template.
      expect(doubled.findAll('[[a] b]](email:fees@smoe.com)')).toEqual([])
      expect(doubled.findAll('[[a [b]] c]](email:fees@smoe.com)')).toEqual([])
      expect(
        doubled.findAll('[[Draft [USD] @[John Doe](user:johndoe)]](email:joe@smoe.com)')
      ).toEqual([])

      const doubledBoth = createMarkupSerializer('[[__display__]][[__id__]]')
      expect(doubledBoth.findAll('[[Price [USD]]][[price]]')).toMatchObject([
        { index: 0, id: 'price', display: 'Price [USD]' },
      ])

      const braces = createMarkupSerializer('{{__display__}}(__id__)')
      expect(braces.findAll('{{Price {USD}}}(price)')).toMatchObject([
        { index: 0, id: 'price', display: 'Price {USD}' },
      ])

      const spacedEmail = createMarkupSerializer('[__display__] (email:__id__)')
      expect(spacedEmail.findAll('[Fees [USD] net] (email:fees@smoe.com)')).toMatchObject([
        { index: 0, id: 'fees@smoe.com', display: 'Fees [USD] net' },
      ])
      expect(
        spacedEmail.findAll('[Draft [USD] @[John Doe] (user:johndoe)] (email:joe@smoe.com)')
      ).toEqual([])
      // A spaced template also takes in no unspaced sibling mention.
      expect(
        spacedEmail.findAll('Note: [Draft [USD] @[John Doe](user:johndoe)] (email:joe@smoe.com)')
      ).toEqual([])

      const repeatedCloseDelimited = createMarkupSerializer('[[__display__]]__id__!')
      expect(repeatedCloseDelimited.findAll('[[Price [USD] net]]price!')).toMatchObject([
        { index: 0, id: 'price', display: 'Price [USD] net' },
      ])

      const repeatedCloseWord = createMarkupSerializer('[[__display__]]__id__')
      expect(repeatedCloseWord.findAll('[[Price [USD]]]price')).toMatchObject([
        { index: 0, id: 'price', display: 'Price [USD]' },
      ])

      const arrow = createMarkupSerializer('[__display__] -> __id__')
      expect(arrow.findAll('[a [b] c] -> 1')).toMatchObject([
        { index: 0, id: '1', display: 'a [b] c' },
      ])

      const spaceOnly = createMarkupSerializer('[__display__] __id__')
      expect(spaceOnly.findAll('[Price [USD]] 1')).toMatchObject([
        { index: 0, id: '1', display: 'Price [USD]' },
      ])
    })

    it.each([
      ['[[__display__]]__id__', '[[a [b] c]]1', 'a [b] c', '1'],
      ['[[__display__]]__id__', '[[Price [USD]]]price', 'Price [USD]', 'price'],
      ['[[__display__]]__id__!', '[[a [b] c]]1!', 'a [b] c', '1'],
      ['[[__display__]]__id__!', '[[Price [USD]]]price!', 'Price [USD]', 'price'],
      ['{{__display__}}__id__', '{{Price {USD}}}price', 'Price {USD}', 'price'],
      ['((__id__))__display__', '((f(x)))Ada', 'Ada', 'f(x)'],
      // As before: a name with no pair ends at the first two closing characters.
      ['[[__display__]]__id__!', '[[Price [USD]]price!', 'Price [USD', 'price'],
    ])(
      'reads pairs in %s, where only closing characters end the text',
      (markup, value, display, id) => {
        expect(createMarkupSerializer(markup).findAll(value)).toEqual([
          { markup: value, index: 0, id, display },
        ])
      }
    )

    // The limits README names. A template knows nothing of the others an input holds.
    it.each([
      ['[__display__](email:__id__)', '[Draft [USD] @[Ada] (user:1)](email:2)'],
      ['[__display__] email:__id__;', '[Draft [USD] @[Ada] user:1;] email:2;'],
      ['[[__display__]](__id__)', '[[see #[news]]](x)'],
    ])(
      '%s takes in a mention of another form, unless its displayPattern has no brackets',
      (markup, value) => {
        expect(createMarkupSerializer(markup).findAll(value)).toMatchObject([
          { index: 0, markup: value },
        ])
        expect(
          createMarkupSerializer(markup, { displayPattern: /[^[\]]+/ }).findAll(value)
        ).toEqual([])
      }
    )

    it('reads a template with a suffix, and its legacy form, the same way', () => {
      const serializer = createMarkupSerializer('@[__display__](__id__)|0')

      expect(serializer.findAll('@[Price [USD]](a)|0 @[Price [USD]](b|0)')).toEqual([
        { markup: '@[Price [USD]](a)|0', index: 0, id: 'a', display: 'Price [USD]' },
        { markup: '@[Price [USD]](b|0)', index: 20, id: 'b', display: 'Price [USD]' },
      ])
    })

    it('leaves a displayPattern in charge of what a display holds', () => {
      const serializer = createMarkupSerializer('@[__display__](__id__)', {
        displayPattern: /[^\]]+/,
      })

      expect(serializer.findAll('@[Price [USD]](price) @[Ada](1)')).toEqual([
        { markup: '@[Ada](1)', index: 22, id: '1', display: 'Ada' },
      ])
    })

    it.each([
      ['closed stray opening texts', '@[x] '.repeat(40_000)],
      ['closed stray opening texts of two kinds', '#[x] @[y] '.repeat(20_000)],
      ['closing characters', `@[${']'.repeat(200_000)}`],
      ['closed pairs', `@[${'[x]'.repeat(66_000)}`],
      ['opening characters', `@[]${'['.repeat(200_000)}`],
      ['a pair left open again and again', `@[] [${'a'.repeat(50)}`.repeat(4000)],
      ['displays with a pair that nothing ends', '@[a [b] '.repeat(25_000)],
      ['pairs after each opening text', '@[[x]y[z] '.repeat(20_000)],
      ['a pair and a closing character before what ends a display', '@[[x]]](y '.repeat(20_000)],
    ])('reads 200 kB of %s in time that grows with the text', (_name, value) => {
      const start = performance.now()

      expect(people.findAll(value)).toEqual([])
      // About 2 ms on a laptop. A read that started over at each opening text took seconds.
      expect(performance.now() - start).toBeLessThan(500)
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
      expect(() => createMarkupSerializer('@__id__', { idPattern: /[a-z]+/i })).toThrow(
        String.raw`idPattern must not use the i, m, s or v flags (got /[a-z]+/i); spell the variants out in the pattern instead.`
      )
      expect(() =>
        createMarkupSerializer('@[__display__](__id__)', { displayPattern: /.+?/s })
      ).toThrow(
        String.raw`displayPattern must not use the i, m, s or v flags (got /.+?/s); spell the variants out in the pattern instead, such as [\s\S] for a . that matches line breaks.`
      )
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

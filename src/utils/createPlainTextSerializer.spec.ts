import createPlainTextSerializer from './createPlainTextSerializer'
import { canSerializerStartAt } from './serializerTraits'

const ids = (value: string, serializer = createPlainTextSerializer('@')) =>
  serializer.findAll(value).map((match) => match.id)

describe('createPlainTextSerializer', () => {
  const usernames = createPlainTextSerializer('@', { idPattern: /[A-Za-z0-9_]{1,25}/ })

  it('stores a mention as the trigger and the id, exactly as shown', () => {
    expect(usernames.insert({ id: 'alice', display: 'Alice' }).markup).toBe('@alice')
    expect(usernames.insert({ id: 42, display: 'Answer' }).markup).toBe('@42')
  })

  it('reports the whole mention as its display', () => {
    expect(usernames.findAll('thanks @alice')).toEqual([
      { markup: '@alice', index: 7, id: 'alice', display: '@alice' },
    ])
  })

  it.each([
    ['thanks @alice, see you', ['alice']],
    ['ping @alice', ['alice']],
    ['ping @alice\nnext line', ['alice']],
    ['hi @alice and @bob_2', ['alice', 'bob_2']],
    ['@alice at the start', ['alice']],
    ['(@alice)', ['alice']],
    ['"@alice"', ['alice']],
    ['“@alice”', ['alice']],
  ])('finds the mentions in %j', (value, expected) => {
    expect(ids(value, usernames)).toEqual(expected)
  })

  it.each([
    ['mail bob@example.com today'],
    ['mail bob+@example.com today'],
    ['see a.@alice'],
    ['a lone @ sign'],
    ['@a_name_far_longer_than_twenty_five_characters'],
  ])('finds no mention in %j', (value) => {
    expect(ids(value, usernames)).toEqual([])
  })

  it('round-trips an inserted mention', () => {
    const value = `hi ${usernames.insert({ id: 'bob_2', display: 'Bob' }).markup}!`

    expect(usernames.findAll(value)).toEqual([
      { markup: '@bob_2', index: 3, id: 'bob_2', display: '@bob_2' },
    ])
  })

  it('defaults to letters, digits and underscores in any script', () => {
    expect(ids('hej @åsa och @Łukasz_2')).toEqual(['åsa', 'Łukasz_2'])
  })

  it('keeps combining marks in the word they follow', () => {
    expect(ids('hi @नीरा and @cafe\u0301')).toEqual(['नीरा', 'cafe\u0301'])
    // A narrower pattern finds no mention rather than part of one.
    expect(ids('hi @cafe\u0301', usernames)).toEqual([])
  })

  it('round-trips an id with combining marks', () => {
    const serializer = createPlainTextSerializer('@')

    expect(ids(`hi ${serializer.insert({ id: 'cafe\u0301', display: 'Café' }).markup}`)).toEqual([
      'cafe\u0301',
    ])
  })

  it.each([['john doe'], [''], ['a-b']])('refuses to store the id %j it cannot read back', (id) => {
    expect(() => createPlainTextSerializer('@').insert({ id, display: id }).markup).toThrow(
      TypeError
    )
  })

  it('refuses ids that do not match idPattern whole', () => {
    expect(
      () => usernames.insert({ id: 'way_too_long_for_the_twenty_five', display: 'x' }).markup
    ).toThrow(/can't store the id/)
  })

  it('stores an id only if its own reader reads the same id back', () => {
    const alternatives = createPlainTextSerializer('@', { idPattern: /a|a-b/ })
    expect(alternatives.insert({ id: 'a', display: 'a' }).markup).toBe('@a')
    // `@a-b` reads back as `a`: the first alternative wins and `-` ends the word.
    expect(() => alternatives.insert({ id: 'a-b', display: 'a-b' }).markup).toThrow(
      /can't store the id/
    )

    const afterTrigger = createPlainTextSerializer('@', { idPattern: /(?<=@)[a-z]+/ })
    expect(afterTrigger.insert({ id: 'alice', display: 'alice' }).markup).toBe('@alice')
    expect(ids('hi @alice', afterTrigger)).toEqual(['alice'])
  })

  it('finds no mention where the pattern captures nothing', () => {
    expect(ids('@!', createPlainTextSerializer('@', { idPattern: /(?=!)/ }))).toEqual([])
  })

  it('says where a mention could start', () => {
    // Carried with the serializer, so a wrapped one keeps it.
    const generated = createPlainTextSerializer('@')
    const serializer = { ...generated, insert: generated.insert }
    const canStartAt = (value: string): boolean =>
      canSerializerStartAt(serializer, value, value.indexOf('@'))

    expect(['@a', 'hi @a', '(@a', '"@a', '«@a', 'a\n@a'].map((value) => canStartAt(value))).toEqual(
      [true, true, true, true, true, true]
    )
    expect(['#[Topic](42)@a', 'bob@a', 'a.@a', 'b+@a'].map((value) => canStartAt(value))).toEqual([
      false,
      false,
      false,
      false,
    ])
  })

  it("doesn't take the start rule from a custom serializer's id", () => {
    const generated = createPlainTextSerializer('@')
    const custom = { id: generated.id, insert: generated.insert, findAll: generated.findAll }

    expect(canSerializerStartAt(custom, 'bob@a', 3)).toBe(true)
  })

  it('treats a trigger with regex syntax literally', () => {
    expect(ids('c++ +plus', createPlainTextSerializer('+'))).toEqual(['plus'])
  })

  it('gives each trigger and pattern its own serializer id', () => {
    expect(createPlainTextSerializer('@').id).not.toBe(createPlainTextSerializer('#').id)
    expect(usernames.id).not.toBe(createPlainTextSerializer('@').id)
    // A trigger that ends like a pattern starts must not collide with it.
    expect(createPlainTextSerializer('@:', { idPattern: /word/ }).id).not.toBe(
      createPlainTextSerializer('@', { idPattern: /:word/ }).id
    )
  })

  it('rejects patterns it cannot embed', () => {
    expect(() => createPlainTextSerializer('@', { idPattern: /(\w+)/ })).toThrow(
      /must not contain capturing groups/
    )
    expect(() => createPlainTextSerializer('@', { idPattern: /[a-z]+/i })).toThrow(/flags/)
    expect(() => createPlainTextSerializer('@', { idPattern: /[a-z]*/ })).toThrow(/empty string/)
    expect(() => createPlainTextSerializer('')).toThrow(/non-empty trigger/)
  })
})

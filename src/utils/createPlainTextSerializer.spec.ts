import createPlainTextSerializer from './createPlainTextSerializer'

const ids = (value: string, serializer = createPlainTextSerializer('@')) =>
  serializer.findAll(value).map((match) => match.id)

describe('createPlainTextSerializer', () => {
  const usernames = createPlainTextSerializer('@', { idPattern: /[A-Za-z0-9_]{1,25}/ })

  it('stores a mention as the trigger and the id, exactly as shown', () => {
    expect(usernames.insert({ id: 'alice', display: 'Alice' })).toBe('@alice')
    expect(usernames.insert({ id: 42, display: 'Answer' })).toBe('@42')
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
  ])('finds the mentions in %j', (value, expected) => {
    expect(ids(value, usernames)).toEqual(expected)
  })

  it.each([
    ['mail bob@example.com today'],
    ['a lone @ sign'],
    ['@a_name_far_longer_than_twenty_five_characters'],
  ])('finds no mention in %j', (value) => {
    expect(ids(value, usernames)).toEqual([])
  })

  it('round-trips an inserted mention', () => {
    const value = `hi ${usernames.insert({ id: 'bob_2', display: 'Bob' })}!`

    expect(usernames.findAll(value)).toEqual([
      { markup: '@bob_2', index: 3, id: 'bob_2', display: '@bob_2' },
    ])
  })

  it('defaults to letters, digits and underscores in any script', () => {
    expect(ids('hej @åsa och @Łukasz_2')).toEqual(['åsa', 'Łukasz_2'])
  })

  it('treats a trigger with regex syntax literally', () => {
    expect(ids('c++ +plus', createPlainTextSerializer('+'))).toEqual(['plus'])
  })

  it('gives each trigger and pattern its own serializer id', () => {
    expect(createPlainTextSerializer('@').id).not.toBe(createPlainTextSerializer('#').id)
    expect(usernames.id).not.toBe(createPlainTextSerializer('@').id)
  })

  it('rejects patterns it cannot embed', () => {
    expect(() => createPlainTextSerializer('@', { idPattern: /(\w+)/ })).toThrow(
      /must not contain capturing groups/
    )
    expect(() => createPlainTextSerializer('@', { idPattern: /[a-z]+/i })).toThrow(/flags/)
    expect(() => createPlainTextSerializer('')).toThrow(/non-empty trigger/)
  })
})

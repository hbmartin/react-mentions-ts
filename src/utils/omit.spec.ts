import omit from './omit'

describe('#omit', () => {
  it('ignores undefined keys from JavaScript callers', () => {
    // @ts-expect-error Undefined is outside the typed PropertyKey contract.
    expect(omit({ a: 2 }, [undefined], undefined)).toEqual({ a: 2 })
  })

  const values = [
    { input: { a: 2 }, keys: [], expected: { a: 2 } },
    { input: { a: 2 }, keys: ['a'], expected: {} },
    { input: { a: 2 }, keys: ['b'], expected: { a: 2 } },
    { input: { a: 2, c: 3 }, keys: 'b', expected: { a: 2, c: 3 } },
    { input: { a: 2, b: 3, c: 4 }, keys: ['a', 'c'], expected: { b: 3 } },
  ]

  for (const value of values) {
    it(`should omit values from input with given key`, () => {
      expect(omit(value.input, value.keys)).toEqual(value.expected)
    })
  }

  it(`should omit values from input with given multiple arguments`, () => {
    expect(omit({ a: 2, b: 3 }, 'style', ['someKey', 'otherKey', 'b'])).toEqual({ a: 2 })
  })
})

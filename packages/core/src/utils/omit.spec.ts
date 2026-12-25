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

  it('keeps an own __proto__ key as an own key, without changing the prototype', () => {
    const input = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}') as Record<string, unknown>
    const result = omit(input, 'a')
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
    expect(Object.hasOwn(result, '__proto__')).toBe(true)
    expect(Object.keys(result)).toEqual(['__proto__'])
    expect((result as { polluted?: boolean }).polluted).toBeUndefined()
  })

  it(`should omit values from input with given multiple arguments`, () => {
    expect(omit({ a: 2, b: 3 }, 'style', ['someKey', 'otherKey', 'b'])).toEqual({ a: 2 })
  })
})

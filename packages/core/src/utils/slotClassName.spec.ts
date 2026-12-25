import { joinClassNames, resolveSlotClassName } from './slotClassName'

describe('slotClassName helpers', () => {
  it('resolves static strings and state callbacks while normalizing empty strings to undefined', () => {
    expect(resolveSlotClassName('input-class', { singleLine: true })).toBe('input-class')
    expect(
      resolveSlotClassName(({ singleLine }) => (singleLine ? 'one' : 'many'), { singleLine: false })
    ).toBe('many')
    expect(resolveSlotClassName('', { singleLine: true })).toBeUndefined()
    expect(resolveSlotClassName(() => '', { singleLine: true })).toBeUndefined()
    expect(resolveSlotClassName(undefined, { singleLine: true })).toBeUndefined()
  })

  it('takes null and other non-strings, which JavaScript apps may pass, as no class', () => {
    for (const invalid of [null, false, true, 123, {}]) {
      const value = invalid as unknown as undefined

      expect(resolveSlotClassName(value, { singleLine: true })).toBeUndefined()
      expect(resolveSlotClassName(() => value, { singleLine: true })).toBeUndefined()
    }
  })

  it('joins non-empty string class names in order and ignores empty or non-string values', () => {
    expect(joinClassNames('a', undefined, '', 'b')).toBe('a b')
    expect(
      joinClassNames(
        'a',
        null as unknown as undefined,
        false as unknown as undefined,
        true as unknown as undefined,
        123 as unknown as undefined,
        'b'
      )
    ).toBe('a b')
    expect(joinClassNames(undefined, '')).toBeUndefined()
  })
})

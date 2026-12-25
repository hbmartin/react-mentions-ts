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

  it('takes null, which JavaScript apps pass for no class, as no class', () => {
    const noClass = null as unknown as undefined

    expect(resolveSlotClassName(noClass, { singleLine: true })).toBeUndefined()
    expect(resolveSlotClassName(() => noClass, { singleLine: true })).toBeUndefined()
  })

  it('joins truthy class names in order and returns undefined when empty', () => {
    expect(joinClassNames('a', undefined, '', 'b')).toBe('a b')
    expect(joinClassNames(undefined, '')).toBeUndefined()
  })
})

import escapeRegex, { escapeRegexClass } from './escapeRegex'

describe('escapeRegex', () => {
  it('returns the same string when no regex syntax characters are present', () => {
    const input = 'alphaNumeric_123 #,-'
    expect(escapeRegex(input)).toBe(input)
  })

  it('escapes every regex syntax character with a single backslash prefix', () => {
    const characters = ['$', '(', ')', '*', '+', '.', '/', '?', '[', '\\', ']', '^', '{', '|', '}']
    const input = characters.join('')
    const expected = characters.map((char) => `\\${char}`).join('')

    expect(escapeRegex(input)).toBe(expected)
  })

  it('escapes special characters embedded in text', () => {
    const input = 'hello.*world?[test]'
    expect(escapeRegex(input)).toBe(String.raw`hello\.\*world\?\[test\]`)
  })

  it('returns an empty string when input is empty', () => {
    expect(escapeRegex('')).toBe('')
  })

  it('produces patterns that are valid and literal in Unicode mode', () => {
    const literal = String.raw`a #,- $()*+./?[\]^{|} z`
    // eslint-disable-next-line security/detect-non-literal-regexp -- the source is the escaped literal under test
    const regex = new RegExp(`^${escapeRegex(literal)}$`, 'u')

    expect(regex.test(literal)).toBe(true)
  })
})

describe('escapeRegexClass', () => {
  it('escapes only what is special inside a character class', () => {
    expect(escapeRegexClass(String.raw`a-b]^\[ #.`)).toBe(String.raw`a\-b\]\^\\\[ #.`)
  })

  it('lists exactly the given characters, with or without the u flag', () => {
    for (const flags of ['', 'u']) {
      // eslint-disable-next-line security/detect-non-literal-regexp -- the source is the escaped class under test
      const regex = new RegExp(`^[${escapeRegexClass('a-c]^')}]+$`, flags)

      expect(regex.test('a-c]^')).toBe(true)
      expect(regex.test('b')).toBe(false)
    }
  })
})

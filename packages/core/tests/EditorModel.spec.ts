import { parseMentionsMarkup } from '../src'

// Small exhaustive version of #317's independent segment oracle. Never derive an
// expectation by serializing or parsing with the implementation under test.
const alphabet = [
  { raw: 'x', shown: 'x' },
  { raw: '🙂', shown: '🙂' },
  { raw: '\r\n', shown: '\r\n' },
  { raw: '@[Ada](7)', shown: 'Ada' },
  { raw: '@[B](7)', shown: 'B' },
]
const cases = alphabet.flatMap((a) => alphabet.flatMap((b) => alphabet.map((c) => [a, b, c])))
it('matches the independent stored and display offsets including adjacent duplicate ids', () => {
  for (const parts of cases) {
    const raw = parts.map((part) => part.raw).join('')
    const spans = parseMentionsMarkup(raw)
    expect(spans.map((span) => (span.type === 'mention' ? span.display : span.text)).join('')).toBe(
      parts.map((part) => part.shown).join('')
    )
    let index = 0
    let plainTextIndex = 0
    const expected = []
    for (const part of parts) {
      if (part.raw !== part.shown) expected.push({ index, plainTextIndex, display: part.shown })
      index += part.raw.length
      plainTextIndex += part.shown.length
    }
    expect(spans.filter((span) => span.type === 'mention')).toMatchObject(expected)
  }
})

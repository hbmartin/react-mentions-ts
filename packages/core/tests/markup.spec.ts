// @vitest-environment node
import * as styledMarkup from 'react-mentions-ts/markup'
import * as markup from 'react-mentions-ts-core/markup'

// A server that reads saved text has no React. If a module of this entry imported it, one of
// these would run and fail the import.
vi.mock('react', () => {
  throw new Error('The markup entry loaded react')
})
vi.mock('react/jsx-runtime', () => {
  throw new Error('The markup entry loaded react/jsx-runtime')
})
vi.mock('react/jsx-dev-runtime', () => {
  throw new Error('The markup entry loaded react/jsx-dev-runtime')
})
vi.mock('react-dom', () => {
  throw new Error('The markup entry loaded react-dom')
})

const { createMarkupSerializer, createPlainTextSerializer, parseMentionsMarkup } = markup

describe('the markup entry, with no React', () => {
  it('exports what reads and writes the stored text, from both packages', () => {
    expect(Object.keys(markup).toSorted()).toEqual([
      'createMarkupSerializer',
      'createPlainTextSerializer',
      'getSubstringIndex',
      'makeTriggerRegex',
      'parseMentionsMarkup',
    ])
    expect(styledMarkup).toEqual(markup)
  })

  it('finds whom a saved text mentions, as the input stored it', () => {
    const member = { kind: 'member', serializer: createPlainTextSerializer('@') }
    const team = { kind: 'team', serializer: createMarkupSerializer('#[__display__](__id__)') }
    const segments = parseMentionsMarkup('Thanks @ada and #[The compilers](7)!', {
      definitions: [member, team],
    })

    expect(segments.map((segment) => segment.type)).toEqual([
      'text',
      'mention',
      'text',
      'mention',
      'text',
    ])
    expect(segments.filter((segment) => segment.type === 'mention')).toMatchObject([
      { kind: 'member', id: 'ada', display: '@ada', markup: '@ada', index: 7 },
      { kind: 'team', id: '7', display: 'The compilers', markup: '#[The compilers](7)' },
    ])
  })

  it('reads the default format with no definitions', () => {
    expect(parseMentionsMarkup('Hi @[Ada Lovelace](ada)')).toMatchObject([
      { type: 'text', text: 'Hi ' },
      { type: 'mention', kind: '@', id: 'ada', display: 'Ada Lovelace', plainTextIndex: 3 },
    ])
  })

  it('writes a mention as a serializer of this entry stores it', () => {
    expect(createPlainTextSerializer('@').insert({ id: 'ada', display: 'Ada' }).markup).toBe('@ada')
    expect(markup.makeTriggerRegex('@').test('hi @ad')).toBe(true)
    expect(markup.getSubstringIndex('Ada Lovelace', 'love')).toBe(4)
  })
})

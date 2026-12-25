import createMarkupSerializer from './createMarkupSerializer'
import createPlainTextSerializer from './createPlainTextSerializer'
import { parse } from '../engine/document'
import type { MentionChildConfig } from '../types'
function getEndOfLastMention(value: string, config: MentionChildConfig[]) {
  return (
    parse(value, config).occurrences.findLast((item) => item.editing === 'atomic')?.plain.end ?? 0
  )
}

describe('#getEndOfLastMention', () => {
  const userMarkup = '@[__display__](user:__id__)'
  const emailMarkup = '@[__display__](email:__id__)'
  const defaultDisplayTransform = (id: string | number, display?: string | null) =>
    display ?? String(id)
  const config = [
    {
      markup: userMarkup,
      displayTransform: defaultDisplayTransform,
      data: [],
      serializer: createMarkupSerializer(userMarkup),
    },
    {
      markup: emailMarkup,
      displayTransform: defaultDisplayTransform,
      data: [],
      serializer: createMarkupSerializer(emailMarkup),
    },
  ]

  const value =
    "Hi @[John Doe](user:johndoe), \n\nlet's add @[joe@smoe.com](email:joe@smoe.com) to this conversation..."

  const displayTransform = (id: string | number) => `<--${id}-->`

  it('should return the end index of the last mention in the plain text', () => {
    const index = getEndOfLastMention(value, config)
    expect(index).toEqual(37)
  })

  it('should take into account the displayTransform', () => {
    const index = getEndOfLastMention(
      value,
      config.map((c) => ({ ...c, displayTransform }))
    )
    expect(index).toEqual(48)
  })

  it('should return 0 if there is no mention', () => {
    const index = getEndOfLastMention('No mentions to be found here', config)
    expect(index).toEqual(0)
  })

  it('lets a query continue through mentions stored as exactly what is shown', () => {
    const plainText = createPlainTextSerializer('@')
    const plainConfig = [
      ...config,
      { data: [], displayTransform: defaultDisplayTransform, serializer: plainText },
    ]

    expect(getEndOfLastMention('Hi @[John Doe](user:johndoe) and @al', plainConfig)).toEqual(11)
    expect(getEndOfLastMention('@alice @bo', plainConfig)).toEqual(0)
  })
})

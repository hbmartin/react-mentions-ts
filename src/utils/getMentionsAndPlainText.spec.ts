import createMarkupSerializer from './createMarkupSerializer'
import getMentionsAndPlainText from './getMentionsAndPlainText'

describe('#getMentionsAndPlainText', () => {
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
      trigger: '#',
      markup: emailMarkup,
      displayTransform: defaultDisplayTransform,
      data: [],
      serializer: createMarkupSerializer(emailMarkup),
    },
  ]

  const value =
    "Hi @[John Doe](user:johndoe), \n\nlet's add @[joe@smoe.com](email:joe@smoe.com) to this conversation..."

  const displayTransform = (id: string | number) => `<--${id}-->`

  it('returns mentions and plain text in a single pass', () => {
    const { occurrences: mentions, plainText, idValue } = getMentionsAndPlainText(value, config)
    expect(mentions).toMatchObject([
      {
        id: 'johndoe',
        display: 'John Doe',
        kind: '@',
        stored: { start: 3 },
        plain: { start: 3 },
      },
      {
        id: 'joe@smoe.com',
        display: 'joe@smoe.com',
        kind: '#',
        stored: { start: 42 },
        plain: { start: 25 },
      },
    ])
    expect(plainText).toBe("Hi John Doe, \n\nlet's add joe@smoe.com to this conversation...")
    expect(idValue).toBe("Hi johndoe, \n\nlet's add joe@smoe.com to this conversation...")
  })

  it('respects displayTransform for plain text and mention occurrences', () => {
    const {
      occurrences: mentions,
      plainText,
      idValue,
    } = getMentionsAndPlainText(
      value,
      config.map((c) => ({ ...c, displayTransform }))
    )
    expect(mentions).toMatchObject([
      {
        id: 'johndoe',
        display: '<--johndoe-->',
        kind: '@',
        stored: { start: 3 },
        plain: { start: 3 },
      },
      {
        id: 'joe@smoe.com',
        display: '<--joe@smoe.com-->',
        kind: '#',
        stored: { start: 42 },
        plain: { start: 30 },
      },
    ])
    expect(plainText).toBe(
      "Hi <--johndoe-->, \n\nlet's add <--joe@smoe.com--> to this conversation..."
    )
    expect(idValue).toBe("Hi johndoe, \n\nlet's add joe@smoe.com to this conversation...")
  })
})

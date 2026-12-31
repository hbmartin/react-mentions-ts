import { render } from '@testing-library/react'
import MentionsText from './MentionsText'
import { parseMentionsMarkup } from './parseMentionsMarkup'
import { renderMentionsToReact } from './renderMentionsMarkup'
import createMarkupSerializer from './utils/createMarkupSerializer'

const value = 'Hi @[Walter White](walter), meet @[Jesse](jesse)!'

describe('parseMentionsMarkup', () => {
  it('splits a default-markup value into text and mention segments', () => {
    const segments = parseMentionsMarkup(value)

    expect(segments).toMatchObject([
      { type: 'text', text: 'Hi ', index: 0, plainTextIndex: 0 },
      {
        type: 'mention',
        markup: '@[Walter White](walter)',
        id: 'walter',
        display: 'Walter White',
        index: 3,
        plainTextIndex: 3,
        kind: '@',
      },
      { type: 'text', text: ', meet ', index: 26, plainTextIndex: 15 },
      {
        type: 'mention',
        markup: '@[Jesse](jesse)',
        id: 'jesse',
        display: 'Jesse',
        index: 33,
        plainTextIndex: 22,
        kind: '@',
      },
      { type: 'text', text: '!', index: 48, plainTextIndex: 27 },
    ])
  })

  it('returns a single text segment when there are no mentions', () => {
    expect(parseMentionsMarkup('no mentions here')).toEqual([
      { type: 'text', text: 'no mentions here', index: 0, plainTextIndex: 0 },
    ])
  })

  it('returns no segments for an empty value', () => {
    expect(parseMentionsMarkup('')).toEqual([])
  })

  it('supports custom string markup', () => {
    const segments = parseMentionsMarkup('ping {{jesse}}', {
      definitions: [{ kind: 'name', serializer: createMarkupSerializer('{{__id__}}') }],
    })

    expect(segments).toMatchObject([
      { type: 'text', text: 'ping ', index: 0, plainTextIndex: 0 },
      {
        type: 'mention',
        markup: '{{jesse}}',
        id: 'jesse',
        display: 'jesse',
        index: 5,
        plainTextIndex: 5,
        kind: 'name',
      },
    ])
  })

  it('supports multiple markups for values with several triggers', () => {
    const segments = parseMentionsMarkup('@[Walter](walter) likes #[cooking](topic-1)', {
      definitions: ['@', '#'].map((kind) => ({
        kind,
        serializer: createMarkupSerializer(`${kind}[__display__](__id__)`),
      })),
    })

    expect(segments.filter((segment) => segment.type === 'mention')).toEqual([
      expect.objectContaining({ id: 'walter', kind: '@' }),
      expect.objectContaining({ id: 'topic-1', kind: '#' }),
    ])
  })

  it('keeps a saved mention when another template shares its brackets with a different delimiter', () => {
    const definitions = [
      { kind: '@', serializer: createMarkupSerializer('@[__display__](user:__id__)') },
      { kind: 'email', serializer: createMarkupSerializer('[__display__](email:__id__)') },
    ]

    const segments = parseMentionsMarkup(
      '[Draft [USD] @[John Doe](user:johndoe)](email:joe@smoe.com)',
      { definitions }
    )
    expect(segments.filter((segment) => segment.type === 'mention')).toEqual([
      expect.objectContaining({ kind: '@', id: 'johndoe', display: 'John Doe' }),
    ])

    const paired = parseMentionsMarkup(
      'Hi @[John [Jr]](user:johndoe) and [Fees [USD]](email:fees@smoe.com)',
      { definitions }
    )
    expect(paired.filter((segment) => segment.type === 'mention')).toEqual([
      expect.objectContaining({ kind: '@', id: 'johndoe', display: 'John [Jr]' }),
      expect.objectContaining({ kind: 'email', id: 'fees@smoe.com', display: 'Fees [USD]' }),
    ])
  })

  it('supports custom serializer objects', () => {
    const serializer = createMarkupSerializer('<mention id="__id__">__display__</mention>')
    const segments = parseMentionsMarkup('see <mention id="w">Walt</mention>', {
      definitions: [{ kind: 'tag', serializer }],
    })

    expect(segments).toMatchObject([
      { type: 'text', text: 'see ', index: 0, plainTextIndex: 0 },
      expect.objectContaining({ type: 'mention', id: 'w', display: 'Walt' }),
    ])
  })

  it('applies a custom displayTransform', () => {
    const segments = parseMentionsMarkup('hey @[Walter](walter)', {
      definitions: [
        {
          kind: '@',
          serializer: createMarkupSerializer('@[__display__](__id__)'),
          displayTransform: (id) => `<${String(id)}>`,
        },
      ],
    })

    expect(segments[1]).toEqual(expect.objectContaining({ display: '<walter>' }))
  })

  it('asks for the serializer of a definition that has none', () => {
    expect(() =>
      // @ts-expect-error Saved text has no trigger, so its definitions need a serializer.
      parseMentionsMarkup('hey @[Walter](walter)', { definitions: [{ kind: 'person' }] })
    ).toThrow('the "person" definition needs a serializer')
    expect(() =>
      parseMentionsMarkup('hey @[Walter](walter)', {
        // @ts-expect-error A JS caller passing null gets the same actionable error.
        definitions: [{ kind: 'person', serializer: null }],
      })
    ).toThrow('the "person" definition needs a serializer')
  })
})

describe('renderMentionsToReact', () => {
  it('renders mentions as strong elements with data-mention-id', () => {
    const { container } = render(<span>{renderMentionsToReact(value)}</span>)

    expect(container.textContent).toBe('Hi Walter White, meet Jesse!')
    const mentionElements = container.querySelectorAll('strong[data-mention-id]')
    expect(mentionElements).toHaveLength(2)
    expect(mentionElements[0]).toHaveAttribute('data-mention-id', 'walter')
    expect(mentionElements[0]).toHaveTextContent('Walter White')
    expect(mentionElements[1]).toHaveAttribute('data-mention-id', 'jesse')
  })

  it('applies mentionClassName to the default mention element', () => {
    const { container } = render(
      <span>{renderMentionsToReact(value, { mentionClassName: 'mention-pill' })}</span>
    )

    expect(container.querySelector('strong[data-mention-id]')).toHaveClass('mention-pill')
  })

  it('uses a custom renderMention callback', () => {
    const { container } = render(
      <span>
        {renderMentionsToReact(value, {
          renderMention: (mention) => <a href={`/users/${mention.id}`}>@{mention.display}</a>,
        })}
      </span>
    )

    const link = container.querySelector('a')
    expect(link).toHaveAttribute('href', '/users/walter')
    expect(link).toHaveTextContent('@Walter White')
    expect(link?.parentElement).toBe(container.firstElementChild)
    expect(container.querySelector('strong')).toBeNull()
  })
})

describe('MentionsText', () => {
  it('renders the plain text with highlighted mentions', () => {
    const { container } = render(<MentionsText value={value} />)

    const root = container.firstElementChild
    expect(root?.tagName).toBe('SPAN')
    // No class of its own: keeping line breaks is up to the class an app passes.
    expect(root).not.toHaveAttribute('class')
    expect(root).toHaveAttribute('data-slot', 'mentions-text')
    expect(root?.textContent).toBe('Hi Walter White, meet Jesse!')
    expect(root?.querySelectorAll('strong[data-mention-id]')).toHaveLength(2)
  })

  it('renders the className it is given as it is', () => {
    const { container } = render(<MentionsText value={value} className="text-sm" />)

    expect(container.firstElementChild?.className).toBe('text-sm')
  })

  it('leaves how white space wraps to the class', () => {
    const { container } = render(<MentionsText value={value} className="whitespace-nowrap" />)
    const text = container.firstElementChild as HTMLElement

    expect(text.className).toBe('whitespace-nowrap')
    expect(text.style.whiteSpace).toBe('')
  })

  it('forwards render options', () => {
    const { container } = render(
      <MentionsText
        value="ping {{jesse}}"
        definitions={[{ kind: 'name', serializer: createMarkupSerializer('{{__id__}}') }]}
        renderMention={(mention) => <em>{mention.id}</em>}
      />
    )

    expect(container.querySelector('em')).toHaveTextContent('jesse')
  })
})

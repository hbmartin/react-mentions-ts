import type {
  ChangeEventHandler,
  ComponentPropsWithoutRef,
  FocusEventHandler,
  KeyboardEventHandler,
  ReactEventHandler,
} from 'react'
import {
  Mention,
  MentionsInput,
  MentionsText,
  createMarkupSerializer,
  parseMentionsMarkup,
  renderMentionsToReact,
} from 'react-mentions-ts-core'
import type {
  MentionDefinition,
  MentionsInputChangeEvent,
  MentionsInputChangeHandler,
  RejectedPick,
} from 'react-mentions-ts-core'

const people = [{ id: 'ada', display: 'Ada' }]
const person = {
  kind: 'person',
  serializer: createMarkupSerializer('@[__display__](__id__)'),
} satisfies MentionDefinition
const pattern = /(@(\w*))$/
declare const stringOrPattern: string | RegExp

describe('the trigger and definition of a Mention', () => {
  it('lets a string trigger leave the definition out', () => {
    assertType(<Mention data={people} />)
    assertType(<Mention trigger="#" data={people} />)
  })

  it('takes any trigger with a definition', () => {
    assertType(<Mention trigger={pattern} definition={person} data={people} />)
    assertType(<Mention trigger={stringOrPattern} definition={person} data={people} />)
    assertType(<Mention definition={person} data={people} />)
  })

  it('refuses a RegExp trigger without a definition', () => {
    // @ts-expect-error A RegExp trigger has no definition of its own.
    assertType(<Mention trigger={pattern} data={people} />)
    // @ts-expect-error This trigger may be a RegExp.
    assertType(<Mention trigger={stringOrPattern} data={people} />)
  })
})

describe('a definition without a serializer', () => {
  const display = { kind: 'person', displayTransform: String }

  it('is enough for a Mention', () => {
    assertType(<Mention definition={display} data={people} />)
    assertType(<Mention trigger={pattern} definition={{ kind: 'word' }} data={people} />)
  })

  it('is not enough for saved text, which has no trigger to go by', () => {
    assertType(<MentionsText value="" definitions={[person]} />)
    // @ts-expect-error MentionsText needs the serializer.
    assertType(<MentionsText value="" definitions={[display]} />)
    // @ts-expect-error So does a MentionDefinition.
    assertType<MentionDefinition>(display)
    assertType(parseMentionsMarkup('', { definitions: [person] }))
    // @ts-expect-error parseMentionsMarkup needs the serializer.
    assertType(parseMentionsMarkup('', { definitions: [display] }))
    assertType(renderMentionsToReact('', { definitions: [person] }))
    // @ts-expect-error renderMentionsToReact needs the serializer.
    assertType(renderMentionsToReact('', { definitions: [display] }))
  })
})

describe('a definition without a kind', () => {
  const stored = { serializer: createMarkupSerializer('@[__display__](__id__)') }

  it('is enough for a string trigger, which is then the kind', () => {
    assertType(<Mention definition={stored} data={people} />)
    assertType(<Mention trigger="#" definition={stored} data={people} />)
    assertType(<Mention trigger="#" definition={{}} data={people} />)
  })

  it('is not enough for a RegExp trigger', () => {
    // @ts-expect-error A RegExp is no name for a kind.
    assertType(<Mention trigger={pattern} definition={stored} data={people} />)
    // @ts-expect-error This trigger may be a RegExp.
    assertType(<Mention trigger={stringOrPattern} definition={stored} data={people} />)
  })

  it('is not enough for saved text, which has no trigger to go by', () => {
    // @ts-expect-error MentionsText needs the kind.
    assertType(<MentionsText value="" definitions={[stored]} />)
    // @ts-expect-error So does parseMentionsMarkup.
    assertType(parseMentionsMarkup('', { definitions: [stored] }))
  })
})

describe('what a pick reports', () => {
  // The two ways to declare an item that fits Record<string, unknown>.
  type Person = { team: string }
  interface Member extends Record<string, unknown> {
    team: string
  }
  const choiceOf = <Extra extends Record<string, unknown>>(
    change: MentionsInputChangeEvent<Extra>
  ) => (change.cause.type === 'pick' ? change.cause.choice : null)

  it('carries the fields that the data must have', () => {
    assertType(<Mention<Person> data={[{ id: 1, team: 'core' }]} />)
    // @ts-expect-error The data of a type alias must have its fields.
    assertType(<Mention<Person> data={[{ id: 1 }]} />)
    const typed: MentionsInputChangeHandler<Person> = (change) => {
      const choice = choiceOf(change)
      expectTypeOf(choice?.team).toEqualTypeOf<string | undefined>()
      expectTypeOf(choice?.id).toEqualTypeOf<string | number | undefined>()
      expectTypeOf(choice?.display).toEqualTypeOf<string | undefined>()
      // @ts-expect-error The ranges of the list's match are not part of the item.
      assertType(choice?.highlights)
    }
    assertType(typed)
  })

  it('keeps the named fields of an interface that extends Record<string, unknown>', () => {
    assertType(<Mention<Member> data={[{ id: 1, team: 'core' }]} />)
    // @ts-expect-error The data of such an interface must have its fields too.
    assertType(<Mention<Member> data={[{ id: 1 }]} />)
    assertType(
      <Mention<Member>
        data={[]}
        renderSuggestion={(suggestion) => {
          expectTypeOf(suggestion.team).toEqualTypeOf<string>()
          return null
        }}
      />
    )
    const extending: MentionsInputChangeHandler<Member> = (change) => {
      const choice = choiceOf(change)
      expectTypeOf(choice?.team).toEqualTypeOf<string | undefined>()
      expectTypeOf(choice?.display).toEqualTypeOf<string | undefined>()
    }
    assertType(extending)
  })

  it('leaves an optional field optional', () => {
    interface Guest extends Record<string, unknown> {
      team?: string
    }
    assertType(<Mention<Guest> data={[{ id: 1 }, { id: 2, team: 'core' }]} />)
    // @ts-expect-error The field is a string when it is there.
    assertType(<Mention<Guest> data={[{ id: 1, team: 5 }]} />)
    const optional: MentionsInputChangeHandler<Guest> = (change) => {
      if (change.cause.type === 'pick') {
        expectTypeOf(change.cause.choice.team).toEqualTypeOf<string | undefined>()
      }
    }
    assertType(optional)
  })

  it('knows only the id and display of an item with no type', () => {
    const plain: MentionsInputChangeHandler = (change) => {
      const choice = choiceOf(change)
      expectTypeOf(choice?.id).toEqualTypeOf<string | number | undefined>()
      expectTypeOf(choice?.team).toEqualTypeOf<unknown>()
    }
    assertType(plain)
  })
})

describe('what a refused pick reports', () => {
  type Person = { team: string }

  it('carries the choice with the fields of the data, the kind, the reason and the error', () => {
    assertType(
      <MentionsInput<Person>
        onRejectedPick={(pick) => {
          expectTypeOf(pick).toEqualTypeOf<RejectedPick<Person>>()
          expectTypeOf(pick.kind).toEqualTypeOf<string>()
          expectTypeOf(pick.choice.team).toEqualTypeOf<string>()
          expectTypeOf(pick.choice.id).toEqualTypeOf<string | number>()
          expectTypeOf(pick.choice.display).toEqualTypeOf<string>()
          expectTypeOf(pick.reason).toEqualTypeOf<
            'serializer' | 'id' | 'display' | 'markup' | 'context'
          >()
          expectTypeOf(pick.error).toEqualTypeOf<unknown>()
          // @ts-expect-error The ranges of the list's match are not part of the item.
          assertType(pick.choice.highlights)
        }}
      >
        <Mention<Person> data={[{ id: 1, team: 'core' }]} />
      </MentionsInput>
    )
  })

  it('knows only the id and display of an item with no type', () => {
    const plain = (pick: RejectedPick) => {
      expectTypeOf(pick.choice.id).toEqualTypeOf<string | number>()
      expectTypeOf(pick.choice.team).toEqualTypeOf<unknown>()
    }
    assertType(<MentionsInput onRejectedPick={plain}>{<Mention data={people} />}</MentionsInput>)
  })
})

describe('the fields of the data, with no type argument', () => {
  interface Profile {
    name: string
    avatar: string
  }
  type Item = { id: string; display: string; member: Profile }
  const members: Item[] = [{ id: 'ada', display: 'Ada', member: { name: 'Ada', avatar: 'a.png' } }]

  it('reach renderSuggestion from an array', () => {
    assertType(
      <Mention
        data={members}
        renderSuggestion={(suggestion) => {
          expectTypeOf(suggestion.member).toEqualTypeOf<Profile>()
          expectTypeOf(suggestion.display).toEqualTypeOf<string>()
          expectTypeOf(suggestion.highlights).toEqualTypeOf<
            { start: number; end: number }[] | undefined
          >()
          return suggestion.member.name
        }}
      />
    )
    assertType(
      <Mention
        data={[{ id: 1, team: 'core' }]}
        renderSuggestion={(suggestion) => {
          expectTypeOf(suggestion.team).toEqualTypeOf<string>()
          expectTypeOf(suggestion.id).toEqualTypeOf<number>()
          return suggestion.team
        }}
      />
    )
  })

  it('reach renderSuggestion from a function, a promise or a page', () => {
    const typed = (suggestion: { member: Profile }) => {
      expectTypeOf(suggestion.member).toEqualTypeOf<Profile>()
      return null
    }
    assertType(<Mention data={() => members} renderSuggestion={(item) => typed(item)} />)
    assertType(<Mention data={async () => members} renderSuggestion={(item) => typed(item)} />)
    assertType(
      <Mention
        data={async (query: string) => ({ items: members, nextCursor: query, hasMore: true })}
        renderSuggestion={(item) => typed(item)}
      />
    )
  })

  it('leave an item with nothing but an id and a display as it was', () => {
    assertType(
      <Mention
        data={people}
        renderSuggestion={(suggestion) => {
          expectTypeOf(suggestion.id).toEqualTypeOf<string>()
          return suggestion.display
        }}
      />
    )
    assertType(<Mention data={[]} />)
    assertType(<Mention data={() => []} />)
  })

  it('still refuse an item with no id', () => {
    // @ts-expect-error A suggestion needs an id.
    assertType(<Mention data={[{ display: 'Ada' }]} />)
    // @ts-expect-error The display is text.
    assertType(<Mention data={[{ id: 1, display: 5 }]} />)
  })
})

describe('the props of a textarea', () => {
  type TextareaProps = Omit<
    ComponentPropsWithoutRef<'textarea'>,
    'value' | 'defaultValue' | 'children'
  >

  it('spread onto a MentionsInput, as a wrapper passes them on', () => {
    const Wrapper = (rest: TextareaProps) => (
      <MentionsInput {...rest} value="">
        <Mention data={people} />
      </MentionsInput>
    )
    assertType(Wrapper)
  })

  it('include handlers written for a textarea and the spellCheck of React', () => {
    const onBlur: FocusEventHandler<HTMLTextAreaElement> = () => undefined
    const onKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = () => undefined
    const onSelect: ReactEventHandler<HTMLTextAreaElement> = () => undefined
    const onChange: ChangeEventHandler<HTMLTextAreaElement> = () => undefined
    assertType(
      <MentionsInput
        value=""
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        onSelect={onSelect}
        onChange={onChange}
        spellCheck="false"
      >
        <Mention data={people} />
      </MentionsInput>
    )
  })

  it('leave an inline handler the event of either control', () => {
    assertType(
      <MentionsInput
        value=""
        onKeyDown={(event) => {
          expectTypeOf(event.currentTarget).toExtend<HTMLInputElement | HTMLTextAreaElement>()
          expectTypeOf(event.key).toEqualTypeOf<string>()
        }}
        onBlur={(event) => {
          expectTypeOf(event.relatedTarget).toEqualTypeOf<(EventTarget & Element) | null>()
        }}
      >
        <Mention data={people} />
      </MentionsInput>
    )
  })
})

describe('the React-free markup entry helper types', () => {
  it('exports DisplayTransform, MentionIdentifier and MentionTrigger', () => {
    type CoreMarkup = typeof import('react-mentions-ts-core/markup')
    type StyledMarkup = typeof import('react-mentions-ts/markup')
    type CoreDisplayTransform = import('react-mentions-ts-core/markup').DisplayTransform
    type StyledDisplayTransform = import('react-mentions-ts/markup').DisplayTransform
    type CoreId = import('react-mentions-ts-core/markup').MentionIdentifier
    type StyledTrigger = import('react-mentions-ts/markup').MentionTrigger

    expectTypeOf<CoreMarkup['parseMentionsMarkup']>().toEqualTypeOf<
      StyledMarkup['parseMentionsMarkup']
    >()
    expectTypeOf<CoreDisplayTransform>().toEqualTypeOf<StyledDisplayTransform>()
    expectTypeOf<CoreId>().toEqualTypeOf<string | number>()
    expectTypeOf<StyledTrigger>().toEqualTypeOf<string | RegExp>()
  })
})

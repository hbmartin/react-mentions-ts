import { Mention, MentionsText, createMarkupSerializer } from 'react-mentions-ts-core'
import type {
  MentionDefinition,
  MentionsInputChangeEvent,
  MentionsInputChangeHandler,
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
  const display = { kind: 'person', displayTransform: (id: string | number) => String(id) }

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
      void choice?.highlights
    }
    assertType(typed)
  })

  it('promises no field that the data may leave out', () => {
    // The data of an interface that extends Record<string, unknown> may leave `team` out,
    assertType(<Mention<Member> data={[{ id: 1 }]} />)
    const extending: MentionsInputChangeHandler<Member> = (change) => {
      const choice = choiceOf(change)
      // so a pick does not say that it is a string.
      expectTypeOf(choice?.team).toEqualTypeOf<unknown>()
      expectTypeOf(choice?.display).toEqualTypeOf<string | undefined>()
    }
    assertType(extending)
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

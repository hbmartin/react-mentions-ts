import { Mention, MentionsText, createMarkupSerializer } from 'react-mentions-ts-core'
import type { MentionDefinition } from 'react-mentions-ts-core'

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

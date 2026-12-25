import { Mention, createMarkupSerializer } from 'react-mentions-ts-core'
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

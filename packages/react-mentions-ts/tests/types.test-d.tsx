import { Mention, MentionsInput, MentionsText } from 'react-mentions-ts'
import type { MentionsInputChangeHandler } from 'react-mentions-ts'

const teams = [{ id: 'ops', display: 'Ops' }]

describe('the styled package public types', () => {
  it('keeps the rule for a RegExp trigger', () => {
    assertType(<Mention trigger="#" data={teams} />)
    // @ts-expect-error A RegExp trigger has no definition of its own.
    assertType(<Mention trigger={/(#(\w*))$/} data={teams} />)
  })

  it('allows a serializer-less definition on Mention but refuses it on MentionsText', () => {
    const display = { kind: 'team', displayTransform: String }
    assertType(<Mention trigger="#" definition={display} data={teams} />)
    assertType(<Mention trigger={/(#(\w*))$/} definition={display} data={teams} />)
    // @ts-expect-error MentionsText needs the serializer.
    assertType(<MentionsText value="" definitions={[display]} />)
  })

  it('threads custom item fields through MentionsInput onMentionsChange picks', () => {
    type Person = { team: string }
    interface Member extends Record<string, unknown> {
      team: string
    }
    const onPersonChange: MentionsInputChangeHandler<Person> = (change) => {
      if (change.cause.type === 'pick') {
        expectTypeOf(change.cause.choice.team).toEqualTypeOf<string>()
        expectTypeOf(change.cause.choice.display).toEqualTypeOf<string>()
        // @ts-expect-error The ranges of the list match are not part of the picked item.
        assertType(change.cause.choice.highlights)
      }
    }
    const onMemberChange: MentionsInputChangeHandler<Member> = (change) => {
      if (change.cause.type === 'pick') {
        expectTypeOf(change.cause.choice.team).toEqualTypeOf<string>()
        expectTypeOf(change.cause.choice.display).toEqualTypeOf<string>()
      }
    }
    assertType(
      <MentionsInput<Person> value="" onMentionsChange={onPersonChange}>
        <Mention<Person> data={[{ id: 1, team: 'core' }]} />
      </MentionsInput>
    )
    assertType(
      <MentionsInput<Member> value="" onMentionsChange={onMemberChange}>
        <Mention<Member> data={[{ id: 1, team: 'core' }]} />
      </MentionsInput>
    )
  })
})

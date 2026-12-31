import { Mention, MentionsInput, MentionsText } from 'react-mentions-ts'
import type { MentionsInputChangeHandler, RejectedPick } from 'react-mentions-ts'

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

  it('reads the fields of the data for renderSuggestion, with no type argument', () => {
    const members = [{ id: 'ada', display: 'Ada', member: { name: 'Ada' } }]
    assertType(
      <Mention
        data={members}
        className={({ id }) => (id === 'ada' ? 'known' : undefined)}
        renderSuggestion={(suggestion) => {
          expectTypeOf(suggestion.member).toEqualTypeOf<{ name: string }>()
          return suggestion.member.name
        }}
      />
    )
  })

  it('threads custom item fields through MentionsInput onMentionsChange and onRejectedPick', () => {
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
    const onRejected = (pick: RejectedPick<Person>) => {
      expectTypeOf(pick.choice.team).toEqualTypeOf<string>()
      expectTypeOf(pick.reason).toEqualTypeOf<
        'id' | 'display' | 'markup' | 'context' | 'serializer'
      >()
    }
    assertType(
      <MentionsInput<Person> value="" onMentionsChange={onPersonChange} onRejectedPick={onRejected}>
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

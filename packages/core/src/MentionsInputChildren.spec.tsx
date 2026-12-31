import { Mention } from './index'
import { prepareMentionsInputChildren, validateMentionChildTree } from './MentionsInputChildren'
import createMarkupSerializer from './utils/createMarkupSerializer'
const mentionSerializer1 = createMarkupSerializer('@[__display__](__id__)|0')
const mentionSerializer2 = createMarkupSerializer('@[__display__](__id__)|1')

describe('MentionsInputChildren', () => {
  it('prepares mention children and config from fragments once the tree is validated', () => {
    const { mentionChildren, config } = prepareMentionsInputChildren(
      <>
        <Mention trigger="@" data={[]} />
        {/* eslint-disable-next-line react/jsx-no-useless-fragment -- a nested fragment is under test. */}
        <>
          <Mention trigger="#" data={[]} />
        </>
      </>
    )

    expect(mentionChildren).toHaveLength(2)
    expect(config).toHaveLength(2)
    expect(config[0]?.trigger).toBe('@')
    expect(config[1]?.trigger).toBe('#')
  })

  it('allows duplicate triggers during validation', () => {
    expect(() =>
      validateMentionChildTree(
        <>
          <Mention
            definition={{ kind: '@-1', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
          <Mention
            definition={{ kind: '@-2', serializer: mentionSerializer2 }}
            trigger="@"
            data={[]}
          />
        </>
      )
    ).not.toThrow()
  })

  it('allows regex triggers that differ only in their flags during validation', () => {
    expect(() =>
      validateMentionChildTree(
        <>
          <Mention
            definition={{ kind: 'mention-1', serializer: mentionSerializer1 }}
            trigger={/(@([a-z]*))$/i}
            data={[]}
          />
          <Mention
            definition={{ kind: 'mention-2', serializer: mentionSerializer2 }}
            trigger={/(@([a-z]*))$/iu}
            data={[]}
          />
        </>
      )
    ).not.toThrow()
  })

  it('includes wrapped component names in invalid child errors', () => {
    function WrappedThing() {
      return <div>Wrapped</div>
    }

    expect(() =>
      validateMentionChildTree(
        // eslint-disable-next-line react/jsx-no-useless-fragment -- the check has to look inside it.
        <>
          <WrappedThing />
        </>
      )
    ).toThrow('MentionsInput only accepts Mention components as children. Found: WrappedThing')
  })

  it('falls back to an unknown component label for nameless invalid components', () => {
    const NamelessThing = () => <div>Nameless</div>
    Object.defineProperty(NamelessThing, 'name', {
      configurable: true,
      value: '',
    })

    expect(() => validateMentionChildTree(<NamelessThing />)).toThrow(
      'MentionsInput only accepts Mention components as children. Found: unknown component'
    )
  })

  it('requires explicit kinds for regex and duplicate triggers', () => {
    expect(() =>
      prepareMentionsInputChildren(
        <>
          <Mention data={[]} />
          <Mention data={[]} />
        </>
      )
    ).toThrow(/distinct/)
    // @ts-expect-error A JavaScript caller can still leave the definition out.
    expect(() => prepareMentionsInputChildren(<Mention trigger={/(@(.*))$/} data={[]} />)).toThrow(
      /definition/
    )
  })
  it('prepares trigger query regex metadata once with normalized flags', () => {
    const [stringTriggerConfig, regexTriggerConfig] = prepareMentionsInputChildren(
      <>
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer2 }}
          trigger={/(#([\p{L}\d_]*))$/iuy}
          data={[]}
        />
      </>
    ).config

    expect(stringTriggerConfig?.query.regex.test('@ali')).toBe(true)
    expect(regexTriggerConfig?.query.regex.flags).toContain('i')
    expect(regexTriggerConfig?.query.regex.flags).toContain('u')
    expect(regexTriggerConfig?.query.regex.flags).not.toContain('g')
    expect(regexTriggerConfig?.query.regex.flags).not.toContain('y')
    expect(regexTriggerConfig?.query.ignoreAccents).toBe(true)
  })
})

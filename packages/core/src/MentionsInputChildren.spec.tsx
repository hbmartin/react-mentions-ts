import { Mention } from './index'
import {
  areMentionConfigsEqual,
  prepareMentionsInputChildren,
  validateMentionChildTree,
} from './MentionsInputChildren'
import createMarkupSerializer from './utils/createMarkupSerializer'
const mentionSerializer1 = createMarkupSerializer('@[__display__](__id__)|0')
const mentionSerializer2 = createMarkupSerializer('@[__display__](__id__)|1')
const mentionSerializer3 = createMarkupSerializer('@[__display__](__id__)')

describe('MentionsInputChildren', () => {
  it('prepares mention children and config from fragments once the tree is validated', () => {
    const { mentionChildren, config } = prepareMentionsInputChildren(
      <>
        <Mention trigger="@" data={[]} />
        <>
          <Mention trigger="#" data={[]} />
        </>
      </>
    )

    expect(mentionChildren).toHaveLength(2)
    expect(config).toHaveLength(2)
    expect(config[0]?.trigger).toBe('@')
    expect(config[1]?.trigger).toBe('#')
    const secondConfig = prepareMentionsInputChildren(
      <>
        <Mention trigger="@" data={[]} />
        <>
          <Mention trigger="#" data={[]} />
        </>
      </>
    ).config

    expect(areMentionConfigsEqual(config, secondConfig)).toBe(true)
    expect(
      areMentionConfigsEqual(
        config,
        prepareMentionsInputChildren(
          <>
            <Mention trigger="@" data={[]} />
            <>
              <Mention trigger="$" data={[]} />
            </>
          </>
        ).config
      )
    ).toBe(false)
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

  it('treats omitted and default string triggers as the same mention identity', () => {
    const defaultedConfig = prepareMentionsInputChildren(
      <>
        <Mention data={[]} />
      </>
    ).config
    const explicitConfig = prepareMentionsInputChildren(
      <>
        <Mention trigger="@" data={[]} />
      </>
    ).config

    expect(areMentionConfigsEqual(defaultedConfig, explicitConfig)).toBe(true)
  })

  it('treats displayTransform identity as part of the mention equality check', () => {
    const sharedDisplayTransform = (id: string | number) => `@${String(id)}`

    const baseConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{
            kind: '@',
            serializer: mentionSerializer3,
            displayTransform: sharedDisplayTransform,
          }}
          trigger="@"
          data={[]}
        />
      </>
    ).config
    const sameConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{
            kind: '@',
            serializer: mentionSerializer3,
            displayTransform: sharedDisplayTransform,
          }}
          trigger="@"
          data={[]}
        />
      </>
    ).config
    const differentDisplayTransformConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{
            kind: '@',
            serializer: mentionSerializer3,
            displayTransform: (id) => `#${String(id)}`,
          }}
          trigger="@"
          data={[]}
        />
      </>
    ).config

    expect(areMentionConfigsEqual(baseConfig, sameConfig)).toBe(true)
    expect(areMentionConfigsEqual(baseConfig, differentDisplayTransformConfig)).toBe(false)
  })

  it('treats regex trigger flags as part of the mention identity', () => {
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

    const flaggedConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/i}
          data={[]}
        />
      </>
    ).config
    const sameConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/i}
          data={[]}
        />
      </>
    ).config
    const differentFlagsConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/iu}
          data={[]}
        />
      </>
    ).config

    expect(areMentionConfigsEqual(flaggedConfig, sameConfig)).toBe(true)
    expect(areMentionConfigsEqual(flaggedConfig, differentFlagsConfig)).toBe(false)
  })

  it('includes wrapped component names in invalid child errors', () => {
    function WrappedThing() {
      return <div>Wrapped</div>
    }

    expect(() =>
      validateMentionChildTree(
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
  it('treats configs with different lengths as different', () => {
    const singleConfig = prepareMentionsInputChildren(<Mention trigger="@" data={[]} />).config
    const doubleConfig = prepareMentionsInputChildren(
      <>
        <Mention trigger="@" data={[]} />
        <Mention trigger="#" data={[]} />
      </>
    ).config

    expect(areMentionConfigsEqual(singleConfig, doubleConfig)).toBe(false)
  })

  it('normalizes regex trigger identities by stripping global flags', () => {
    const globalConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/gi}
          data={[]}
        />
      </>
    ).config
    const nonGlobalConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/i}
          data={[]}
        />
      </>
    ).config

    expect(areMentionConfigsEqual(globalConfig, nonGlobalConfig)).toBe(true)
  })

  it('normalizes regex trigger identities by stripping sticky flags', () => {
    const stickyConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/iy}
          data={[]}
        />
      </>
    ).config
    const nonStickyConfig = prepareMentionsInputChildren(
      <>
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer3 }}
          trigger={/(@([a-z]*))$/i}
          data={[]}
        />
      </>
    ).config

    expect(areMentionConfigsEqual(stickyConfig, nonStickyConfig)).toBe(true)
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

  it('treats prepared query metadata as part of mention config equality', () => {
    const config = prepareMentionsInputChildren(<Mention trigger="@" data={[]} />).config
    const changedQueryConfig = config.map((childConfig) => ({
      ...childConfig,
      query: {
        regex: /(@([a-z]+))$/i,
        ignoreAccents: childConfig.query.ignoreAccents,
      },
    }))

    expect(areMentionConfigsEqual(config, changedQueryConfig)).toBe(false)
  })

  it('treats raw undefined triggers as the default trigger identity', () => {
    const serializer = createMarkupSerializer('@[__display__](__id__)')
    const displayTransform = (id: string | number, display: string | null) => display ?? String(id)

    expect(
      areMentionConfigsEqual(
        [
          {
            trigger: undefined,
            serializer,
            displayTransform,
            query: {
              regex: /(@(\w*))$/,
              ignoreAccents: false,
            },
          } as never,
        ],
        [
          {
            trigger: '@',
            serializer,
            displayTransform,
            query: {
              regex: /(@(\w*))$/,
              ignoreAccents: false,
            },
          } as never,
        ]
      )
    ).toBe(true)
  })
})

import Mention from '../Mention'
import createMarkupSerializer from './createMarkupSerializer'
import createPlainTextSerializer from './createPlainTextSerializer'
import { parse } from '../engine/document'
import readConfigFromChildren, { collectMentionElements } from './readConfigFromChildren'

describe('readConfigFromChildren', () => {
  it('uses the shorthand template for literal triggers', () => {
    const config = readConfigFromChildren([
      <Mention key="person" data={[]} />,
      <Mention key="team" data={[]} trigger="#" />,
    ])
    expect(
      config.map((child) => child.serializer.insert({ id: '7', display: 'Ada' }).markup)
    ).toEqual(['@[Ada](7)', '#[Ada](7)'])
  })
  it('stores what the trigger does for a definition that leaves its serializer out', () => {
    const shout = (_id: string | number, display?: string | null) => String(display).toUpperCase()
    const config = readConfigFromChildren([
      <Mention
        key="tag"
        data={[]}
        trigger="#"
        definition={{ kind: 'tag', displayTransform: shout }}
      />,
      <Mention key="word" data={[]} trigger={/(:(\w*))$/} definition={{ kind: 'word' }} />,
    ])
    expect(
      config.map((child) => child.serializer.insert({ id: '7', display: 'Ada' }).markup)
    ).toEqual(['#[Ada](7)', '@[Ada](7)'])
    expect(config[0]?.displayTransform).toBe(shout)
    expect(parse('#[Ada](7) @[Bo](8)', config)).toMatchObject({
      plainText: 'ADA Bo',
      occurrences: [
        { id: '7', kind: 'tag' },
        { id: '8', kind: 'word' },
      ],
    })
  })
  it('takes the trigger as the kind of a definition that leaves its kind out', () => {
    const serializer = createPlainTextSerializer('@')
    const config = readConfigFromChildren([
      <Mention key="person" data={[]} definition={{ serializer }} />,
      <Mention key="tag" data={[]} trigger="#" definition={{}} />,
    ])
    expect(parse('@ada #[Maths](7)', config)).toMatchObject({
      plainText: '@ada Maths',
      occurrences: [
        { id: 'ada', kind: '@' },
        { id: '7', kind: '#' },
      ],
    })
    // A RegExp is no name for a kind.
    const nameless = { serializer } as unknown as { kind: string }
    expect(() =>
      readConfigFromChildren([
        <Mention key="word" data={[]} trigger={/(:(\w*))$/} definition={nameless} />,
      ])
    ).toThrow('RegExp triggers require a Mention definition with a kind')
    expect(() =>
      readConfigFromChildren([
        <Mention key="one" data={[]} definition={{ serializer }} />,
        <Mention key="two" data={[]} />,
      ])
    ).toThrow('Expected distinct nonempty mention kinds')
  })
  it('refuses two mentions that leave the serializer out and would be stored alike', () => {
    const word = (
      <Mention key="word" data={[]} trigger={/(:(\w*))$/} definition={{ kind: 'word' }} />
    )
    const alike = [
      // Every RegExp trigger stores the default format, which is also what "@" stores.
      <Mention key="mark" data={[]} trigger={/(!(\w*))$/} definition={{ kind: 'mark' }} />,
      <Mention key="person" data={[]} />,
      <Mention key="tag" data={[]} trigger=":" definition={{ kind: 'tag' }} />,
    ]
    expect(() => readConfigFromChildren([word, alike[0]])).toThrow(
      'Mentions "word" and "mark" have no serializer and would be stored alike'
    )
    expect(() => readConfigFromChildren([alike[1], word])).toThrow('Mentions "@" and "word"')
    expect(() =>
      readConfigFromChildren([alike[2], <Mention key=":" data={[]} trigger=":" />])
    ).toThrow('Mentions "tag" and ":"')
    // One serializer of its own is enough to tell them apart.
    const serializer = createMarkupSerializer('![__display__](__id__)')
    const mark = (
      <Mention
        key="mark"
        data={[]}
        trigger={/(!(\w*))$/}
        definition={{ kind: 'mark', serializer }}
      />
    )
    expect(readConfigFromChildren([word, mark])).toHaveLength(2)
    // A JS caller passing serializer: null gets the same derived format and collision checks.
    const withNull = { kind: 'null-tag', serializer: null } as unknown as { kind: string }
    expect(() =>
      readConfigFromChildren([
        <Mention key="a" data={[]} trigger="#" definition={withNull} />,
        <Mention key="b" data={[]} trigger="#" />,
      ])
    ).toThrow('Mentions "null-tag" and "#" have no serializer and would be stored alike')
  })
  it('keeps historical markers and pipe-containing ids bound to stable kinds across child reordering', () => {
    const person = {
      kind: 'person',
      serializer: createMarkupSerializer('@[__display__](__id__)|0'),
    }
    const team = { kind: 'team', serializer: createMarkupSerializer('@[__display__](__id__)|1') }
    const children = [
      <Mention key="person" definition={person} data={[]} />,
      <Mention key="team" definition={team} data={[]} />,
    ]
    for (const config of [
      readConfigFromChildren(children),
      readConfigFromChildren(children.toReversed()),
    ]) {
      const doc = parse('@[Alice](alice|ops)|0 @[Ops](team|1)', config)
      expect(doc.occurrences.map((item) => [item.id, item.kind])).toEqual([
        ['alice|ops', 'person'],
        ['team', 'team'],
      ])
      expect(doc.plainText).toBe('Alice Ops')
    }
  })
  it('collects only Mention elements and ignores unrelated children', () => {
    const mentions = collectMentionElements(
      <>
        <span>ignore me</span>
        Plain text
        <Mention key="1" trigger="@" data={[]} />
      </>
    )

    expect(mentions).toHaveLength(1)
    expect(mentions[0].props.trigger).toBe('@')
  })
})

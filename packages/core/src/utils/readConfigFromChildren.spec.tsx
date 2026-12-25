import Mention from '../Mention'
import createMarkupSerializer from './createMarkupSerializer'
import getMentionsAndPlainText from './getMentionsAndPlainText'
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
    expect(getMentionsAndPlainText('#[Ada](7) @[Bo](8)', config)).toMatchObject({
      plainText: 'ADA Bo',
      occurrences: [
        { id: '7', kind: 'tag' },
        { id: '8', kind: 'word' },
      ],
    })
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
      const doc = getMentionsAndPlainText('@[Alice](alice|ops)|0 @[Ops](team|1)', config)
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

import React from 'react'
import Mention from '../Mention'
import createMarkupSerializer from './createMarkupSerializer'
import getMentionsAndPlainText from './getMentionsAndPlainText'
import getPlainText from './getPlainText'
import readConfigFromChildren, { collectMentionElements } from './readConfigFromChildren'

describe('readConfigFromChildren', () => {
  describe('trigger-specific markup generation', () => {
    it('should generate unique markup for different triggers when no markup is specified', () => {
      const children = [
        <Mention key="1" trigger="@" data={[]} />,
        <Mention key="2" trigger=":" data={[]} />,
      ]

      const config = readConfigFromChildren(children)

      expect(config).toHaveLength(2)
      expect(config[0].serializer.id).toBe('@[__display__](__id__)')
      expect(config[1].serializer.id).toBe(':[__display__](__id__)')
    })

    it('should use custom markup when explicitly provided', () => {
      const children = [
        <Mention key="1" trigger="@" markup="@[__display__](user:__id__)" data={[]} />,
        <Mention key="2" trigger=":" markup=":[__display__](emoji:__id__)" data={[]} />,
      ]

      const config = readConfigFromChildren(children)

      expect(config).toHaveLength(2)
      expect(config[0].serializer.id).toBe('@[__display__](user:__id__)')
      expect(config[1].serializer.id).toBe(':[__display__](emoji:__id__)')
    })

    it('should prevent serializer collisions between different triggers', () => {
      const children = [
        <Mention key="1" trigger="@" displayTransform={(id) => `@${id}`} data={[]} />,
        <Mention key="2" trigger=":" displayTransform={String} data={[]} />,
      ]

      const config = readConfigFromChildren(children)

      // Simulate adding an emoji mention (trigger: ':')
      const emojiMarkup = config[1].serializer.insert({ id: '😀', display: '😀' }).markup
      expect(emojiMarkup).toBe(':[😀](😀)')

      // Simulate adding a user mention (trigger: '@')
      const userMarkup = config[0].serializer.insert({ id: 'john', display: 'John' }).markup
      expect(userMarkup).toBe('@[John](john)')

      // Test that getPlainText correctly uses each mention's displayTransform
      const value = `Hello ${userMarkup} ${emojiMarkup}`
      const plainText = getPlainText(value, config)

      // The emoji should NOT have '@' prefix (bug fix verification)
      expect(plainText).toBe('Hello @john 😀')
    })

    it('should handle RegExp triggers with default markup', () => {
      const children = [<Mention key="1" trigger={/@/} data={[]} />]

      const config = readConfigFromChildren(children)

      expect(config).toHaveLength(1)
      expect(config[0].serializer.id).toBe('@[__display__](__id__)')
    })

    it('should use the default markup when the trigger is omitted', () => {
      const config = readConfigFromChildren([<Mention key="1" data={[]} />])

      expect(config).toHaveLength(1)
      expect(config[0].serializer.id).toBe('@[__display__](__id__)')
    })

    it('should correctly apply displayTransform for each mention type', () => {
      const children = [
        <Mention
          key="1"
          trigger="@"
          displayTransform={(id, display) => `@${display || id}`}
          data={[]}
        />,
        <Mention key="2" trigger=":" displayTransform={String} data={[]} />,
        <Mention key="3" trigger="#" displayTransform={(id) => `#${id}`} data={[]} />,
      ]

      const config = readConfigFromChildren(children)

      const atMention = config[0].serializer.insert({ id: 'user1', display: 'User One' }).markup
      const colonMention = config[1].serializer.insert({ id: '🎉', display: '🎉' }).markup
      const hashMention = config[2].serializer.insert({ id: 'tag1', display: 'tag1' }).markup

      const value = `Message ${atMention} ${colonMention} ${hashMention}`
      const plainText = getPlainText(value, config)

      expect(plainText).toBe('Message @User One 🎉 #tag1')
    })
  })

  describe('backward compatibility', () => {
    it('should generate distinct default serializers for duplicate triggers', () => {
      const children = [
        <Mention key="1" trigger="@" data={[]} />,
        <Mention key="2" trigger="@" data={[]} />,
      ]

      const config = readConfigFromChildren(children)

      expect(config[0].serializer.id).toBe('@[__display__](__id__)|0')
      expect(config[1].serializer.id).toBe('@[__display__](__id__)|1')
      expect(config[0].serializer.insert({ id: 'first', display: 'First' }).markup).toBe(
        '@[First](first)|0'
      )
      expect(config[1].serializer.insert({ id: 'second', display: 'Second' }).markup).toBe(
        '@[Second](second)|1'
      )
    })

    it('should keep parsing legacy duplicate-trigger markup after serializer migration', () => {
      const children = [
        <Mention key="1" trigger="@" displayTransform={(id) => `user:${id}`} data={[]} />,
        <Mention key="2" trigger="@" displayTransform={(id) => `team:${id}`} data={[]} />,
      ]

      const config = readConfigFromChildren(children)
      const legacyValue = '@[Alice](alice|0) @[Engineering](eng|1)'

      expect(getPlainText(legacyValue, config)).toBe('user:alice team:eng')
    })

    it('should parse duplicate-trigger markup with the correct serializer when ids contain pipes', () => {
      const children = [
        <Mention key="1" trigger="@" displayTransform={(id) => `user:${id}`} data={[]} />,
        <Mention key="2" trigger="@" displayTransform={(id) => `team:${id}`} data={[]} />,
      ]

      const config = readConfigFromChildren(children)
      const value = [
        config[0].serializer.insert({ id: 'alice|ops', display: 'Alice' }).markup,
        config[1].serializer.insert({ id: 'eng|platform', display: 'Engineering' }).markup,
      ].join(' ')

      expect(getPlainText(value, config)).toBe('user:alice|ops team:eng|platform')
    })

    it('marks a default Mention that shares its template with a patterned serializer', () => {
      const children = [
        <Mention key="1" trigger="@" data={[]} />,
        <Mention
          key="2"
          trigger="@"
          markup={createMarkupSerializer('@[__display__](__id__)', { idPattern: /[0-9]+/ })}
          data={[]}
        />,
      ]

      const config = readConfigFromChildren(children)
      const { mentions, plainText } = getMentionsAndPlainText(
        '@[Ada](user-a)|0 @[Team](42)',
        config
      )

      expect(config[0].serializer.id).toBe('@[__display__](__id__)|0')
      expect(plainText).toBe('Ada Team')
      expect(mentions.map(({ childIndex, id }) => [childIndex, id])).toEqual([
        [0, 'user-a'],
        [1, '42'],
      ])
    })

    it('reads two patterned serializers on one template apart', () => {
      const users = createMarkupSerializer('@[__display__](__id__)', { idPattern: /user-\d+/ })
      const teams = createMarkupSerializer('@[__display__](__id__)', { idPattern: /team-\d+/ })
      const children = [
        <Mention key="1" trigger="@" markup={users} data={[]} />,
        // Wrapped by the app: the template is carried with the serializer.
        <Mention key="2" trigger="@" markup={{ ...teams, insert: teams.insert }} data={[]} />,
        <Mention key="3" trigger="@" data={[]} />,
      ]

      const config = readConfigFromChildren(children)
      const { mentions } = getMentionsAndPlainText(
        '@[Ada](user-1) @[Ops](team-2) @[Bob](bob)|0',
        config
      )

      expect(new Set(config.map(({ serializer }) => serializer.id)).size).toBe(3)
      expect(config[2].serializer.id).toBe('@[__display__](__id__)|0')
      expect(mentions.map(({ childIndex, id }) => [childIndex, id])).toEqual([
        [0, 'user-1'],
        [1, 'team-2'],
        [2, 'bob'],
      ])
    })

    it('groups serializers by the template they write, whatever their ids look like', () => {
      const bracketed = createMarkupSerializer('["markup",__id__]')
      const lookalike = createMarkupSerializer('["markup","@[__display__](__id__)",null,null]')
      const children = [
        <Mention key="1" trigger="#" markup={bracketed} data={[]} />,
        <Mention key="2" trigger="!" markup={lookalike} data={[]} />,
        <Mention key="3" trigger="@" data={[]} />,
      ]

      const config = readConfigFromChildren(children)
      const { mentions } = getMentionsAndPlainText('["markup",x] @[Ada](ada)', config)

      // The default Mention shares no template, so it gets no |0 marker.
      expect(config[2].serializer.id).toBe('@[__display__](__id__)')
      expect(mentions.map(({ childIndex, id }) => [childIndex, id])).toEqual([
        [0, 'x'],
        [2, 'ada'],
      ])
    })

    it('should maintain existing behavior when custom markup is provided', () => {
      const customMarkup = '@[__display__](custom:__id__)'
      const children = [<Mention key="1" trigger="@" markup={customMarkup} data={[]} />]

      const config = readConfigFromChildren(children)

      expect(config[0].serializer.id).toBe(customMarkup)
    })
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

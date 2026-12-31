import markupToRegex from './markupToRegex'

describe('#markupToRegex', () => {
  it('should generate a regex that matches the markup for the given pattern', () => {
    const regex = markupToRegex('@[__display__](foo:__id__)')

    const [mention, display, id] = regex.exec('Hi @[Foo](foo:1), how are you?') ?? []

    expect(mention).toEqual('@[Foo](foo:1)')
    expect(display).toEqual('Foo')
    expect(id).toEqual('1')
  })

  it('should match lazily', () => {
    const regex = markupToRegex('@[__display__](foo:__id__)')

    const [mention, display, id] = regex.exec('Hi @[Foo](foo:1)](bar:2), how are you?') ?? []

    expect(mention).toEqual('@[Foo](foo:1)')
    expect(display).toEqual('Foo')
    expect(id).toEqual('1')
  })

  it('stops at a closing character that closes no opening character of the text', () => {
    const regex = markupToRegex('@[__display__](foo:__id__)')

    expect(regex.exec('Hi @[Foo], how are you ](foo:1)')).toEqual(null)
  })

  it('reads the opening and closing characters as text where they pair up', () => {
    const regex = markupToRegex('@[__display__](foo:__id__)')

    const [mention, display, id] = regex.exec('Hi @[Foo [x], how are you [y]](foo:1)') ?? []

    expect(mention).toEqual('@[Foo [x], how are you [y]](foo:1)')
    expect(display).toEqual('Foo [x], how are you [y]')
    expect(id).toEqual('1')
  })

  it('stops at the closing character when it alone ends the placeholder', () => {
    expect(markupToRegex('<@__id__|__display__>').source).toBe(String.raw`<@([^|]+?)\|([^>]+?)>`)
    expect(markupToRegex('[tag id=__id__ /]').source).toBe(String.raw`\[tag id=([^ ]+?) \/\]`)
    // The id of the default format ends at `)`, as before.
    expect(markupToRegex('@[__display__](__id__)').source).toMatch(/\\\]\\\(\(\[\^\)\]\+\?\)\\\)$/)
  })

  it.each([
    // Nothing opens the first placeholder, so there is no opening character to pair with its closing one.
    ['__display__](__id__)', String.raw`([^\]]+?)\]\(([^)]+?)\)`],
    // The same character opens and closes it.
    ['|__display__||__id__|', String.raw`\|([^|]+?)\|\|([^|]+?)\|`],
    // No second placeholder follows it (single-placeholder template or repeated placeholder).
    ['{{__id__}}', String.raw`\{\{([^}]+?)\}\}`],
    ['@[__id__]]', String.raw`@\[([^\]]+?)\]\]`],
    ['@[__display__](static)', String.raw`@\[([^\]]+?)\]\(static\)`],
    ['@[__id__](static)', String.raw`@\[([^\]]+?)\]\(static\)`],
    ['__id__:[__display__](__id__)', String.raw`([^:]+?):\[([^\]]+?)\]\(__id__\)`],
    // Something else than `[` and `](` stands around the first placeholder.
    ['@{__display__](__id__)', String.raw`@\{([^\]]+?)\]\(([^)]+?)\)`],
    ['[[__display__]](__id__)', String.raw`\[\[([^\]]+?)\]\]\(([^)]+?)\)`],
    ['[[__display__]]__id__!', String.raw`\[\[([^\]]+?)\]\]([^!]+?)!`],
    ['@[__display__] (__id__)', String.raw`@\[([^\]]+?)\] \(([^)]+?)\)`],
    ['{{__display__}}(__id__)', String.raw`\{\{([^}]+?)\}\}\(([^)]+?)\)`],
    ['@{__display__}(__id__)', String.raw`@\{([^}]+?)\}\(([^)]+?)\)`],
    ['(__id__)[__display__]', String.raw`\(([^)]+?)\)\[([^\]]+?)\]`],
    ['😀__display__😁(__id__)', String.raw`😀([^😁]+?)😁\(([^)]+?)\)`],
  ])('keeps the group of %s as it was', (markup, source) => {
    expect(markupToRegex(markup).source).toBe(source)
  })

  it('reads pairs between `[` and `](`, whatever else stands around them', () => {
    // The group as it was, or a text with pairs, none followed by `(`.
    const pairs = String.raw`([^\]]+?|[^\[\]]*\[[^\[\]]*\](?!\()(?:[^\[\]]|\[[^\[\]]*\](?!\())*)`

    expect(markupToRegex('@[__display__](__id__)').source).toBe(
      String.raw`@\[${pairs}\]\(([^)]+?)\)`
    )
    expect(markupToRegex('[__display__](email:__id__)').source).toBe(
      String.raw`\[${pairs}\]\(email:([^)]+?)\)`
    )
    expect(markupToRegex('[__id__](__display__)').source).toBe(String.raw`\[${pairs}\]\(([^)]+?)\)`)
    expect(markupToRegex('[[__display__](__id__)').source).toBe(
      String.raw`\[\[${pairs}\]\(([^)]+?)\)`
    )
    expect(markupToRegex('😀[__display__](__id__)').source).toBe(
      String.raw`😀\[${pairs}\]\(([^)]+?)\)`
    )
  })

  it('should parse regex that doesn\'t use "display"', () => {
    const regex = markupToRegex('[tag id=__id__ /]')
    expect(regex.exec('[tag id=italy /]')?.[1]).toEqual('italy')
  })

  it('should insert custom id patterns literally', () => {
    const regex = markupToRegex('@[__display__](__id__)', { idPattern: '([^$&]+?)' })

    expect(regex.source).toContain('([^$&]+?)')
    expect(regex.exec('Hi @[Ada](abc)')?.[2]).toEqual('abc')
    expect(regex.exec('Hi @[Ada](a&)')).toEqual(null)
  })
})

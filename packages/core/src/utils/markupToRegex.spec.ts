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
    ['__id__:[__display__](__id__)', String.raw`([^:]+?):\[([^\]]+?)\]\(__id__\)`],
  ])('keeps the group of %s as it was', (markup, source) => {
    expect(markupToRegex(markup).source).toBe(source)
  })

  it('builds the group between an opening text and the other placeholder from the template', () => {
    // A text with pairs, none followed by what follows the closing one, or the group as it was.
    expect(markupToRegex('@[__display__](__id__)').source).toBe(
      String.raw`@\[([^\[\]]*\[[^\[\]]*\](?!\()(?:[^\[\]]|\[[^\[\]]*\](?!\())*|[^\]]+?)\]\(([^)]+?)\)`
    )
    // A pair stops at the character after the closing one, whatever else ends the placeholder.
    expect(markupToRegex('[__display__](email:__id__)').source).toBe(
      String.raw`\[([^\[\]]*\[[^\[\]]*\](?!\()(?:[^\[\]]|\[[^\[\]]*\](?!\())*|[^\]]+?)\]\(email:([^)]+?)\)`
    )
    // Doubled closing characters are skipped so a pair can still end the placeholder text.
    expect(markupToRegex('[[__display__]](__id__)').source).toBe(
      String.raw`\[\[([^\[\]]*\[[^\[\]]*\](?!\()(?:[^\[\]]|\[[^\[\]]*\](?!\())*|[^\]]+?)\]\]\(([^)]+?)\)`
    )
    expect(markupToRegex('[[__display__]](__id__)').exec('[[Price [USD]]](price)')?.[1]).toBe(
      'Price [USD]'
    )
    expect(markupToRegex('[[__display__]][[__id__]]').exec('[[Price [USD]]][[price]]')?.[1]).toBe(
      'Price [USD]'
    )
    expect(markupToRegex('{{__display__}}(__id__)').exec('{{Price {USD}}}(price)')?.[1]).toBe(
      'Price {USD}'
    )
    // Repeated-close-only separators keep paired brackets with no extra lookahead.
    expect(markupToRegex('[[__display__]]__id__!').source).toBe(
      String.raw`\[\[([^\[\]]*\[[^\[\]]*\](?:[^\[\]]|\[[^\[\]]*\])*|[^\]]+?)\]\]([^!]+?)!`
    )
    expect(markupToRegex('[[__display__]]__id__!').exec('[[Price [USD] net]]price!')?.[1]).toBe(
      'Price [USD] net'
    )
    expect(markupToRegex('[[__display__]]__id__!').exec('[[a [b] c]]1!')?.[1]).toBe('a [b] c')
    expect(markupToRegex('[[__display__]]__id__').exec('[[Price [USD]]]price')?.[1]).toBe(
      'Price [USD]'
    )
    expect(markupToRegex('{{__display__}}__id__').exec('{{Price {USD}}}price')?.[1]).toBe(
      'Price {USD}'
    )
    // Leading whitespace before the next token is optional in the lookahead, so spaced templates
    // still read prose pairs (`a [b] c`) without accepting an unspaced `](` from a sibling format.
    expect(markupToRegex('@[__display__] (__id__)').source).toBe(
      String.raw`@\[([^\[\]]*\[[^\[\]]*\](?!(?: )?\()(?:[^\[\]]|\[[^\[\]]*\](?!(?: )?\())*|[^\]]+?)\] \(([^)]+?)\)`
    )
    expect(markupToRegex('@[__display__] (__id__)').exec('@[a [b] c] (1)')?.[1]).toBe('a [b] c')
    expect(markupToRegex('@[__display__] (__id__)').exec('@[Price [USD]\n(note)] (1)')?.[1]).toBe(
      'Price [USD]\n(note)'
    )
    expect(markupToRegex('@[__display__] (__id__)').exec('@[f[x](y)] (1)')).toBeNull()
    expect(markupToRegex('[__display__] -> __id__').exec('[a [b] c] -> 1')?.[1]).toBe('a [b] c')
    // An id that comes first is read the same way, and so are characters outside the BMP.
    expect(markupToRegex('(__id__)[__display__]').exec('(f(x))[Ada]')?.[1]).toBe('f(x)')
    expect(markupToRegex('(__id__)[__display__]').exec('(a)b)[Ada]')).toBeNull()
    expect(markupToRegex('😀[__display__]😀(__id__)').exec('😀[a [b] c]😀(1)')?.[1]).toBe('a [b] c')
    expect(markupToRegex('😀[__display__]😀(__id__)').exec('😀[a [b]😀 c]😀(1)')).toBeNull()
    // `😁` shares `😀`'s high surrogate (`\uD83D`), so a full-code-point lookahead still allows it.
    expect(markupToRegex('😀[__display__]😀(__id__)').exec('😀[a [b]😁 c]😀(1)')?.[1]).toBe(
      'a [b]😁 c'
    )
    expect(markupToRegex('😀__display__😁(__id__)').exec('😀a 😀b😁 c😁(1)')?.[1]).toBe('a 😀b😁 c')
    expect(markupToRegex('😀__display__😁😁(__id__)').exec('😀a 😀b😁😁😁(1)')?.[1]).toBe('a 😀b😁')
    expect(markupToRegex('😀__display__😁😁(__id__)').exec('😀a 😀b😁 c😁😁(1)')?.[1]).toBe(
      'a 😀b😁 c'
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

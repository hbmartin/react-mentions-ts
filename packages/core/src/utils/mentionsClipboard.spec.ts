import { parse, project } from '../engine/document'
import { copy, selection } from '../engine/edits'
import { DEFAULT_MENTION_PROPS } from '../MentionDefaultProps'
import type { MentionChildConfig } from '../types'
import createMarkupSerializer from './createMarkupSerializer'
import {
  buildMentionsClipboardHtml,
  clipboardHtml,
  extractMentionsMarkupFromHtml,
  getTrustedClipboardMarkup,
  MENTIONS_MARKUP_HTML_ATTRIBUTE,
} from './mentionsClipboard'

const config: MentionChildConfig[] = [
  {
    ...DEFAULT_MENTION_PROPS,
    data: [],
    serializer: createMarkupSerializer('@[__display__](__id__)'),
  },
]

describe('buildMentionsClipboardHtml', () => {
  it('renders mentions as strong elements and carries the raw markup on the wrapper', () => {
    const markup = "Hi @[First](first), let's go"
    const html = buildMentionsClipboardHtml(markup, config)

    expect(html).toBe(
      `<span ${MENTIONS_MARKUP_HTML_ATTRIBUTE}="Hi @[First](first), let&#39;s go">` +
        'Hi <strong data-mention-id="first">First</strong>, let&#39;s go</span>'
    )
  })

  it('escapes HTML in text, ids, and displays', () => {
    const html = buildMentionsClipboardHtml('<b>&</b> @[<script>](x"y)', config)

    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;b&gt;&amp;&lt;/b&gt;')
    expect(html).toContain('data-mention-id="x&quot;y"')
    expect(html).toContain('<strong data-mention-id="x&quot;y">&lt;script&gt;</strong>')
  })

  it('converts newlines to <br> in the visible content but preserves them in the attribute', () => {
    const html = buildMentionsClipboardHtml('line one\nline two', config)

    expect(html).toContain('line one<br>line two')
    expect(html).toContain(`${MENTIONS_MARKUP_HTML_ATTRIBUTE}="line one&#10;line two"`)
  })
})

describe('clipboardHtml', () => {
  it('shows the selected part, and carries markup that holds more than it', () => {
    const value = '\n@[First](first)\n'
    const html = clipboardHtml(parse(value, config), {
      shown: { start: 1, end: 16 },
      offset: 2,
      markup: value,
    })

    expect(html).toContain('><strong data-mention-id="first">First</strong></span>')
    expect(extractMentionsMarkupFromHtml(html)).toEqual({ markup: value, offset: 2 })
  })
})

describe('extractMentionsMarkupFromHtml', () => {
  it('round-trips markup through the HTML payload', () => {
    const markup = 'Hi @[First](first),\nsee "quotes" & <tags>'
    const html = buildMentionsClipboardHtml(markup, config)

    expect(extractMentionsMarkupFromHtml(html)).toEqual({ markup, offset: 0 })
  })

  it('returns null for foreign HTML', () => {
    expect(extractMentionsMarkupFromHtml('<p>hello <b>world</b></p>')).toBeNull()
  })

  it('returns null for empty input', () => {
    expect(extractMentionsMarkupFromHtml('')).toBeNull()
  })

  it('returns null when DOMParser is unavailable', () => {
    vi.stubGlobal('DOMParser', undefined)
    try {
      expect(extractMentionsMarkupFromHtml('<span data-react-mentions="x">x</span>')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('getTrustedClipboardMarkup', () => {
  // A line break at a mention's edge can fold into, or hide beside, one outside it. Every text
  // of up to three of these pieces, in both controls, with every selection.
  it('trusts the markup of every copy and cut, however line breaks fold around it', () => {
    const displays = ['', '\n', '\r', 'a', '\na', '\ra', 'a\r', 'a\n', '\n\ra', '\r\na', '\na\r']
    const pieces = ['\r', '\n', 'x', ...displays.map((display) => `@[${display}](0)`)]
    const grow = (values: string[]) =>
      values.flatMap((value) => pieces.map((piece) => `${value}${piece}`))
    const pairs = grow(pieces)
    const refused: unknown[] = []
    let checked = 0
    for (const value of [...pieces, ...pairs, ...grow(pairs)]) {
      const doc = parse(value, config)
      for (const singleLine of [false, true]) {
        const view = project(doc, singleLine)
        for (let start = 0; start < view.text.length; start += 1) {
          for (let end = start + 1; end <= view.text.length; end += 1) {
            for (const cut of [false, true]) {
              const fragment = copy({ view, selection: selection(start, end) }, cut)
              checked += 1
              if (
                fragment === null ||
                getTrustedClipboardMarkup(fragment, fragment.text, config) !== fragment.markup
              ) {
                refused.push({ value, singleLine, start, end, cut })
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(50_000)
    expect(refused).toEqual([])
  })

  it('trusts no markup without the copied text', () => {
    expect(getTrustedClipboardMarkup({ markup: '@[Ada](7)', offset: 1 }, '', config)).toBeNull()
  })
})

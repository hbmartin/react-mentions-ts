import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput, MentionsText } from '../../src'
import type {
  MentionComponentProps,
  MentionSearchContext,
  MentionsInputClassNames,
  MentionsInputProps,
} from '../../src'
import baseCss from '../../styles/base.css?inline'
import { renderBrowser } from './render'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
  { id: 'saul', display: 'Saul Goodman' },
]

const TRANSPARENT = 'rgba(0, 0, 0, 0)'

const styles: HTMLStyleElement[] = []

const addStylesheet = (css: string): void => {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  styles.push(style)
}

afterEach(() => {
  for (const style of styles.splice(0)) {
    style.remove()
  }
  document.documentElement.style.colorScheme = ''
  document.documentElement.style.removeProperty('--rm-popover')
  document.documentElement.style.removeProperty('--rm-foreground')
})

interface FixtureProps {
  readonly data?: MentionComponentProps['data']
  readonly classNames?: MentionsInputClassNames
  readonly style?: CSSProperties
  readonly suggestionsDisplay?: MentionsInputProps['suggestionsDisplay']
  readonly suggestionsPortalHost?: MentionsInputProps['suggestionsPortalHost']
  readonly anchorMode?: MentionsInputProps['anchorMode']
  readonly renderEmpty?: () => ReactNode
  readonly renderError?: () => ReactNode
  readonly placeholder?: string
}

// The core alone: no class reaches any slot unless a test passes one.
const Fixture = ({
  data = users,
  classNames,
  style,
  suggestionsDisplay,
  suggestionsPortalHost,
  anchorMode,
  renderEmpty,
  renderError,
  placeholder,
}: FixtureProps) => {
  const [value, setValue] = useState('')

  return (
    <div style={style}>
      <MentionsInput
        value={value}
        onMentionsChange={(change) => setValue(change.value)}
        aria-label="Composer"
        classNames={classNames}
        suggestionsDisplay={suggestionsDisplay}
        suggestionsPortalHost={suggestionsPortalHost}
        anchorMode={anchorMode}
        placeholder={placeholder}
      >
        <Mention trigger="@" data={data} renderEmpty={renderEmpty} renderError={renderError} />
      </MentionsInput>
    </div>
  )
}

const slot = (name: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
  if (element === null) {
    throw new Error(`No ${name} slot is rendered`)
  }
  return element
}

const openSuggestions = async (): Promise<void> => {
  await userEvent.type(page.getByRole('combobox', { name: 'Composer' }), '@')
  await expect
    .poll(() => document.querySelectorAll('[data-slot="suggestion-item"]').length)
    .toBeGreaterThan(0)
}

describe('the base stylesheet, with no other CSS on the page', () => {
  it('draws the control, an opaque popover, a focused row that stands out and a tinted mention', async () => {
    addStylesheet(baseCss)
    await renderBrowser(<Fixture placeholder="Mention someone" />)
    await openSuggestions()

    expect(getComputedStyle(slot('control')).borderTopWidth).toBe('1px')
    // The control draws the border; the textarea keeps none of its own.
    expect(getComputedStyle(slot('input')).borderTopWidth).toBe('0px')
    // Resets Firefox's UA placeholder opacity so placeholder contrast is consistent across browsers.
    expect(getComputedStyle(slot('input'), '::placeholder').opacity).toBe('1')

    // An opaque colour computes to rgb(), one with any transparency to rgba() or color().
    expect(getComputedStyle(slot('suggestions')).backgroundColor).toMatch(/^rgb\(/)

    const [focused, other] = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="suggestion-item"]'),
    ]
    expect(focused.dataset.focused).toBe('true')
    expect(other.dataset.focused).toBeUndefined()
    expect(getComputedStyle(focused).backgroundColor).not.toBe(TRANSPARENT)
    expect(getComputedStyle(other).backgroundColor).toBe(TRANSPARENT)
    expect(getComputedStyle(focused).color).not.toBe(getComputedStyle(other).color)

    await userEvent.keyboard('{Enter}')
    await expect.poll(() => document.querySelector('[data-slot="mention"]')).not.toBeNull()
    expect(getComputedStyle(slot('mention')).backgroundColor).not.toBe(TRANSPARENT)
  })

  it('follows the color scheme of the page, and theme variables set above each slot', async () => {
    addStylesheet(baseCss)
    const { rerender } = await renderBrowser(<Fixture />)
    await openSuggestions()

    const light = getComputedStyle(slot('suggestions')).backgroundColor
    document.documentElement.style.colorScheme = 'dark'
    const dark = getComputedStyle(slot('suggestions')).backgroundColor
    expect(dark).toMatch(/^rgb\(/)
    expect(dark).not.toBe(light)

    // The control reads a variable from any ancestor of the input.
    await rerender(<Fixture style={{ '--rm-card': 'rgb(1, 2, 3)' } as CSSProperties} />)
    expect(getComputedStyle(slot('control')).backgroundColor).toBe('rgb(1, 2, 3)')

    // The suggestions are rendered in the body unless they are given another host, so they
    // read the page's variables and not those of the input's ancestors.
    expect(slot('suggestions').parentElement).toBe(document.body)
    document.documentElement.style.setProperty('--rm-popover', 'rgb(4, 5, 6)')
    expect(getComputedStyle(slot('suggestions')).backgroundColor).toBe('rgb(4, 5, 6)')
  })

  it('gives way to a single class of the app, even one declared before it', async () => {
    addStylesheet('.app-list { max-height: 5rem; }')
    addStylesheet(baseCss)
    const { rerender } = await renderBrowser(<Fixture />)
    await openSuggestions()

    expect(getComputedStyle(slot('suggestions-list')).maxHeight).toBe('256px')

    await rerender(<Fixture classNames={{ suggestionsList: 'app-list' }} />)
    expect(getComputedStyle(slot('suggestions-list')).maxHeight).toBe('80px')
  })

  it('gives a narrow input suggestions wide enough to read, inside the viewport', async () => {
    addStylesheet(baseCss)
    // At the right edge, where suggestions wider than the input could leave the viewport.
    await renderBrowser(<Fixture style={{ width: 200, marginLeft: 'auto' }} />)
    await openSuggestions()

    const suggestions = slot('suggestions')
    await expect.poll(() => suggestions.style.width).not.toBe('')
    const { left, width, right } = suggestions.getBoundingClientRect()
    // 16rem, where the component gives them the width of the input.
    expect(Number.parseFloat(suggestions.style.width)).toBeLessThan(256)
    expect(width).toBe(256)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(document.documentElement.clientWidth)
  })

  it.each([
    ['near the left edge', { width: 200, marginLeft: 8 }, 'caret'],
    ['at the right edge in caret mode', { width: 200, marginLeft: 'auto' }, 'caret'],
    ['at the right edge in left anchor mode', { width: 200, marginLeft: 'auto' }, 'left'],
  ] as const)(
    'keeps inline suggestions of a narrow input inside the viewport %s',
    async (_label, style, anchorMode) => {
      addStylesheet(baseCss)
      await renderBrowser(
        <Fixture style={style} suggestionsPortalHost={null} anchorMode={anchorMode} />
      )
      await openSuggestions()

      const suggestions = slot('suggestions')
      expect(suggestions.closest('[data-slot="root"]')).not.toBeNull()
      await expect.poll(() => suggestions.style.width).not.toBe('')
      await expect.poll(() => suggestions.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
      const { left, width, right } = suggestions.getBoundingClientRect()
      expect(width).toBe(256)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(right).toBeLessThanOrEqual(document.documentElement.clientWidth)
    }
  )

  it('lets a draft longer than the textarea scroll, and the highlighter with it', async () => {
    addStylesheet(baseCss)
    await renderBrowser(<Fixture />)
    await userEvent.type(
      page.getByRole('combobox', { name: 'Composer' }),
      'one{Enter}two{Enter}three{Enter}four{Enter}five{Enter}six'
    )

    const input = slot('input')
    const highlighter = slot('highlighter')
    // `hidden` would clip the draft and leave a wheel or a finger no way to scroll it back.
    expect(getComputedStyle(input).overflowY).toBe('auto')
    expect(input.scrollHeight).toBeGreaterThan(input.clientHeight)
    expect(input.scrollTop).toBeGreaterThan(0)
    await expect.poll(() => highlighter.scrollTop).toBe(input.scrollTop)

    input.scrollTop = 0
    await expect.poll(() => highlighter.scrollTop).toBe(0)
  })

  it('lets the list scroll, so that scrolling to its end requests the next page', async () => {
    const pages = {
      first: Array.from({ length: 30 }, (_, index) => ({
        id: `a${index}`,
        display: `Ada ${index}`,
      })),
      second: [{ id: 'last', display: 'Zed, from the second page' }],
    }
    const provider = vi.fn(async (_query: string, context: MentionSearchContext) =>
      context.reason === 'page'
        ? { items: pages.second, nextCursor: null }
        : { items: pages.first, nextCursor: 'page-2' }
    )

    addStylesheet(baseCss)
    await renderBrowser(<Fixture data={provider} />)
    await openSuggestions()

    const list = slot('suggestions-list')
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    expect(provider).toHaveBeenCalledTimes(1)

    list.scrollTop = list.scrollHeight

    await expect.poll(() => list.textContent).toContain('Zed, from the second page')
    expect(provider).toHaveBeenLastCalledWith(
      '',
      expect.objectContaining({ reason: 'page', cursor: 'page-2' })
    )
  })

  it('colours inline suggestions from --rm-foreground without compounding muted alpha', async () => {
    addStylesheet(baseCss)
    await renderBrowser(
      <Fixture
        suggestionsDisplay="inline"
        style={
          {
            color: 'rgb(0, 0, 0)',
            '--rm-card': 'rgb(16, 16, 20)',
            '--rm-foreground': 'rgb(255, 255, 255)',
          } as CSSProperties
        }
      />
    )
    await userEvent.type(page.getByRole('combobox', { name: 'Composer' }), '@Wal')
    await expect
      .poll(() => document.querySelector('[data-slot="inline-suggestion-suffix"]'))
      .not.toBeNull()

    expect(getComputedStyle(slot('input')).color).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle(slot('inline-suggestion')).color).toBe('rgb(255, 255, 255)')
    const textColor = getComputedStyle(slot('inline-suggestion-text')).color
    const suffixColor = getComputedStyle(slot('inline-suggestion-suffix')).color
    // Suffix inherits the single 60% mix of --rm-foreground instead of mixing a second time.
    expect(textColor).toMatch(/^(?:color\(srgb 1 1 1 \/ 0\.6\)|rgba\(255, 255, 255, 0\.6\))$/)
    expect(suffixColor).toBe(textColor)
  })

  it('gives the input and inline suggestions the text colour a class sets on the control, even over :root --rm-foreground', async () => {
    addStylesheet(baseCss)
    addStylesheet('.dark-control { background: rgb(15, 23, 42); color: rgb(255, 255, 255); }')
    addStylesheet('.custom-hint { --rm-muted-foreground: rgb(56, 189, 248); }')
    document.documentElement.style.setProperty('--rm-foreground', 'rgb(0, 0, 0)')

    const { rerender } = await renderBrowser(
      <Fixture suggestionsDisplay="inline" classNames={{ control: 'dark-control' }} />
    )
    await userEvent.type(page.getByRole('combobox', { name: 'Composer' }), '@Wal')
    await expect
      .poll(() => document.querySelector('[data-slot="inline-suggestion-suffix"]'))
      .not.toBeNull()

    expect(getComputedStyle(slot('input')).color).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle(slot('inline-suggestion')).color).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle(slot('inline-suggestion-suffix')).color).toMatch(
      /^(?:color\(srgb 1 1 1 \/ 0\.6\)|rgba\(255, 255, 255, 0\.6\))$/
    )

    // Recoloring only the hint via --rm-muted-foreground on inlineSuggestion leaves input intact.
    await rerender(
      <Fixture
        suggestionsDisplay="inline"
        classNames={{ control: 'dark-control', inlineSuggestion: 'custom-hint' }}
      />
    )
    expect(getComputedStyle(slot('input')).color).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle(slot('inline-suggestion-suffix')).color).toBe('rgb(56, 189, 248)')
  })

  it('styles plain-text empty and error statuses, leaves custom elements alone, and preserves MentionsText line breaks', async () => {
    addStylesheet(baseCss)
    const { rerender } = await renderBrowser(<Fixture data={[]} renderEmpty={() => 'Nothing'} />)
    await userEvent.type(page.getByRole('combobox', { name: 'Composer' }), '@')
    await expect
      .poll(() => document.querySelector('[data-slot="suggestions-status"]'))
      .not.toBeNull()

    const emptyStatus = slot('suggestions-status')
    expect(emptyStatus.dataset.plainText).toBe('true')
    const emptyColor = getComputedStyle(emptyStatus).color
    expect(getComputedStyle(emptyStatus).paddingLeft).toBe('16px')

    await rerender(<Fixture data={[]} renderEmpty={() => <div data-testid="custom">Custom</div>} />)
    await expect.poll(() => slot('suggestions-status').dataset.plainText).toBeUndefined()
    expect(getComputedStyle(slot('suggestions-status')).paddingLeft).toBe('0px')

    const failingProvider = () => Promise.reject(new Error('network'))
    await rerender(<Fixture data={failingProvider} renderError={() => 'Failed'} />)
    await userEvent.type(page.getByRole('combobox', { name: 'Composer' }), 'a')
    await expect
      .poll(() =>
        document.querySelector('[data-slot="suggestions-status"]')?.getAttribute('data-status-type')
      )
      .toBe('error')
    expect(getComputedStyle(slot('suggestions-status')).color).not.toBe(emptyColor)

    await rerender(<MentionsText value={'Line 1\n@[Walter White](walter)'} />)
    expect(getComputedStyle(slot('mentions-text')).whiteSpace).toBe('pre-wrap')
  })
})

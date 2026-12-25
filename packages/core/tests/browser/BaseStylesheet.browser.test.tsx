import { useState } from 'react'
import type { CSSProperties } from 'react'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput } from '../../src'
import type {
  MentionComponentProps,
  MentionSearchContext,
  MentionsInputClassNames,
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
})

interface FixtureProps {
  readonly data?: MentionComponentProps['data']
  readonly classNames?: MentionsInputClassNames
  readonly style?: CSSProperties
}

// The core alone: no class reaches any slot unless a test passes one.
const Fixture = ({ data = users, classNames, style }: FixtureProps) => {
  const [value, setValue] = useState('')

  return (
    <div style={style}>
      <MentionsInput
        value={value}
        onMentionsChange={(change) => setValue(change.value)}
        aria-label="Composer"
        classNames={classNames}
      >
        <Mention trigger="@" data={data} />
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
    await renderBrowser(<Fixture />)
    await openSuggestions()

    expect(getComputedStyle(slot('control')).borderTopWidth).toBe('1px')
    // The control draws the border; the textarea keeps none of its own.
    expect(getComputedStyle(slot('input')).borderTopWidth).toBe('0px')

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

  it('keeps the suggestions of a narrow input inside the viewport', async () => {
    addStylesheet(baseCss)
    // At the right edge, where suggestions wider than the input would leave the viewport.
    await renderBrowser(<Fixture style={{ width: 200, marginLeft: 'auto' }} />)
    await openSuggestions()

    const suggestions = slot('suggestions')
    await expect.poll(() => suggestions.style.width).not.toBe('')
    const { width, right } = suggestions.getBoundingClientRect()
    // The component places the suggestions by the width it sets, so the stylesheet adds none.
    expect(width).toBeCloseTo(Number.parseFloat(suggestions.style.width), 1)
    expect(right).toBeLessThanOrEqual(document.documentElement.clientWidth)
  })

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
})

import React, { useLayoutEffect, useRef, useState } from 'react'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput } from '../../src'
import { renderBrowser } from '../../../core/tests/browser/render'

const users = [
  { id: 'first', display: 'First entry' },
  { id: 'second', display: 'Second entry' },
]

// The library ships Tailwind utility classes; browser tests don't load
// Tailwind, so replicate the layout-critical utilities the component relies on.
const tailwindUtilityStyles = `
.relative { position: relative; }
.block { display: block; }
.w-full { width: 100%; }
.box-border { box-sizing: border-box; }
.overflow-hidden { overflow: hidden; }
.whitespace-pre-wrap { white-space: pre-wrap; }
.break-words { overflow-wrap: break-word; }
.whitespace-pre { white-space: pre; }
.break-normal { overflow-wrap: normal; }
.inline { display: inline; }
.resize-none { resize: none; }
`

interface TypographyScenario {
  readonly name: string
  readonly css: string
  readonly singleLine?: boolean
}

// Each scenario applies IDENTICAL typography to the input and highlighter
// slots (the documented styling contract) and then asserts the component's
// internal structure doesn't introduce divergence.
const scenarios: TypographyScenario[] = [
  {
    name: 'default sans-serif',
    css: `font-family: Arial, sans-serif; font-size: 16px; line-height: 24px;
      letter-spacing: normal; padding: 8px 10px; border: 1px solid transparent; width: 320px;`,
  },
  {
    name: 'large serif with letter-spacing',
    css: `font-family: Georgia, serif; font-size: 20px; line-height: 40px;
      letter-spacing: 1.5px; padding: 12px 16px; border: 1px solid transparent; width: 420px;`,
  },
  {
    name: 'compact monospace with thick border',
    css: `font-family: monospace; font-size: 13px; line-height: 18px;
      letter-spacing: 0.5px; padding: 4px 6px; border: 2px solid transparent; width: 280px;`,
  },
]

const GLYPH_CRITICAL_STYLES = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'wordSpacing',
  'lineHeight',
  'textTransform',
  'textIndent',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
] as const

interface FixtureProps {
  readonly initialValue: string
  readonly typographyCss: string
  readonly singleLine?: boolean
  /**
   * `both` styles the input and highlighter alike; `input` styles only the input, so the
   * highlighter must follow it through the layout pass; `bare` loads no stylesheet at all.
   */
  readonly styling?: 'both' | 'input' | 'bare'
  readonly suggestionsPortalHost?: Element | null
  readonly inputClassName?: string
  readonly anchorMode?: 'caret' | 'left'
  readonly rootStyle?: React.CSSProperties
  readonly suggestionsPlacement?: 'above' | 'below' | 'auto'
}

// Box-model properties stay class-level by design, so the input-only variant leaves width to
// the default `w-full` class instead of sizing the input alone.
const withoutWidth = (css: string): string => css.replaceAll(/(?:^|;)\s*width:[^;]*;/g, ';')

function AlignmentFixture({
  initialValue,
  typographyCss,
  singleLine = false,
  styling = 'both',
  suggestionsPortalHost,
  inputClassName = 'scenario-typography',
  anchorMode,
  rootStyle,
  suggestionsPlacement,
}: FixtureProps) {
  const [value, setValue] = useState(initialValue)
  const scenarioCss = styling === 'input' ? withoutWidth(typographyCss) : typographyCss
  const classNames =
    styling === 'bare'
      ? undefined
      : styling === 'input'
        ? { input: inputClassName }
        : { highlighter: 'scenario-typography', input: 'scenario-typography' }

  return (
    <section>
      {styling === 'bare' ? null : (
        <style>{`${tailwindUtilityStyles}\n.scenario-typography { ${scenarioCss} }`}</style>
      )}
      <MentionsInput
        aria-label="Composer"
        value={value}
        singleLine={singleLine}
        onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
        classNames={classNames}
        suggestionsPortalHost={suggestionsPortalHost}
        anchorMode={anchorMode}
        style={rootStyle}
        suggestionsPlacement={suggestionsPlacement}
      >
        <Mention trigger="@" data={users} />
      </MentionsInput>
    </section>
  )
}

const getInput = async (): Promise<HTMLInputElement | HTMLTextAreaElement> => {
  const element = await page.getByRole('combobox', { name: 'Composer' }).findElement()

  if (!(element instanceof HTMLTextAreaElement) && !(element instanceof HTMLInputElement)) {
    throw new TypeError('Expected MentionsInput to render an input or textarea')
  }

  return element
}

const getHighlighter = (): HTMLElement => {
  const highlighter = document.querySelector<HTMLElement>('[data-slot="highlighter"]')

  if (!highlighter) {
    throw new Error('Highlighter element not found')
  }

  return highlighter
}

const findMentionSpan = (highlighter: HTMLElement, display: string): HTMLElement => {
  const spans = [...highlighter.querySelectorAll('span')]
  const mentionSpan = spans.find((span) => span.textContent === display)

  if (!mentionSpan) {
    throw new Error(`Mention span for "${display}" not found in highlighter`)
  }

  return mentionSpan
}

const measureTextWidth = (referenceStyle: CSSStyleDeclaration, text: string): number => {
  const context = document.createElement('canvas').getContext('2d')

  if (!context) {
    throw new Error('Canvas 2D context unavailable')
  }

  context.font = `${referenceStyle.fontStyle} ${referenceStyle.fontWeight} ${referenceStyle.fontSize} ${referenceStyle.fontFamily}`
  context.letterSpacing =
    referenceStyle.letterSpacing === 'normal' ? '0px' : referenceStyle.letterSpacing

  return context.measureText(text).width
}

const PIXEL_TOLERANCE = 1.5

const expectGlyphCriticalStylesToMatch = (
  input: HTMLElement,
  highlighter: HTMLElement,
  ignored: ReadonlyArray<(typeof GLYPH_CRITICAL_STYLES)[number]> = []
): void => {
  const inputStyle = getComputedStyle(input)
  const highlighterStyle = getComputedStyle(highlighter)

  const divergent = GLYPH_CRITICAL_STYLES.filter(
    (property) => !ignored.includes(property) && inputStyle[property] !== highlighterStyle[property]
  ).map((property) => `${property}: ${inputStyle[property]} != ${highlighterStyle[property]}`)

  expect(divergent).toEqual([])
}

const expectMentionAtInputText = (
  input: HTMLElement,
  highlighter: HTMLElement,
  plainPrefix: string,
  display: string
): void => {
  const inputStyle = getComputedStyle(input)
  const inputRect = input.getBoundingClientRect()
  const mentionRect = findMentionSpan(highlighter, display).getBoundingClientRect()

  const contentLeft =
    inputRect.left +
    Number.parseFloat(inputStyle.borderLeftWidth) +
    Number.parseFloat(inputStyle.paddingLeft)
  const expectedLeft = contentLeft + measureTextWidth(inputStyle, plainPrefix)

  expect(Math.abs(mentionRect.left - expectedLeft)).toBeLessThanOrEqual(PIXEL_TOLERANCE)

  const expectedWidth = measureTextWidth(inputStyle, display)
  expect(Math.abs(mentionRect.width - expectedWidth)).toBeLessThanOrEqual(PIXEL_TOLERANCE)

  // vertical: the mention's line box must start at the content top (first line)
  const contentTop =
    inputRect.top +
    Number.parseFloat(inputStyle.borderTopWidth) +
    Number.parseFloat(inputStyle.paddingTop)
  const lineHeight = Number.parseFloat(inputStyle.lineHeight)
  const halfLeading = Number.isNaN(lineHeight) ? 0 : (lineHeight - mentionRect.height) / 2

  expect(Math.abs(mentionRect.top - (contentTop + halfLeading))).toBeLessThanOrEqual(
    PIXEL_TOLERANCE
  )
}

describe.each(scenarios)('highlighter/input alignment: $name', ({ css, singleLine }) => {
  const markupValue = 'Hi @[First entry](first), how are you'
  const plainPrefix = 'Hi '

  it('overlays the highlighter exactly on the input box', async () => {
    await renderBrowser(
      <AlignmentFixture initialValue={markupValue} typographyCss={css} singleLine={singleLine} />
    )

    const input = await getInput()
    const highlighter = getHighlighter()
    const inputRect = input.getBoundingClientRect()
    const highlighterRect = highlighter.getBoundingClientRect()

    expect(Math.abs(highlighterRect.left - inputRect.left)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
    expect(Math.abs(highlighterRect.top - inputRect.top)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
    expect(Math.abs(highlighterRect.width - inputRect.width)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
  })

  it('keeps every glyph-critical computed style identical', async () => {
    await renderBrowser(
      <AlignmentFixture initialValue={markupValue} typographyCss={css} singleLine={singleLine} />
    )

    expectGlyphCriticalStylesToMatch(await getInput(), getHighlighter())
  })

  it('positions the mention highlight where the input renders the text', async () => {
    await renderBrowser(
      <AlignmentFixture initialValue={markupValue} typographyCss={css} singleLine={singleLine} />
    )

    expectMentionAtInputText(await getInput(), getHighlighter(), plainPrefix, 'First entry')
  })
})

describe.each(scenarios)(
  'highlighter follows typography set only on the input: $name',
  ({ css, singleLine }) => {
    const markupValue = 'Hi @[First entry](first), how are you'

    it('overlays the highlighter exactly on the input box', async () => {
      await renderBrowser(
        <AlignmentFixture
          initialValue={markupValue}
          typographyCss={css}
          singleLine={singleLine}
          styling="input"
        />
      )

      const inputRect = (await getInput()).getBoundingClientRect()
      const highlighterRect = getHighlighter().getBoundingClientRect()

      expect(Math.abs(highlighterRect.left - inputRect.left)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
      expect(Math.abs(highlighterRect.top - inputRect.top)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
      expect(Math.abs(highlighterRect.width - inputRect.width)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
    })

    it('copies every glyph-critical style onto the highlighter', async () => {
      await renderBrowser(
        <AlignmentFixture
          initialValue={markupValue}
          typographyCss={css}
          singleLine={singleLine}
          styling="input"
        />
      )

      expectGlyphCriticalStylesToMatch(await getInput(), getHighlighter())
    })

    it('positions the mention highlight where the input renders the text', async () => {
      await renderBrowser(
        <AlignmentFixture
          initialValue={markupValue}
          typographyCss={css}
          singleLine={singleLine}
          styling="input"
        />
      )

      expectMentionAtInputText(await getInput(), getHighlighter(), 'Hi ', 'First entry')
    })
  }
)

const lengthOf = (style: CSSStyleDeclaration, property: keyof CSSStyleDeclaration): number =>
  Number.parseFloat(style[property] as string)

// Where the text goes: the box inside the border, scrollbar and padding, in the viewport.
const getContentBox = (element: HTMLElement) => {
  const style = getComputedStyle(element)
  const rect = element.getBoundingClientRect()
  const paddingLeft = lengthOf(style, 'paddingLeft')
  const paddingTop = lengthOf(style, 'paddingTop')
  const borderLeft = lengthOf(style, 'borderLeftWidth')
  // Browsers differ in whether an input's client width holds its padding (Chrome 159 leaves
  // it out). An input has no scrollbar, so its borders alone give the width inside them.
  const isInput = element instanceof HTMLInputElement
  const innerLeft = isInput ? borderLeft : element.clientLeft
  const innerWidth = isInput
    ? element.offsetWidth - borderLeft - lengthOf(style, 'borderRightWidth')
    : element.clientWidth

  return {
    left: rect.left + innerLeft + paddingLeft,
    top: rect.top + element.clientTop + paddingTop,
    width: innerWidth - paddingLeft - lengthOf(style, 'paddingRight'),
    height: element.clientHeight - paddingTop - lengthOf(style, 'paddingBottom'),
  }
}

const expectSameBox = (input: HTMLElement, highlighter: HTMLElement): void => {
  const inputRect = input.getBoundingClientRect()
  const highlighterRect = highlighter.getBoundingClientRect()
  const differences = (['left', 'top', 'width', 'height'] as const).flatMap((side) => {
    const outer = Math.abs(inputRect[side] - highlighterRect[side])
    const inner = Math.abs(getContentBox(input)[side] - getContentBox(highlighter)[side])
    return [
      ...(outer > PIXEL_TOLERANCE ? [`border box ${side} differs by ${outer.toString()}`] : []),
      ...(inner > PIXEL_TOLERANCE ? [`content box ${side} differs by ${inner.toString()}`] : []),
    ]
  })

  expect(differences).toEqual([])
}

describe('highlighter alignment with no stylesheet', () => {
  // Without any CSS the textarea keeps the browser's own font, padding, border and size.
  // The highlighter still takes the input's box, so long lines wrap in the same places.
  const markupValue = `Hi @[First entry](first), ${'and a long first line that must wrap '.repeat(4)}`

  it.each([false, true])('aligns the text when singleLine is %s', async (singleLine) => {
    await renderBrowser(
      <AlignmentFixture
        initialValue={markupValue}
        typographyCss=""
        singleLine={singleLine}
        styling="bare"
      />
    )

    const input = await getInput()
    const highlighter = getHighlighter()
    // The highlighter has no scrollbar, so its padding takes the room the input's takes;
    // expectSameBox checks the text box that leaves. An `<input>` has no scrollbar.
    const hasScrollbar =
      !(input instanceof HTMLInputElement) &&
      input.offsetWidth - input.clientWidth - input.clientLeft * 2 > 2

    expectGlyphCriticalStylesToMatch(input, highlighter, hasScrollbar ? ['paddingRight'] : [])
    expectSameBox(input, highlighter)
    expectMentionAtInputText(input, highlighter, 'Hi ', 'First entry')
    expect(Math.abs(highlighter.scrollHeight - input.scrollHeight)).toBeLessThanOrEqual(
      PIXEL_TOLERANCE
    )
  })
})

describe('highlighter box follows the input box', () => {
  const twoLines = 'Hi @[First entry](first),\nhow are you'
  const font = 'font-family: Arial, sans-serif; font-size: 16px; line-height: 20px;'

  it.each([
    [
      'a border-box textarea with thick borders',
      `${font} box-sizing: border-box; height: 48px; padding: 4px 8px; border: 4px solid transparent;`,
    ],
    [
      'a content-box textarea with padding',
      `${font} box-sizing: content-box; height: 40px; padding: 10px 14px; border: 1px solid transparent;`,
    ],
    [
      'a textarea with a margin',
      `${font} box-sizing: border-box; height: 60px; margin: 6px 0 0 10px; padding: 4px; border: 2px solid transparent;`,
    ],
  ])('matches %s', async (_name, css) => {
    await renderBrowser(
      <AlignmentFixture initialValue={twoLines} typographyCss={css} styling="input" />
    )

    const input = await getInput()
    const highlighter = getHighlighter()

    expectSameBox(input, highlighter)
    expectMentionAtInputText(input, highlighter, 'Hi ', 'First entry')
  })

  it.each([
    ['on the right', ''],
    ['on the left of a right-to-left textarea', 'direction: rtl;'],
    ['on both sides with a stable gutter', 'scrollbar-gutter: stable both-edges;'],
  ])('keeps the text box of a textarea with scrollbar room %s', async (_name, css) => {
    const manyLines = Array.from(
      { length: 30 },
      (_, index) => `line ${index.toString()} with some content`
    ).join('\n')

    await renderBrowser(
      <AlignmentFixture
        initialValue={`Hi @[First entry](first)\n${manyLines}`}
        typographyCss={`${font} box-sizing: content-box; height: 80px; padding: 6px 10px;
        border: 1px solid transparent; overflow-y: scroll; ${css}`}
        styling="input"
      />
    )

    const input = await getInput()
    const highlighter = getHighlighter()
    // The browser config shows scrollbars, so they take room here.
    expect(input.offsetWidth - input.clientWidth).toBeGreaterThan(2 + 2)

    const inputBox = getContentBox(input)
    const highlighterBox = getContentBox(highlighter)
    expect(Math.abs(inputBox.left - highlighterBox.left)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
    expect(Math.abs(inputBox.width - highlighterBox.width)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
    expect(Math.abs(highlighter.scrollHeight - input.scrollHeight)).toBeLessThanOrEqual(
      PIXEL_TOLERANCE
    )
    if (css === '') {
      expectMentionAtInputText(input, highlighter, 'Hi ', 'First entry')
    }
  })

  it('copies the typography again when the input class changes at the same size', async () => {
    // A font change leaves every box the same size, so no resize observer reports it.
    const boxCss = `${font} box-sizing: border-box; height: 48px; padding: 4px; border: 1px solid transparent;`
    const styles = (
      <style>{`.tight { ${boxCss} letter-spacing: 0px; } .loose { ${boxCss} letter-spacing: 3px; }`}</style>
    )
    const fixture = (inputClassName: string) => (
      <>
        {styles}
        <AlignmentFixture
          initialValue={twoLines}
          typographyCss=""
          styling="input"
          inputClassName={inputClassName}
        />
      </>
    )
    const { rerender } = await renderBrowser(fixture('tight'))

    expect(getHighlighter().style.letterSpacing).toBe(
      getComputedStyle(await getInput()).letterSpacing
    )

    await rerender(fixture('loose'))

    await expect.poll(() => getHighlighter().style.letterSpacing).toBe('3px')
    expectMentionAtInputText(await getInput(), getHighlighter(), 'Hi ', 'First entry')
  })

  it.each([
    ['in a portal', undefined],
    ['inside the input', null],
  ] as const)('opens the list at the caret of a bordered input %s', async (_name, host) => {
    // Narrower than the page, so the list (as wide as the input) has room at the caret.
    await renderBrowser(
      <div style={{ width: 240 }}>
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; padding: 4px 8px; border: 12px solid transparent;`}
          styling="input"
          suggestionsPortalHost={host}
        />
      </div>
    )

    const input = await getInput()
    await userEvent.click(input)
    input.setSelectionRange(3, 3)
    await userEvent.keyboard('@')
    await expect.element(page.getByRole('option', { name: 'First entry' })).toBeVisible()

    const caret = document.querySelector('[data-mentions-caret]')
    const textBeforeCaret = caret?.previousElementSibling
    const list = document.querySelector('[data-slot="suggestions"]')
    if (!caret || !textBeforeCaret || !list) {
      throw new Error('Expected the caret marker, the text before it and the suggestions list')
    }

    // Below the line the caret is on, and (when it has room) at the caret.
    await expect
      .poll(() =>
        Math.abs(list.getBoundingClientRect().top - textBeforeCaret.getBoundingClientRect().bottom)
      )
      .toBeLessThanOrEqual(1)
    if (host === undefined) {
      expect(
        Math.abs(list.getBoundingClientRect().left - caret.getBoundingClientRect().left)
      ).toBeLessThanOrEqual(1)
    }
  })

  const openList = async (): Promise<HTMLElement> => {
    const input = await getInput()
    await userEvent.keyboard('@')
    await expect.element(page.getByRole('option', { name: 'First entry' })).toBeVisible()
    const list = document.querySelector<HTMLElement>('[data-slot="suggestions"]')
    if (!list || !input) {
      throw new Error('Expected the suggestions list')
    }
    return list
  }

  it('keeps a list inside a scrolled root at the caret', async () => {
    await renderBrowser(
      <AlignmentFixture
        initialValue={'\n\n\nHi '}
        typographyCss={`${font} box-sizing: border-box; height: 200px; padding: 4px 8px; border: 1px solid transparent;`}
        styling="input"
        suggestionsPortalHost={null}
        rootStyle={{ height: 100, overflowY: 'auto' }}
      />
    )

    const input = await getInput()
    const root = document.querySelector<HTMLElement>('[data-slot="root"]')
    if (!root) {
      throw new Error('Expected the root')
    }
    await userEvent.click(input)
    input.setSelectionRange(input.value.length, input.value.length)
    root.scrollTop = 24
    const list = await openList()

    const textBeforeCaret = document.querySelector('[data-mentions-caret]')?.previousElementSibling
    if (!textBeforeCaret) {
      throw new Error('Expected the text before the caret')
    }
    expect(root.scrollTop).toBe(24)
    await expect
      .poll(() =>
        Math.abs(list.getBoundingClientRect().top - textBeforeCaret.getBoundingClientRect().bottom)
      )
      .toBeLessThanOrEqual(1)
  })

  it.each([
    ['in a portal', undefined],
    ['inside the input', null],
  ] as const)(
    'pins a left-anchored list to the control edge past an input margin %s',
    async (_name, host) => {
      await renderBrowser(
        <div style={{ width: 300 }}>
          <AlignmentFixture
            initialValue="Hi "
            typographyCss={`${font} box-sizing: border-box; margin-left: 48px; width: 252px; padding: 4px; border: 1px solid transparent;`}
            styling="input"
            suggestionsPortalHost={host}
            anchorMode="left"
          />
        </div>
      )

      const input = await getInput()
      await userEvent.click(input)
      input.setSelectionRange(3, 3)
      const list = await openList()
      const control = document.querySelector('[data-slot="control"]')
      if (!control) {
        throw new Error('Expected the control')
      }

      expect(input.getBoundingClientRect().left - control.getBoundingClientRect().left).toBe(48)
      await expect
        .poll(() =>
          Math.abs(list.getBoundingClientRect().left - control.getBoundingClientRect().left)
        )
        .toBeLessThanOrEqual(1)
    }
  )

  const getCaretAndTextBefore = () => {
    const caret = document.querySelector('[data-mentions-caret]')
    const textBeforeCaret = caret?.previousElementSibling
    if (!caret || !textBeforeCaret) {
      throw new Error('Expected the caret marker and the text before it')
    }
    return {
      caret: caret.getBoundingClientRect(),
      textBefore: textBeforeCaret.getBoundingClientRect(),
    }
  }

  const openListAtCaret = async () => {
    const input = await getInput()
    await userEvent.click(input)
    input.setSelectionRange(3, 3)
    return openList()
  }

  const expectPortaledListAtCaret = async (list: HTMLElement) => {
    // Portaled into the host, which the fixture renders apart from the input's root.
    expect(list.closest('[data-slot="root"]')).toBeNull()
    await expect
      .poll(() => Math.abs(list.getBoundingClientRect().left - getCaretAndTextBefore().caret.left))
      .toBeLessThanOrEqual(2)
    expect(
      Math.abs(list.getBoundingClientRect().top - getCaretAndTextBefore().textBefore.bottom)
    ).toBeLessThanOrEqual(2)
  }

  it.each([
    ['in a portal', undefined],
    ['inside the input', null],
  ] as const)('opens a list as wide as a narrow input at its caret %s', async (_name, host) => {
    await renderBrowser(
      <div style={{ width: 900 }}>
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; max-width: 240px; padding: 4px; border: 1px solid transparent;`}
          styling="input"
          suggestionsPortalHost={host}
        />
      </div>
    )

    const list = await openListAtCaret()

    expect((await getInput()).getBoundingClientRect().width).toBe(240)
    await expect
      .poll(() => Math.abs(list.getBoundingClientRect().width - 240))
      .toBeLessThanOrEqual(1)
    expect(
      Math.abs(list.getBoundingClientRect().left - getCaretAndTextBefore().caret.left)
    ).toBeLessThanOrEqual(1)
  })

  // What the default class `min-w-[16rem]` becomes in an app's Tailwind build, which these
  // tests don't load. A minimum wins over the width the list is given.
  const minimumWidthCss = '[data-slot="suggestions"] { min-width: 16rem; }'

  it('keeps a portaled list with a minimum width inside the viewport', async () => {
    // A narrow input at the right edge: a list that starts at its caret and is wider than
    // the input would end past the viewport.
    await renderBrowser(
      <div style={{ width: 240, marginLeft: 'auto' }}>
        <style>{minimumWidthCss}</style>
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
          styling="input"
        />
      </div>
    )

    const list = await openListAtCaret()

    expect(list.closest('[data-slot="root"]')).toBeNull()
    await expect
      .poll(() => list.getBoundingClientRect().right)
      .toBeLessThanOrEqual(document.documentElement.clientWidth)
    expect(list.getBoundingClientRect().width).toBe(256)
  })

  it('ends a list with a minimum width at the edge of the input it is inside', async () => {
    // The caret is far enough into a 300px root that 200px after it fit and 256px do not.
    await renderBrowser(
      <div style={{ width: 300 }}>
        <style>{minimumWidthCss}</style>
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; max-width: 200px; padding: 4px 4px 4px 50px; border: 1px solid transparent;`}
          styling="input"
          suggestionsPortalHost={null}
        />
      </div>
    )

    const list = await openListAtCaret()
    const root = list.closest('[data-slot="root"]')
    if (!root) {
      throw new Error('Expected the list inside the root')
    }

    expect(root.getBoundingClientRect().width).toBe(300)
    expect(list.getBoundingClientRect().width).toBe(256)
    await expect
      .poll(() => Math.abs(list.getBoundingClientRect().right - root.getBoundingClientRect().right))
      .toBeLessThanOrEqual(1)
  })

  // No place inside a 200px root fits a 256px list. It is placed as a list that fits, and only
  // moved when that place is outside the viewport.
  const NarrowRootFixture = ({
    atRightEdge,
    anchorMode,
  }: {
    readonly atRightEdge: boolean
    readonly anchorMode?: 'caret' | 'left'
  }) => (
    <div style={{ width: 200, marginLeft: atRightEdge ? 'auto' : 0 }}>
      <style>{minimumWidthCss}</style>
      <AlignmentFixture
        initialValue="Hi "
        typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
        styling="input"
        suggestionsPortalHost={null}
        anchorMode={anchorMode}
      />
    </div>
  )

  const openWideListInRoot = async () => {
    const list = await openListAtCaret()
    const root = list.closest('[data-slot="root"]')
    if (!root) {
      throw new Error('Expected the list inside the root')
    }
    expect(list.getBoundingClientRect().width).toBe(256)
    return { list, root }
  }

  it('ends a list wider than the input it is inside at the edge of a panel that clips', async () => {
    // The input ends where the panel does. Beside the caret, the list would be cut off.
    await renderBrowser(
      <div data-testid="panel" style={{ width: 360, paddingBottom: 120, overflow: 'hidden' }}>
        <NarrowRootFixture atRightEdge />
      </div>
    )

    const { list, root } = await openWideListInRoot()
    const panel = page.getByTestId('panel').element().getBoundingClientRect()

    await expect
      .poll(() => Math.abs(list.getBoundingClientRect().right - root.getBoundingClientRect().right))
      .toBeLessThanOrEqual(1)
    expect(list.getBoundingClientRect().left).toBeGreaterThanOrEqual(panel.left)
    expect(list.getBoundingClientRect().right).toBeLessThanOrEqual(panel.right)
  })

  it('moves a list wider than the input it is inside back into the viewport', async () => {
    // Ending at the edge of a root at the left of the page, the list would start off screen.
    await renderBrowser(<NarrowRootFixture atRightEdge={false} />)

    const { list, root } = await openWideListInRoot()

    expect(root.getBoundingClientRect().left).toBeLessThan(56)
    await expect.poll(() => Math.abs(list.getBoundingClientRect().left)).toBeLessThanOrEqual(1)
  })

  it('moves a list pinned to a control narrower than it back into the viewport', async () => {
    // Pinned to a control at the right of the page, the list would end off screen.
    await renderBrowser(<NarrowRootFixture atRightEdge anchorMode="left" />)

    const { list } = await openWideListInRoot()

    await expect
      .poll(() => list.getBoundingClientRect().right)
      .toBeLessThanOrEqual(document.documentElement.clientWidth)
  })

  it.each([
    // The panel starts where the editor does and ends in view, so what is before it is cut off.
    ['in a panel that scrolls', { width: 240, marginLeft: 'auto', overflow: 'auto' }],
    ['on a page that scrolls', { marginLeft: 24 }],
  ] as const)(
    'keeps a pinned list at the start of a control that runs past the viewport %s',
    async (_name, style) => {
      const width = document.documentElement.clientWidth + 100
      await renderBrowser(
        <div data-testid="panel" style={{ ...style, paddingBottom: 120 }}>
          <div style={{ width }}>
            <AlignmentFixture
              initialValue="Hi "
              typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
              styling="input"
              suggestionsPortalHost={null}
              anchorMode="left"
            />
          </div>
        </div>
      )

      // A click at the middle of the input would first scroll it into view.
      const input = await getInput()
      input.focus()
      input.setSelectionRange(3, 3)
      const list = await openList()
      const control = list.closest('[data-slot="root"]')?.querySelector('[data-slot="control"]')
      if (!control) {
        throw new Error('Expected the list inside the root, beside its control')
      }

      expect(control.getBoundingClientRect().right).toBeGreaterThan(window.innerWidth)
      await expect
        .poll(() =>
          Math.abs(list.getBoundingClientRect().left - control.getBoundingClientRect().left)
        )
        .toBeLessThanOrEqual(1)
      expect(list.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        page.getByTestId('panel').element().getBoundingClientRect().left
      )
      expect(list.getBoundingClientRect().width).toBe(control.getBoundingClientRect().width)
    }
  )

  it.each([
    ['in a portal', undefined],
    ['inside the input', null],
  ] as const)(
    'leaves a list with a minimum width at the caret where it fits %s',
    async (_name, host) => {
      await renderBrowser(
        <div style={{ width: 900 }}>
          <style>{minimumWidthCss}</style>
          <AlignmentFixture
            initialValue="Hi "
            typographyCss={`${font} box-sizing: border-box; max-width: 200px; padding: 4px; border: 1px solid transparent;`}
            styling="input"
            suggestionsPortalHost={host}
          />
        </div>
      )

      const list = await openListAtCaret()

      expect(list.getBoundingClientRect().width).toBe(256)
      await expect
        .poll(() =>
          Math.abs(list.getBoundingClientRect().left - getCaretAndTextBefore().caret.left)
        )
        .toBeLessThanOrEqual(1)
    }
  )

  it('keeps a portaled list with a positive left margin and minimum width inside the viewport', async () => {
    await renderBrowser(
      <div style={{ width: 240, marginLeft: 'auto' }}>
        <style>{'[data-slot="suggestions"] { min-width: 16rem; margin-left: 8px; }'}</style>
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
          styling="input"
        />
      </div>
    )

    const list = await openListAtCaret()
    await expect
      .poll(() => list.getBoundingClientRect().right)
      .toBeLessThanOrEqual(document.documentElement.clientWidth)
    expect(list.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
  })

  it('keeps a content-box portaled list with padding, border, and minimum width inside the viewport', async () => {
    await renderBrowser(
      <div style={{ width: 240, marginLeft: 'auto' }}>
        <style>
          {
            'div[data-slot="suggestions"] { box-sizing: content-box; min-width: 16rem; padding: 0 8px; border: 1px solid transparent; }'
          }
        </style>
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
          styling="input"
        />
      </div>
    )

    const list = await openListAtCaret()
    expect(list.getBoundingClientRect().width).toBe(274)
    await expect
      .poll(() => list.getBoundingClientRect().right)
      .toBeLessThanOrEqual(document.documentElement.clientWidth)
  })

  it('clamps a portaled list to documentElement.clientWidth on a vertically scrolling page', async () => {
    await renderBrowser(
      <div style={{ minHeight: '200vh' }}>
        <div style={{ width: 240, marginLeft: 'auto' }}>
          <style>{minimumWidthCss}</style>
          <AlignmentFixture
            initialValue="Hi "
            typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
            styling="input"
          />
        </div>
      </div>
    )

    const list = await openListAtCaret()
    await expect
      .poll(() => list.getBoundingClientRect().right)
      .toBeLessThanOrEqual(document.documentElement.clientWidth)
  })

  const ScaledFixture = ({
    portalIntoScaledHost,
    suggestionsPlacement,
    scale = 2,
    hostStyle,
    pageCss,
  }: {
    readonly portalIntoScaledHost: boolean
    readonly suggestionsPlacement?: 'above'
    readonly scale?: number
    readonly hostStyle?: React.CSSProperties
    readonly pageCss?: string
  }) => {
    const [host, setHost] = useState<HTMLDivElement | null>(null)
    return (
      <>
        {pageCss === undefined ? null : <style>{pageCss}</style>}
        <div
          ref={setHost}
          className="scaled-host"
          style={{
            transform: `scale(${scale.toString()})`,
            transformOrigin: '0 0',
            width: 120,
            marginTop: 300,
            ...hostStyle,
          }}
        >
          <div className="fixture" style={{ direction: 'ltr' }}>
            <AlignmentFixture
              initialValue="Hi "
              typographyCss={`${font} box-sizing: border-box; padding: 4px; border: 1px solid transparent;`}
              styling="input"
              suggestionsPortalHost={portalIntoScaledHost ? host : undefined}
              suggestionsPlacement={suggestionsPlacement}
            />
          </div>
        </div>
      </>
    )
  }

  it.each([
    ['a scaled ancestor', {}],
    [
      'a scaled ancestor whose CSS hides and moves what it does not know',
      {
        pageCss: `.scaled-host > :not([data-slot], .fixture),
          .scaled-host > :not([data-slot], .fixture) * {
          display: none !important; transform: translate(50px, 50px) !important; }`,
      },
    ],
    // A responsive rule would shrink a box inside a 0px-wide one to nothing.
    [
      'a scaled ancestor whose CSS keeps everything within its parent',
      { pageCss: '.scaled-host * { max-width: 100%; }' },
    ],
    // The list is zoomed, and so are the probe and the input with it.
    [
      'a scaled ancestor whose CSS zooms its children',
      { pageCss: '.scaled-host > div { zoom: 0.8; }' },
    ],
    // Only the list is zoomed: the probe measures in its pixels all the same.
    [
      'a scaled ancestor whose CSS zooms the list',
      { pageCss: '.scaled-host > [data-slot="suggestions"] { zoom: 0.8; }' },
    ],
    // WebKit rounds the probe's offset size at a fractional zoom (101 for its 100px box): a
    // 1% error, 4px this far from the origin.
    [
      'a fractionally zoomed ancestor whose list is zoomed too',
      {
        scale: 1,
        hostStyle: { zoom: 0.6071, padding: '700px 0 0 500px', marginTop: 0 },
        pageCss: '.scaled-host > [data-slot="suggestions"] { zoom: 0.999; }',
      },
    ],
    // A 100px box would overflow this host and show its scrollbar, on the left.
    [
      'a short right-to-left scrolling ancestor',
      {
        scale: 1,
        hostStyle: { direction: 'rtl', height: 95, width: 200, overflow: 'auto', marginTop: 100 },
      },
    ],
    // Less than a pixel on 100px, but 4px at 700px from the origin.
    [
      'an ancestor scaled close to 1',
      { scale: 0.994, hostStyle: { paddingTop: 700, marginTop: 0 } },
    ],
  ] as const)('opens a list portaled into %s at the caret', async (_name, props) => {
    await renderBrowser(<ScaledFixture portalIntoScaledHost {...props} />)

    await expectPortaledListAtCaret(await openListAtCaret())
  })

  // Hosts that look like containing blocks for fixed elements but aren't one: the list is
  // still placed in the viewport.
  const OffsetHostFixture = ({
    hostStyle,
    inline = false,
  }: {
    readonly hostStyle: React.CSSProperties
    readonly inline?: boolean
  }) => {
    const [host, setHost] = useState<HTMLElement | null>(null)
    const style = { marginLeft: 120, marginTop: 150, ...hostStyle }
    return (
      <div>
        {inline ? <span ref={setHost} style={style} /> : <div ref={setHost} style={style} />}
        <AlignmentFixture
          initialValue="Hi "
          typographyCss={`${font} box-sizing: border-box; max-width: 200px; padding: 4px; border: 1px solid transparent;`}
          styling="input"
          suggestionsPortalHost={host}
        />
      </div>
    )
  }

  it.each([
    ['a query container', { containerType: 'inline-size', width: 200, height: 20 }, false],
    ['a custom property in will-change', { willChange: '--my-transform', height: 20 }, false],
    ['an inline element with a transform', { transform: 'scale(2)' }, true],
  ] as const)('opens a list portaled into %s at the caret', async (_name, hostStyle, inline) => {
    await renderBrowser(<OffsetHostFixture hostStyle={hostStyle} inline={inline} />)

    await expectPortaledListAtCaret(await openListAtCaret())
  })

  it('ends a list above a scaled caret at the top of its line', async () => {
    await renderBrowser(<ScaledFixture portalIntoScaledHost={false} suggestionsPlacement="above" />)

    const list = await openListAtCaret()
    // The line is as tall on screen as the scale makes its line height, with the text in
    // the middle of it.
    const lineHeight = Number.parseFloat(getComputedStyle(getHighlighter()).lineHeight) * 2
    const lineTop = () => {
      const { top, height } = getCaretAndTextBefore().textBefore
      return top - (lineHeight - height) / 2
    }

    expect(lineHeight).toBeGreaterThan(getCaretAndTextBefore().textBefore.height)
    await expect
      .poll(() => Math.abs(list.getBoundingClientRect().bottom - lineTop()))
      .toBeLessThanOrEqual(1)
  })
})

describe('highlighter alignment in single-line mode', () => {
  it('aligns the mention highlight inside the input element', async () => {
    await renderBrowser(
      <AlignmentFixture
        initialValue="Hi @[First entry](first) there"
        typographyCss={`font-family: Arial, sans-serif; font-size: 18px; line-height: 28px;
          letter-spacing: 1px; padding: 6px 12px; border: 1px solid transparent; width: 360px;`}
        singleLine
      />
    )

    const input = await getInput()
    const highlighter = getHighlighter()
    const inputStyle = getComputedStyle(input)
    const inputRect = input.getBoundingClientRect()
    const mentionRect = findMentionSpan(highlighter, 'First entry').getBoundingClientRect()

    const contentLeft =
      inputRect.left +
      Number.parseFloat(inputStyle.borderLeftWidth) +
      Number.parseFloat(inputStyle.paddingLeft)
    const expectedLeft = contentLeft + measureTextWidth(inputStyle, 'Hi ')

    expect(Math.abs(mentionRect.left - expectedLeft)).toBeLessThanOrEqual(PIXEL_TOLERANCE)
  })
})

describe('highlighter scroll synchronization', () => {
  it('mirrors the input scroll position after scrolling a long document', async () => {
    const longValue = Array.from(
      { length: 40 },
      (_, index) => `line ${index.toString()} with some content`
    ).join('\n')

    await renderBrowser(
      <AlignmentFixture
        initialValue={`${longValue} @[First entry](first)`}
        typographyCss={`font-family: Arial, sans-serif; font-size: 16px; line-height: 24px;
          padding: 8px; border: 1px solid transparent; width: 320px; height: 120px;`}
      />
    )

    const input = await getInput()

    input.scrollTop = 200
    input.dispatchEvent(new Event('scroll', { bubbles: false }))

    await expect
      .poll(() => {
        const highlighter = getHighlighter()
        return Math.abs(highlighter.scrollTop - input.scrollTop)
      })
      .toBeLessThanOrEqual(1)

    expect(input.scrollTop).toBeGreaterThan(0)
  })

  it('places below-placement suggestions at the restored scroll before the first paint when a query resolves after scroll drift', async () => {
    const longPrefix = Array.from({ length: 20 }, (_, index) => `line ${index.toString()}`).join(
      '\n'
    )
    const initialValue = `${longPrefix}\n@f`
    await renderBrowser(
      <AlignmentFixture
        initialValue={initialValue}
        suggestionsPlacement="below"
        typographyCss={`font-family: Arial, sans-serif; font-size: 16px; line-height: 24px;
          padding: 8px; border: 1px solid transparent; width: 320px; height: 120px;`}
      />
    )

    const input = await getInput()
    input.focus()
    input.setSelectionRange(initialValue.length, initialValue.length)
    input.dispatchEvent(new Event('select', { bubbles: true }))

    await expect
      .poll(() => document.querySelector<HTMLElement>('[data-slot="suggestions"]'))
      .not.toBeNull()

    const overlay = document.querySelector<HTMLElement>('[data-slot="suggestions"]')!
    const getOverlayTop = () => Number.parseFloat(overlay.style.top)
    await expect.poll(getOverlayTop).toBeGreaterThan(0)
    const unscrolledTop = getOverlayTop()

    input.scrollTop = input.scrollHeight
    input.dispatchEvent(new Event('scroll', { bubbles: false }))
    const settledScrollTop = input.scrollTop
    expect(settledScrollTop).toBeGreaterThan(100)

    await expect
      .poll(() => Math.abs(getHighlighter().scrollTop - settledScrollTop))
      .toBeLessThanOrEqual(1)
    // React commits a scroll's position in a task of its own, which two frames can beat under load.
    await expect
      .poll(() => Math.abs(unscrolledTop - getOverlayTop() - settledScrollTop))
      .toBeLessThanOrEqual(2)
    for (let frame = 0; frame < 2; frame++) {
      await new Promise(requestAnimationFrame)
    }
    const settledTop = getOverlayTop()

    const nextValue = `${initialValue}i`
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    expect(valueSetter).toBeTypeOf('function')

    // Hold animation frames across the edit -> query-result window so VSync cannot race ahead
    // of React's microtask-resolved query commit under load, then run any remaining callbacks
    // inside a real pre-paint animation frame.
    const nativeRaf = window.requestAnimationFrame.bind(window)
    const nativeCancelRaf = window.cancelAnimationFrame.bind(window)
    const queuedFrames = new Map<number, FrameRequestCallback>()
    let nextFrameId = 1
    window.requestAnimationFrame = (callback) => {
      const id = nextFrameId++
      queuedFrames.set(id, callback)
      return id
    }
    window.cancelAnimationFrame = (id) => {
      queuedFrames.delete(id)
    }

    // Chrome restores the scroll itself without a scroll event, but a script's own writes to
    // scrollTop fire one on the next frame. Its handler would place the suggestions too and hide
    // a missing commit-time flush, so keep that event from the component for the rest of the test.
    input.addEventListener('scroll', (event) => event.stopImmediatePropagation(), { capture: true })

    try {
      // Simulate Chrome dipping textarea scroll during the input event and restoring it immediately
      // afterwards with no scroll event.
      input.scrollTop = 0
      valueSetter!.call(input, nextValue)
      input.setSelectionRange(nextValue.length, nextValue.length)
      input.dispatchEvent(new Event('input', { bubbles: true }))

      const dippedTop = Number.parseFloat(overlay.style.top)
      expect(getHighlighter().scrollTop).toBe(0)
      expect(dippedTop).toBeGreaterThan(settledTop + settledScrollTop - 2)

      input.scrollTop = settledScrollTop

      await expect.poll(() => overlay.getAttribute('aria-busy')).toBe('false')
    } finally {
      window.requestAnimationFrame = nativeRaf
      window.cancelAnimationFrame = nativeCancelRaf
    }

    // Run any callbacks still queued for this frame right before Chromium paints it: a position
    // update triggered from rAF only commits via React after paint, whereas a commit-time flush
    // has already updated style.top.
    await new Promise<void>((resolve, reject) => {
      nativeRaf((timestamp) => {
        try {
          for (const callback of [...queuedFrames.values()]) {
            callback(timestamp)
          }
          expect(overlay.getAttribute('aria-busy')).toBe('false')
          expect(Math.abs(getHighlighter().scrollTop - settledScrollTop)).toBeLessThanOrEqual(1)
          expect(Math.abs(Number.parseFloat(overlay.style.top) - settledTop)).toBeLessThanOrEqual(2)
          resolve()
        } catch (error) {
          reject(error as Error)
        }
      })
    })
  })
})

// No edit, scroll event or select event follows these commits, so only the next frame can
// bring the highlighter back in line.
describe('highlighter after a value set by the app', () => {
  const css = `
    .fixture textarea { box-sizing: border-box; width: 100%; padding: 8px; border: 1px solid;
      font: 16px/24px Arial, sans-serif; resize: none; }
    .fixed textarea { height: 120px; }
    .dense textarea { letter-spacing: 3px; font-weight: 700; }
  `

  function AppComposer({
    value,
    autoResize = false,
    onCommit,
  }: Readonly<{
    value: string
    autoResize?: boolean
    onCommit: (wrapper: HTMLDivElement) => void
  }>) {
    const wrapperRef = useRef<HTMLDivElement>(null)
    // Runs after the layout effects of `MentionsInput`, which have copied the input by then.
    useLayoutEffect(() => {
      if (wrapperRef.current !== null) {
        onCommit(wrapperRef.current)
      }
    }, [onCommit, value])

    return (
      <div ref={wrapperRef} className={autoResize ? 'fixture' : 'fixture fixed'}>
        <style>{css}</style>
        <MentionsInput aria-label="Composer" value={value} autoResize={autoResize}>
          <Mention data={users} />
        </MentionsInput>
      </div>
    )
  }

  // Ends in a task of its own, as an app's update has. In a frame, the resize observer would
  // still report the update in that frame, and hide what the next one does by itself.
  const settle = async () => {
    for (let frame = 0; frame < 4; frame++) {
      await new Promise(requestAnimationFrame)
    }
    await new Promise((resolve) => {
      setTimeout(resolve)
    })
  }

  it('copies a font that an effect of the app changes at the same size', async () => {
    const restyle = (wrapper: HTMLDivElement) => {
      wrapper.classList.toggle('dense', wrapper.querySelector('textarea')?.value !== '')
    }
    const { rerender } = await renderBrowser(<AppComposer value="" onCommit={restyle} />)
    await settle()

    await rerender(<AppComposer value="Hi @[First entry](first), hello" onCommit={restyle} />)
    await settle()

    const input = await getInput()
    expect(getComputedStyle(input).letterSpacing).toBe('3px')
    expectGlyphCriticalStylesToMatch(input, getHighlighter())
    expectMentionAtInputText(input, getHighlighter(), 'Hi ', 'First entry')
  })

  it('gives the highlighter a height corrected in the next frame before that frame paints', async () => {
    const narrow = (wrapper: HTMLDivElement) => {
      const isEmpty = wrapper.querySelector('textarea')?.value === ''
      wrapper.style.width = isEmpty ? '480px' : '160px'
    }
    const { rerender } = await renderBrowser(<AppComposer value="" autoResize onCommit={narrow} />)
    await settle()

    await rerender(
      <AppComposer
        value={`${'words that wrap '.repeat(6)}@[First entry](first)`}
        autoResize
        onCommit={narrow}
      />
    )
    // `getInput` waits, and would let the frame pass.
    const input = document.querySelector('textarea')!
    const committedHeight = input.offsetHeight
    // This runs in the frame of the correction, after it and before the frame is painted.
    await new Promise<void>((resolve, reject) => {
      requestAnimationFrame(() => {
        try {
          expect(input.offsetHeight).toBeGreaterThan(committedHeight)
          expectSameBox(input, getHighlighter())
          resolve()
        } catch (error) {
          reject(error as Error)
        }
      })
    })
  })
})

import React, { useState } from 'react'
import { flushSync } from 'react-dom'
import { page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput } from '../../src'
import type { MentionsInputChangeEvent, MentionsInputHandle } from '../../src'
import { renderBrowser } from './render'

const users = [
  { id: 'first', display: 'First entry' },
  { id: 'second', display: 'Second entry' },
]

const browserLayoutStyles = `
.relative { position: relative; }
.block { display: block; }
.w-full { width: 100%; }
.box-border { box-sizing: border-box; }
`

const inlineTypographyStyles = `
${browserLayoutStyles}
.inline-control {
  border: 1px solid transparent;
  display: inline-block;
  line-height: 16px;
  position: relative;
}
.inline-highlighter,
.inline-input {
  border: 1px solid transparent;
  box-sizing: border-box;
  font-family: Arial, sans-serif;
  font-size: 20px;
  letter-spacing: 0.5px;
  line-height: 34px;
  padding: 8px 12px;
  width: 320px;
}
.inline-input {
  background: white;
  color: black;
  display: block;
  position: relative;
}
.inline-suggestion {
  color: rgb(100 116 139);
  line-height: 16px;
  pointer-events: none;
  position: absolute;
  white-space: pre;
}
`

interface ControlledMentionsFixtureProps {
  readonly initialValue?: string
}

interface CompositionInputChange {
  readonly data: string
  readonly nextPlainTextValue: string
  readonly selectionEndAfter: number
  readonly selectionStartBefore: number
}

interface CompositionBoundaryCase extends CompositionInputChange {
  readonly expectedMarkupValue: string
  readonly expectedMentionId?: string
  readonly expectedPlainTextValue: string
  readonly expectedSelectionStart: number
  readonly expectedTriggerType: string
  readonly initialValue: string
  readonly name: string
}

interface LastChangeState {
  readonly triggerType: string
  readonly plainTextValue: string
  readonly idValue: string
  readonly mentionId: string
}

const emptyChangeState: LastChangeState = {
  triggerType: '',
  plainTextValue: '',
  idValue: '',
  mentionId: '',
}

function ControlledMentionsFixture({ initialValue = '' }: ControlledMentionsFixtureProps) {
  const [value, setValue] = useState(initialValue)
  const [lastChange, setLastChange] = useState<LastChangeState>(emptyChangeState)

  const handleMentionsChange = (change: MentionsInputChangeEvent): void => {
    setValue(change.value)
    setLastChange({
      triggerType: change.trigger.type,
      plainTextValue: change.plainTextValue,
      idValue: change.idValue,
      mentionId: change.mentionId === undefined ? '' : String(change.mentionId),
    })
  }

  return (
    <section>
      <MentionsInput aria-label="Composer" value={value} onMentionsChange={handleMentionsChange}>
        <Mention trigger="@" data={users} />
      </MentionsInput>
      <output data-testid="markup-value">{value}</output>
      <output data-testid="plain-value">{lastChange.plainTextValue}</output>
      <output data-testid="id-value">{lastChange.idValue}</output>
      <output data-testid="trigger-type">{lastChange.triggerType}</output>
      <output data-testid="mention-id">{lastChange.mentionId}</output>
    </section>
  )
}

function InlineAutocompleteFixture() {
  const [value, setValue] = useState('')

  return (
    <section>
      <style>{inlineTypographyStyles}</style>
      <MentionsInput
        aria-label="Inline composer"
        value={value}
        onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
        suggestionsDisplay="inline"
        classNames={{
          control: 'inline-control',
          highlighter: 'inline-highlighter',
          input: 'inline-input',
          inlineSuggestion: 'inline-suggestion',
        }}
      >
        <Mention trigger="@" data={users} />
      </MentionsInput>
    </section>
  )
}

const getComposer = async (): Promise<HTMLTextAreaElement> => {
  const element = await page.getByRole('combobox', { name: 'Composer' }).findElement()

  if (!(element instanceof HTMLTextAreaElement)) {
    throw new TypeError('Expected MentionsInput to render a textarea combobox')
  }

  return element
}

const expectSelection = async (start: number, end = start): Promise<void> => {
  await expect
    .poll(async () => {
      const composer = await getComposer()
      return [composer.selectionStart, composer.selectionEnd]
    })
    .toEqual([start, end])
}

const dispatchSelect = (input: HTMLTextAreaElement): void => {
  input.dispatchEvent(new Event('select', { bubbles: true }))
}

const setNativeValue = (input: HTMLTextAreaElement, value: string): void => {
  const ownDescriptor = Object.getOwnPropertyDescriptor(input, 'value')
  const prototype = Object.getPrototypeOf(input) as HTMLTextAreaElement
  const prototypeDescriptor = Object.getOwnPropertyDescriptor(prototype, 'value')
  const valueSetter = prototypeDescriptor?.set ?? ownDescriptor?.set

  if (valueSetter === undefined) {
    input.value = value
    return
  }

  valueSetter.call(input, value)
}

const dispatchComposingInput = (input: HTMLTextAreaElement, data: string): void => {
  input.dispatchEvent(
    new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      data,
      inputType: 'insertCompositionText',
      isComposing: true,
    })
  )
}

const dispatchCompositionInputChange = async (
  input: HTMLTextAreaElement,
  { data, nextPlainTextValue, selectionEndAfter, selectionStartBefore }: CompositionInputChange
): Promise<void> => {
  input.focus()
  input.setSelectionRange(selectionStartBefore, selectionStartBefore)
  dispatchSelect(input)

  await expectSelection(selectionStartBefore)

  input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
  setNativeValue(input, nextPlainTextValue)
  input.setSelectionRange(selectionEndAfter, selectionEndAfter)
  dispatchComposingInput(input, data)
  input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data }))
}

describe('MentionsInput browser caret and IME behavior', () => {
  it('selects a keyboard suggestion with native caret placement', async () => {
    await renderBrowser(<ControlledMentionsFixture />)

    const composerLocator = page.getByRole('combobox', { name: 'Composer' })
    await userEvent.type(composerLocator, '@fi')

    await expect.element(page.getByRole('option', { name: 'First entry' })).toBeVisible()

    await userEvent.keyboard('{Enter}')

    await expect
      .element(page.getByTestId('markup-value'))
      .toHaveTextContent('@[First entry](first)')
    await expect.element(page.getByTestId('plain-value')).toHaveTextContent('First entry')
    await expect.element(page.getByTestId('id-value')).toHaveTextContent('first')
    await expect.element(page.getByTestId('trigger-type')).toHaveTextContent('mention-add')
    await expect.element(page.getByTestId('mention-id')).toHaveTextContent('first')
    await expect.element(composerLocator).toHaveValue('First entry')
    await expectSelection('First entry'.length)
  })

  it('positions portal suggestions near the composer after Strict Mode effect replay', async () => {
    await renderBrowser(
      <React.StrictMode>
        <main>
          <style>{browserLayoutStyles}</style>
          <div style={{ height: 1200 }} aria-hidden="true" />
          <ControlledMentionsFixture />
          <div style={{ height: 2400 }} aria-hidden="true" />
        </main>
      </React.StrictMode>
    )

    const composerLocator = page.getByRole('combobox', { name: 'Composer' })
    await userEvent.type(composerLocator, '@fi')

    const option = page.getByRole('option', { name: 'First entry' })
    await expect.element(option).toBeVisible()

    await expect
      .poll(async () => {
        const composer = await getComposer()
        const optionElement = await option.findElement()
        const composerRect = composer.getBoundingClientRect()
        const optionRect = optionElement.getBoundingClientRect()

        const distanceFromComposer = optionRect.top - composerRect.bottom

        return distanceFromComposer > -100 && distanceFromComposer < 200
      })
      .toBe(true)
  })

  it('keeps inline autocomplete typography aligned with the measured input text', async () => {
    await renderBrowser(<InlineAutocompleteFixture />)

    const composerLocator = page.getByRole('combobox', { name: 'Inline composer' })
    await userEvent.type(composerLocator, '@fi')

    await expect
      .poll(async () => {
        const inlineElement = document.querySelector<HTMLElement>('[data-slot="inline-suggestion"]')
        const highlighter = document.querySelector<HTMLElement>('[data-slot="highlighter"]')
        const highlighterText = highlighter?.querySelector<HTMLElement>('span')

        if (
          inlineElement === null ||
          highlighter === null ||
          highlighterText === null ||
          highlighterText === undefined
        ) {
          return null
        }

        const inlineRect = inlineElement.getBoundingClientRect()
        const textRect = highlighterText.getBoundingClientRect()
        const highlighterLineHeight = getComputedStyle(highlighter).lineHeight
        const leadingOffset = Math.max(
          0,
          (Number.parseFloat(highlighterLineHeight) - textRect.height) / 2
        )

        return {
          inlineLineHeight: getComputedStyle(inlineElement).lineHeight,
          highlighterLineHeight,
          leadingAdjustedTop: Math.abs(inlineRect.top - textRect.top + leadingOffset) < 0.5,
        }
      })
      .toEqual({
        inlineLineHeight: '34px',
        highlighterLineHeight: '34px',
        leadingAdjustedTop: true,
      })
  })

  it('restores the caret when real typing edits inside mention text', async () => {
    await renderBrowser(<ControlledMentionsFixture initialValue="Hello @[First entry](first)!" />)

    const composer = await getComposer()
    const insertionPoint = 'Hello Fi'.length
    composer.focus()
    composer.setSelectionRange(insertionPoint, insertionPoint)
    dispatchSelect(composer)

    await expectSelection(insertionPoint)

    await userEvent.keyboard('x')

    await expect.element(page.getByTestId('trigger-type')).toHaveTextContent('mention-remove')
    await expect.element(page.getByTestId('plain-value')).toHaveTextContent('Hello x!')
    await expectSelection('Hello '.length + 'x'.length)
  })

  it.each([
    {
      name: 'before a mention start',
      initialValue: 'Hi @[First entry](first)!',
      data: '\u65B0',
      nextPlainTextValue: 'Hi \u65B0First entry!',
      selectionStartBefore: 'Hi '.length,
      selectionEndAfter: 'Hi \u65B0'.length,
      expectedMarkupValue: 'Hi \u65B0@[First entry](first)!',
      expectedPlainTextValue: 'Hi \u65B0First entry!',
      expectedSelectionStart: 'Hi \u65B0'.length,
      expectedTriggerType: 'input',
    },
    {
      name: 'after a mention end',
      initialValue: 'Hi @[First entry](first)!',
      data: '\u65B0',
      nextPlainTextValue: 'Hi First entry\u65B0!',
      selectionStartBefore: 'Hi First entry'.length,
      selectionEndAfter: 'Hi First entry\u65B0'.length,
      expectedMarkupValue: 'Hi @[First entry](first)\u65B0!',
      expectedPlainTextValue: 'Hi First entry\u65B0!',
      expectedSelectionStart: 'Hi First entry\u65B0'.length,
      expectedTriggerType: 'input',
    },
    {
      name: 'inside mention display text',
      initialValue: 'Hi @[First entry](first)!',
      data: '\u65B0',
      nextPlainTextValue: 'Hi Fi\u65B0rst entry!',
      selectionStartBefore: 'Hi Fi'.length,
      selectionEndAfter: 'Hi Fi\u65B0'.length,
      expectedMarkupValue: 'Hi \u65B0!',
      expectedMentionId: 'first',
      expectedPlainTextValue: 'Hi \u65B0!',
      expectedSelectionStart: 'Hi \u65B0'.length,
      expectedTriggerType: 'mention-remove',
    },
    {
      name: 'near an existing mention with decomposed text',
      initialValue: 'Hi @[First entry](first) cafe',
      data: '\u0301',
      nextPlainTextValue: 'Hi First entry cafe\u0301',
      selectionStartBefore: 'Hi First entry cafe'.length,
      selectionEndAfter: 'Hi First entry cafe\u0301'.length,
      expectedMarkupValue: 'Hi @[First entry](first) cafe\u0301',
      expectedPlainTextValue: 'Hi First entry cafe\u0301',
      expectedSelectionStart: 'Hi First entry cafe\u0301'.length,
      expectedTriggerType: 'input',
    },
  ] satisfies CompositionBoundaryCase[])(
    'applies composition input at mention boundaries: $name',
    async ({
      data,
      expectedMarkupValue,
      expectedMentionId = '',
      expectedPlainTextValue,
      expectedSelectionStart,
      expectedTriggerType,
      initialValue,
      nextPlainTextValue,
      selectionEndAfter,
      selectionStartBefore,
    }) => {
      await renderBrowser(<ControlledMentionsFixture initialValue={initialValue} />)

      const composer = await getComposer()
      await dispatchCompositionInputChange(composer, {
        data,
        nextPlainTextValue,
        selectionEndAfter,
        selectionStartBefore,
      })

      await expect.element(page.getByTestId('trigger-type')).toHaveTextContent(expectedTriggerType)
      await expect.element(page.getByTestId('markup-value')).toHaveTextContent(expectedMarkupValue)
      await expect
        .element(page.getByTestId('plain-value'))
        .toHaveTextContent(expectedPlainTextValue)
      await expect.element(page.getByTestId('mention-id')).toHaveTextContent(expectedMentionId)
      await expect
        .element(page.getByRole('combobox', { name: 'Composer' }))
        .toHaveValue(expectedPlainTextValue)
      await expectSelection(expectedSelectionStart)
    }
  )
})

describe('MentionsInput browser line breaks the control holds otherwise', () => {
  // The display transform adds a line break a textarea holds as `\n` and an input drops.
  function LineBreakFixture({
    singleLine,
    onValue,
  }: {
    readonly singleLine: boolean
    readonly onValue: (value: string) => void
  }) {
    const [value, setValue] = useState('@XYZ')
    return (
      <MentionsInput
        aria-label="Composer"
        singleLine={singleLine}
        value={value}
        onMentionsChange={(change) => {
          onValue(change.value)
          setValue(change.value)
        }}
      >
        <Mention
          trigger="@"
          data={[{ id: 'ada', display: 'Ada' }]}
          displayTransform={(_id, display) => `${display}\r\n`}
        />
      </MentionsInput>
    )
  }

  it.each([
    ['a textarea', false, 'Ada\n'],
    ['an input', true, 'Ada'],
  ] as const)(
    'puts the caret after a picked mention whose display ends in a line break in %s, and types there',
    async (_name, singleLine, shownMention) => {
      const values: string[] = []
      await renderBrowser(
        <LineBreakFixture singleLine={singleLine} onValue={(value) => values.push(value)} />
      )

      const control = await page.getByRole('combobox', { name: 'Composer' }).findElement()
      if (!(control instanceof HTMLTextAreaElement || control instanceof HTMLInputElement)) {
        throw new TypeError('Expected MentionsInput to render a text control')
      }
      control.focus()
      control.setSelectionRange(1, 1)
      control.dispatchEvent(new Event('select', { bubbles: true }))
      await expect.element(page.getByRole('option', { name: 'Ada' })).toBeVisible()
      await userEvent.keyboard('{Enter}')

      await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)XYZ')
      expect(control.value).toBe(`${shownMention}XYZ`)
      await expect.poll(() => control.selectionStart).toBe(shownMention.length)

      await userEvent.keyboard('!')
      await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)!XYZ')
      await expect.poll(() => control.selectionStart).toBe(`${shownMention}!`.length)
    }
  )

  function ValueFixture({
    initialValue,
    onValue,
    singleLine = false,
    suggestionsDisplay,
    displayTransform,
    inputRef,
    trigger = '@',
    setValueRef,
  }: {
    readonly initialValue: string
    readonly onValue: (value: string) => void
    readonly singleLine?: boolean
    readonly suggestionsDisplay?: 'inline'
    readonly displayTransform?: (id: string, display: string) => string
    readonly inputRef?: React.Ref<MentionsInputHandle>
    readonly trigger?: string | RegExp
    // Set to change the value as a parent would.
    readonly setValueRef?: { current: ((value: string) => void) | null }
  }) {
    const [value, setValue] = useState(initialValue)
    if (setValueRef !== undefined) {
      setValueRef.current = setValue
    }
    return (
      <MentionsInput
        ref={inputRef}
        aria-label="Composer"
        singleLine={singleLine}
        suggestionsDisplay={suggestionsDisplay}
        value={value}
        onMentionsChange={(change) => {
          onValue(change.value)
          setValue(change.value)
        }}
      >
        <Mention
          trigger={trigger}
          data={[{ id: 'ada', display: 'Ada' }]}
          displayTransform={displayTransform}
        />
      </MentionsInput>
    )
  }

  const focusControlAt = async (caret: number) => {
    const control = await page.getByRole('combobox', { name: 'Composer' }).findElement()
    if (!(control instanceof HTMLTextAreaElement || control instanceof HTMLInputElement)) {
      throw new TypeError('Expected MentionsInput to render a text control')
    }
    control.focus()
    control.setSelectionRange(caret, caret)
    control.dispatchEvent(new Event('select', { bubbles: true }))
    return control
  }

  it('keeps a line break typed after a lone \\r a line break of its own', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture initialValue={'A\rB'} onValue={(value) => values.push(value)} />
    )

    const control = await focusControlAt(2)
    expect(control.value).toBe('A\nB')
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('A\r\n\nB')
    expect(control.value).toBe('A\n\nB')
    await expect.poll(() => control.selectionStart).toBe(3)
  })

  it('accepts an inline hint typed after a \\r\\n', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue={'@[Ada](ada)\r\n'}
        suggestionsDisplay="inline"
        onValue={(value) => values.push(value)}
      />
    )

    await focusControlAt('Ada\n'.length)
    await userEvent.keyboard('@a')
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\r\n@[Ada](ada)')
  })

  it.each(['insertText', 'typing'] as const)(
    'keeps a mention an input shows after a dropped line break, %s before it',
    async (edit) => {
      const values: string[] = []
      const ref = React.createRef<MentionsInputHandle>()
      await renderBrowser(
        <ValueFixture
          initialValue="@[Ada](ada)"
          singleLine
          displayTransform={(_id, display) => `\n${display}`}
          inputRef={ref}
          onValue={(value) => values.push(value)}
        />
      )

      const control = await focusControlAt(0)
      expect(control.value).toBe('Ada')
      if (edit === 'insertText') {
        ref.current?.insertText('X')
      } else {
        await userEvent.keyboard('X')
      }

      await expect.poll(() => values.at(-1)).toBe('X@[Ada](ada)')
      await expect.poll(() => control.selectionStart).toBe(1)
    }
  )

  it('adds no line break for a \\r inside a mention a line break typed in it removes', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue={'Hi @[Ada\rBob](ada) end'}
        onValue={(value) => values.push(value)}
      />
    )

    const control = await focusControlAt('Hi Ada\n'.length)
    expect(control.value).toBe('Hi Ada\nBob end')
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('Hi \n end')
    await expect.poll(() => control.value).toBe('Hi \n end')
    await expect.poll(() => control.selectionStart).toBe('Hi \n'.length)
  })

  it.each(['Bob', 'Bobby'])(
    'puts the caret after a line break typed in a mention %s that follows a lone \\r',
    async (display) => {
      const values: string[] = []
      await renderBrowser(
        <ValueFixture
          initialValue={`A\r@[${display}](bob) suffix`}
          onValue={(value) => values.push(value)}
        />
      )

      const control = await focusControlAt('A\nB'.length)
      await userEvent.keyboard('{Enter}')

      await expect.poll(() => values.at(-1)).toBe('A\r\n\n suffix')
      await expect.poll(() => control.value).toBe('A\n\n suffix')
      await expect.poll(() => control.selectionStart).toBe('A\n\n'.length)
    }
  )

  // Reads a query only before a line break or at the end, as an input drops both.
  const beforeLineBreak = /(@([a-z]+))(?=\n|$)/

  it('accepts an inline hint at the caret an input shows before a line break it dropped', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue={'@a\n'}
        singleLine
        suggestionsDisplay="inline"
        trigger={beforeLineBreak}
        onValue={(value) => values.push(value)}
      />
    )

    const control = await focusControlAt(2)
    expect(control.value).toBe('@a')
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\n')
  })

  it('draws an inline hint where an input shows the caret, also before a dropped line break', async () => {
    const hintLeft = async (initialValue: string): Promise<number> => {
      const { unmount } = await renderBrowser(
        <ValueFixture
          initialValue={initialValue}
          singleLine
          suggestionsDisplay="inline"
          trigger={beforeLineBreak}
          onValue={() => {}}
        />
      )
      const control = await focusControlAt(2)
      await expect.element(page.getByText('da', { exact: true })).toBeVisible()
      const left = () =>
        (document.querySelector('[data-slot="inline-suggestion"]')?.getBoundingClientRect().left ??
          0) - control.getBoundingClientRect().left
      // Once it is measured, the hint is past the `@a` the input shows.
      await expect.poll(left).toBeGreaterThan(10)
      const measured = left()
      await unmount()
      return measured
    }

    const atEnd = await hintLeft('@a')
    expect(Math.abs((await hintLeft('@a\n')) - atEnd)).toBeLessThan(1)
  })

  it('rejects an inline hint whose query the value no longer reads at the caret', async () => {
    const values: string[] = []
    const setValueRef: { current: ((value: string) => void) | null } = { current: null }
    await renderBrowser(
      <ValueFixture
        initialValue={'\n@a'}
        singleLine
        suggestionsDisplay="inline"
        setValueRef={setValueRef}
        onValue={(value) => values.push(value)}
      />
    )

    const control = await focusControlAt(2)
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    flushSync(() => {
      setValueRef.current?.('@a\n\n')
    })
    expect(control.value).toBe('@a')
    await userEvent.keyboard('{Enter}')

    expect(values).toEqual([])
  })

  it('keeps the caret after a character an IME replaces in a mention, and the mention before', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue="@[Ada](ada)@[Bob](bob)Z"
        onValue={(value) => values.push(value)}
      />
    )

    const control = (await focusControlAt('AdaB'.length)) as HTMLTextAreaElement
    // Each update reports the same caret, as one replacing a character does.
    const compose = (text: string, data: string) => {
      setNativeValue(control, text)
      control.setSelectionRange(4, 4)
      dispatchComposingInput(control, data)
    }
    control.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
    compose('Ada\u1E02obZ', '\u1E02')
    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\u1E02Z')
    await expect.poll(() => control.selectionStart).toBe('Ada\u1E02'.length)

    compose('Ada\u1E04Z', '\u1E04')
    control.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '\u1E04' }))

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\u1E04Z')
  })

  it('types a line break where the query of an inline hint ends before the caret', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue="@a!"
        suggestionsDisplay="inline"
        trigger={/(@([a-z]+))!$/}
        onValue={(value) => values.push(value)}
      />
    )

    await focusControlAt('@a!'.length)
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@a!\n')
    expect(page.getByText('da', { exact: true }).query()).toBeNull()
  })

  it('accepts a hint an edit read where its range takes in the line breaks an input hides', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue={'@a\n\nZ'}
        singleLine
        suggestionsDisplay="inline"
        trigger={/(@([a-z]+)\n+)$/}
        onValue={(value) => values.push(value)}
      />
    )

    await focusControlAt(2)
    await userEvent.keyboard('{Delete}')
    await expect.poll(() => values.at(-1)).toBe('@a\n\n')
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)')
  })

  it('accepts the inline hint of a trigger that matches between line breaks an input hides', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue={'@a\n\nZ'}
        singleLine
        suggestionsDisplay="inline"
        trigger={/(@([a-z]+))\n$/}
        onValue={(value) => values.push(value)}
      />
    )

    await focusControlAt(2)
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\n\nZ')
  })

  it('accepts an inline hint in a form once a new value drops a line break before it', async () => {
    const values: string[] = []
    const setValueRef: { current: ((value: string) => void) | null } = { current: null }
    const onSubmit = vi.fn((event: React.FormEvent) => {
      event.preventDefault()
    })
    await renderBrowser(
      <form onSubmit={onSubmit}>
        <ValueFixture
          initialValue={'@a\n\nZ'}
          singleLine
          suggestionsDisplay="inline"
          trigger={/(@([a-z]+))\n+$/}
          setValueRef={setValueRef}
          onValue={(value) => values.push(value)}
        />
      </form>
    )

    // The input shows `@aZ` with the caret after `@a` before and after the new value.
    await focusControlAt(2)
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    flushSync(() => {
      setValueRef.current?.('@a\nZ')
    })
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\nZ')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('accepts the inline hint a deletion shows between line breaks an input hides', async () => {
    const values: string[] = []
    await renderBrowser(
      <ValueFixture
        initialValue={'@a\nZ\n'}
        singleLine
        suggestionsDisplay="inline"
        trigger={/(@([a-z]+))\n$/}
        onValue={(value) => values.push(value)}
      />
    )

    await focusControlAt(2)
    await userEvent.keyboard('{Delete}')
    await expect.poll(() => values.at(-1)).toBe('@a\n\n')
    await expect.element(page.getByText('da', { exact: true })).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => values.at(-1)).toBe('@[Ada](ada)\n\n')
  })
})

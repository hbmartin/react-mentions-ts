import { createRef } from 'react'
import { flushSync } from 'react-dom'
import { userEvent } from 'vitest/browser'
import {
  Mention,
  MentionsInput,
  createPlainTextSerializer,
  type MentionsInputHandle,
  type MentionsInputProps,
  type RejectedPick,
} from '../../src'
import { renderBrowser } from './render'

// The key that picks a suggestion the serializer can't store, in a real browser, where
// the key's native action (a line break, a form submission, a focus move) can follow.

async function paint(count = 4) {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame)
}

const fixtures = {
  // `#news` + `ice` would read back as `#newsice`: the pick runs into the next word.
  overlay: {
    value: '#topic @alice',
    caret: 10,
    children: [
      <Mention
        key="tag"
        definition={{ kind: 'tag', serializer: createPlainTextSerializer('#') }}
        trigger={/(#([^#]*))$/}
        data={() => [{ id: 'news', display: 'News' }]}
      />,
      <Mention
        key="user"
        definition={{ kind: 'user', serializer: createPlainTextSerializer('@') }}
        trigger="@"
        data={[{ id: 'alice', display: 'Alice' }]}
      />,
    ],
    private: /news|ice|topic/i,
  },
  // `@[A](da](ada)` reads back with the id `da](ada`: the `](` in the display ends it.
  inline: {
    value: 'hi @a there',
    caret: 5,
    children: <Mention trigger="@" data={[{ id: 'ada', display: 'A](da' }]} />,
    private: /ada|there/i,
  },
}

/** Runs `body` with every error sent to reportError kept in `errors`, and out of the runner. */
async function collectingErrors<T>(
  errors: string[],
  body: () => Promise<T>,
  handle?: () => void
): Promise<T> {
  // reportError dispatches an ErrorEvent at window: keep it from the test runner's handler.
  const onError = (event: ErrorEvent) => {
    errors.push(String(event.error))
    event.preventDefault()
    event.stopImmediatePropagation()
    handle?.()
  }
  window.addEventListener('error', onError, true)
  try {
    return await body()
  } finally {
    window.removeEventListener('error', onError, true)
  }
}

async function press(
  key: 'Enter' | 'Tab' | 'ArrowRight',
  {
    singleLine = false,
    rejectedPickKey,
  }: Pick<MentionsInputProps, 'singleLine' | 'rejectedPickKey'>
) {
  const inline = key === 'ArrowRight'
  const fixture = inline ? fixtures.inline : fixtures.overlay
  const edits: string[] = []
  const keys: string[] = []
  let submits = 0
  const errors: string[] = []
  return collectingErrors(errors, async () => {
    await renderBrowser(
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submits += 1
        }}
      >
        <MentionsInput
          defaultValue={fixture.value}
          singleLine={singleLine}
          suggestionsDisplay={inline ? 'inline' : 'overlay'}
          rejectedPickKey={rejectedPickKey}
          onKeyDown={(event) => keys.push(event.key)}
          onMentionsChange={(change) => edits.push(change.value)}
        >
          {fixture.children}
        </MentionsInput>
        <button type="submit">Send</button>
      </form>
    )
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input')!
    input.focus()
    input.setSelectionRange(fixture.caret, fixture.caret)
    input.ownerDocument.dispatchEvent(new Event('selectionchange'))
    await expect
      .poll(() =>
        document.querySelector(inline ? '[data-slot="inline-suggestion"]' : '[role="option"]')
      )
      .not.toBeNull()
    await userEvent.keyboard(`{${key}}`)
    await paint()
    expect(errors).toHaveLength(1)
    expect(errors[0]).not.toMatch(fixture.private)
    return {
      value: input.value,
      caret: input.selectionStart,
      focused: document.activeElement === input,
      edits,
      keys,
      submits,
      fixture,
    }
  })
}

describe.each([false, true])('a rejected pick (singleLine: %s)', (singleLine) => {
  it.each(['Enter', 'Tab', 'ArrowRight'] as const)(
    'ends the %s by default, as a successful pick does',
    async (key) => {
      const { fixture, ...after } = await press(key, { singleLine })
      expect(after).toEqual({
        value: fixture.value,
        caret: fixture.caret,
        focused: true,
        edits: [],
        keys: [],
        submits: 0,
      })
    }
  )

  it('lets the Enter go on with "native"', async () => {
    const { fixture, ...after } = await press('Enter', { singleLine, rejectedPickKey: 'native' })
    const { value, caret } = fixture
    expect(after.keys).toEqual(['Enter'])
    if (singleLine) {
      expect([after.value, after.submits]).toEqual([value, 1])
    } else {
      expect([after.value, after.submits]).toEqual([
        `${value.slice(0, caret)}\n${value.slice(caret)}`,
        0,
      ])
    }
  })

  it('lets the Tab go on with "native"', async () => {
    const after = await press('Tab', { singleLine, rejectedPickKey: 'native' })
    expect([after.keys, after.focused, document.activeElement?.textContent]).toEqual([
      ['Tab'],
      false,
      'Send',
    ])
  })

  it('lets the ArrowRight go on with "native"', async () => {
    const { fixture, ...after } = await press('ArrowRight', {
      singleLine,
      rejectedPickKey: 'native',
    })
    expect([after.keys, after.value, after.caret]).toEqual([
      ['ArrowRight'],
      fixture.value,
      fixture.caret + 1,
    ])
  })
})

const suggestion = () => document.querySelector('[data-slot="inline-suggestion"], [role="option"]')

describe.each(['overlay', 'inline'] as const)('a key over an %s suggestion', (display) => {
  // `A](da` can't be stored, so its pick is rejected; `Ada` can.
  const setup = async ({ value, caret }: { value: string; caret: number }, name: string) => {
    const ref = createRef<MentionsInputHandle>()
    const edits: string[] = []
    // What onKeyDown receives, and whether the input had already cancelled it.
    const keys: [string, boolean][] = []
    await renderBrowser(
      <>
        <MentionsInput
          ref={ref}
          defaultValue={value}
          suggestionsDisplay={display}
          onKeyDown={(event) => keys.push([event.key, event.defaultPrevented])}
          onMentionsChange={(change) => edits.push(change.value)}
        >
          <Mention trigger="@" data={[{ id: 'ada', display: name }]} />
        </MentionsInput>
        <button type="button">Next</button>
      </>
    )
    const input = document.querySelector<HTMLTextAreaElement>('textarea')!
    input.focus()
    input.setSelectionRange(caret, caret)
    input.ownerDocument.dispatchEvent(new Event('selectionchange'))
    return { input, ref, edits, keys }
  }

  it('consumes one Tab for a rejected pick, also after insertText', async () => {
    const errors: string[] = []
    await collectingErrors(errors, async () => {
      const { input, ref } = await setup({ value: '', caret: 0 }, 'A](da')
      ref.current?.insertText('@a')
      await expect.poll(suggestion).not.toBeNull()
      await userEvent.keyboard('{Tab}')
      await paint()
      expect(document.activeElement).toBe(input)
      expect(suggestion()).toBeNull()
      await userEvent.keyboard('{Tab}')
      await paint()
      expect(document.activeElement?.textContent).toBe('Next')
    })
    expect(errors).toHaveLength(1)
  })

  it('hands a rejected pick to onRejectedPick, and reports no error', async () => {
    const errors: string[] = []
    const picks: RejectedPick[] = []
    const input = await collectingErrors(errors, async () => {
      await renderBrowser(
        <MentionsInput
          defaultValue="hi @a there"
          suggestionsDisplay={display}
          onRejectedPick={(pick) => picks.push(pick)}
        >
          <Mention trigger="@" data={[{ id: 'ada', display: 'A](da' }]} />
        </MentionsInput>
      )
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!
      textarea.focus()
      textarea.setSelectionRange(5, 5)
      textarea.ownerDocument.dispatchEvent(new Event('selectionchange'))
      await expect.poll(suggestion).not.toBeNull()
      await userEvent.keyboard('{Enter}')
      await paint()
      return textarea
    })

    expect(errors).toHaveLength(0)
    expect(picks).toEqual([
      {
        kind: '@',
        choice: { id: 'ada', display: 'A](da' },
        reason: 'display',
        error: expect.any(TypeError),
      },
    ])
    expect([input.value, document.activeElement, suggestion()]).toEqual([
      'hi @a there',
      input,
      null,
    ])
  })

  it.each(['Enter', 'Tab'])(
    'keeps the query that an error handler opens when it rejects the %s',
    async (key) => {
      const ref = createRef<MentionsInputHandle>()
      const errors: string[] = []
      const body = async () => {
        await renderBrowser(
          <MentionsInput ref={ref} defaultValue="@a" suggestionsDisplay={display}>
            <Mention
              trigger="@"
              data={async (query: string) => [
                query === 'ab'
                  ? { id: 'abi', display: 'Abigail' }
                  : { id: 'ada', display: 'A](da' },
              ]}
            />
          </MentionsInput>
        )
        const input = document.querySelector<HTMLTextAreaElement>('textarea')!
        input.focus()
        input.setSelectionRange(2, 2)
        input.ownerDocument.dispatchEvent(new Event('selectionchange'))
        await expect.poll(suggestion).not.toBeNull()
        await userEvent.keyboard(`{${key}}`)
        await paint()
        expect([input.value, document.activeElement]).toEqual(['@ab', input])
        await expect.poll(() => suggestion()?.textContent).toMatch(/igail$/)
      }
      await collectingErrors(errors, body, () => flushSync(() => ref.current?.insertText('b')))
      expect(errors).toHaveLength(1)
    }
  )

  it('keeps the list closed when the key of a rejected pick goes on', async () => {
    const ref = createRef<MentionsInputHandle>()
    const errors: string[] = []
    await collectingErrors(errors, async () => {
      await renderBrowser(
        <MentionsInput
          ref={ref}
          defaultValue=""
          suggestionsDisplay={display}
          rejectedPickKey="native"
          // The app uses the Enter itself, so the text and the caret stay.
          onKeyDown={(event) => event.preventDefault()}
        >
          <Mention trigger="@" data={[{ id: 'ada', display: 'A](da' }]} />
        </MentionsInput>
      )
      // React still owes a select event for the caret this leaves. The Enter delivers it.
      ref.current?.insertText('@a')
      await expect.poll(suggestion).not.toBeNull()
      await userEvent.keyboard('{Enter}')
      await paint()
      expect(suggestion()).toBeNull()
    })
    expect(errors).toHaveLength(1)
  })

  it.each(['Shift', 'Alt'])(
    'leaves %s+Enter to the app when the pick is rejected',
    async (modifier) => {
      const errors: string[] = []
      const keys = await collectingErrors(errors, async () => {
        const editor = await setup({ value: 'hi @a there', caret: 5 }, 'A](da')
        await expect.poll(suggestion).not.toBeNull()
        await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`)
        await paint()
        return editor.keys
      })
      expect(keys).toEqual([
        [modifier, false],
        ['Enter', false],
      ])
      expect(errors).toHaveLength(1)
    }
  )

  it.each(['Shift', 'Alt'])('accepts a valid pick with %s+Enter', async (modifier) => {
    const { edits } = await setup({ value: 'hi @a there', caret: 5 }, 'Ada')
    await expect.poll(suggestion).not.toBeNull()
    await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`)
    await paint()
    expect(edits).toEqual(['hi @[Ada](ada) there'])
  })

  // Many apps send or save with these two, so they pick nothing, whether or not the pick
  // could be stored.
  it.each([
    ['Control', 'Ada'],
    ['Meta', 'Ada'],
    ['Control', 'A](da'],
    ['Meta', 'A](da'],
  ])('leaves %s+Enter to the app, with %s suggested', async (modifier, name) => {
    const errors: string[] = []
    const { input, edits, keys } = await collectingErrors(errors, async () => {
      const editor = await setup({ value: 'hi @a there', caret: 5 }, name)
      await expect.poll(suggestion).not.toBeNull()
      await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`)
      await paint()
      return editor
    })

    expect([input.value, edits]).toEqual(['hi @a there', []])
    expect(keys).toEqual([
      [modifier, false],
      ['Enter', false],
    ])
    expect(errors).toHaveLength(0)
    // The suggestion is still there for a plain Enter.
    expect(suggestion()).not.toBeNull()
  })

  it.each(['Shift', 'Control', 'Alt', 'Meta'])(
    'never accepts with %s+ArrowRight',
    async (modifier) => {
      const { input, edits, keys } = await setup({ value: 'hi @a there', caret: 5 }, 'Ada')
      await expect.poll(suggestion).not.toBeNull()
      await userEvent.keyboard(`{${modifier}>}{ArrowRight}{/${modifier}}`)
      await paint()
      expect([input.value, edits]).toEqual(['hi @a there', []])
      expect(keys).toEqual([
        [modifier, false],
        ['ArrowRight', false],
      ])
      if (modifier === 'Shift') {
        expect([input.selectionStart, input.selectionEnd]).toEqual([5, 6])
      }
    }
  )
})

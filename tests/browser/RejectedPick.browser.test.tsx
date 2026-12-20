import { userEvent } from 'vitest/browser'
import {
  Mention,
  MentionsInput,
  createPlainTextSerializer,
  type MentionsInputProps,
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
  // `@[A]da](ada)` reads back as no mention: the display holds the closing bracket.
  inline: {
    value: 'hi @a there',
    caret: 5,
    children: <Mention trigger="@" data={[{ id: 'ada', display: 'A]da' }]} />,
    private: /ada|there/i,
  },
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
  // reportError dispatches an ErrorEvent at window: keep it from the test runner's handler.
  const onError = (event: ErrorEvent) => {
    errors.push(String(event.error))
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('error', onError, true)
  try {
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
  } finally {
    window.removeEventListener('error', onError, true)
  }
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

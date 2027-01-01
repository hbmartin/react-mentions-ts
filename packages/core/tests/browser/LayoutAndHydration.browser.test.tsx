import { useCallback, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { commands, page, userEvent } from 'vitest/browser'
import { Mention, MentionsInput, createMarkupSerializer } from '../../src'
import type {
  MentionSerializer,
  MentionsInputChangeEvent,
  MentionsInputHandle,
  MentionsInputProps,
} from '../../src'
import type { InputElement } from '../../src/types'
import { renderBrowser } from './render'

// What the first app built on the 7 beta reported, measured in a real browser: the numbers in
// these tests are the report's.

const users = [
  { id: 'alice', display: 'Alice' },
  { id: 'bob', display: 'Bob' },
  { id: 'carol', display: 'Carol' },
]

const styles: HTMLStyleElement[] = []

const addStylesheet = (css: string): void => {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  styles.push(style)
}

afterEach(async () => {
  for (const style of styles.splice(0)) {
    style.remove()
  }
  await page.viewport(414, 896)
})

const composerCss = (lineHeight: string): string => `
body { margin: 0; }
.composer { margin: 0 20px; position: relative; width: 340px; }
.composer-input,
.composer-highlighter {
  border: 1px solid gray;
  box-sizing: border-box;
  font: 14px/${lineHeight} Arial, sans-serif;
  padding: 8px;
  width: 100%;
}
.composer-list { background: white; border: 1px solid gray; box-sizing: border-box; }
`

const classNames = {
  input: 'composer-input',
  highlighter: 'composer-highlighter',
  suggestions: 'composer-list',
}

type ComposerProps = Partial<MentionsInputProps> & {
  readonly ref?: Ref<MentionsInputHandle>
  readonly initialValue?: string
  readonly onChanged?: (change: MentionsInputChangeEvent) => void
}

const Composer = ({ initialValue = '', onChanged, ...props }: ComposerProps) => {
  const [value, setValue] = useState(initialValue)

  return (
    <MentionsInput
      aria-label="Composer"
      className="composer"
      classNames={classNames}
      value={value}
      onMentionsChange={(change) => {
        onChanged?.(change)
        setValue(change.value)
      }}
      {...props}
    >
      <Mention trigger="@" data={users} />
    </MentionsInput>
  )
}

/** The `useEvent` of React's RFC, which sets its handler in a layout effect and throws sooner. */
const useEvent = <Args extends unknown[]>(handler: (...args: Args) => void) => {
  const latest = useRef<(...args: Args) => void>(() => {
    throw new Error('Called before the layout effect that sets the handler')
  })
  useLayoutEffect(() => {
    latest.current = handler
  })
  return useCallback((...args: Args) => latest.current(...args), [])
}

const ComposerWithEventHandler = ({ onChanged }: Pick<ComposerProps, 'onChanged'>) => {
  const [value, setValue] = useState('')
  const onChange = useEvent((change: MentionsInputChangeEvent) => {
    onChanged?.(change)
    setValue(change.value)
  })

  return (
    <MentionsInput
      aria-label="Composer"
      className="composer"
      classNames={classNames}
      value={value}
      onMentionsChange={onChange}
    >
      <Mention trigger="@" data={users} />
    </MentionsInput>
  )
}

const composer = () => page.getByRole('combobox', { name: 'Composer' })

const slot = (name: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
  if (element === null) {
    throw new Error(`No ${name} slot is rendered`)
  }
  return element
}

const placedList = async (): Promise<DOMRect> => {
  await expect.element(page.getByRole('option', { name: 'Alice' })).toBeVisible()
  const suggestions = slot('suggestions')
  await expect.poll(() => suggestions.style.top).not.toBe('')
  return suggestions.getBoundingClientRect()
}

type DialogComposerProps = {
  readonly modal?: boolean
  readonly host?: 'pending' | 'mounted'
}

const DialogComposer = ({ modal = true, host }: DialogComposerProps) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (modal) {
      dialog.current!.showModal()
    } else {
      dialog.current!.show()
    }
  }, [modal])

  return (
    <dialog ref={dialog} aria-label="Compose message">
      <Composer suggestionsPortalHost={host === undefined ? undefined : () => target} />
      {host === 'mounted' && <div ref={setTarget} data-portal-host />}
    </dialog>
  )
}

describe('suggestions inside a native dialog', () => {
  it.each([undefined, 'pending'] as const)(
    'can pick a suggestion in a modal with host %s',
    async (host) => {
      addStylesheet(composerCss('20px'))
      const { container } = await renderBrowser(<DialogComposer host={host} />)
      await userEvent.type(composer(), '@')
      await placedList()

      expect(slot('suggestions').parentElement).toBe(container.querySelector('.composer'))
      await userEvent.click(page.getByRole('option', { name: 'Alice' }))
      await expect.element(composer()).toHaveValue('Alice')
    }
  )

  it('remeasures the open list when its modal host mounts', async () => {
    addStylesheet(composerCss('20px'))
    const { container, rerender } = await renderBrowser(<DialogComposer host="pending" />)
    await userEvent.type(composer(), '@')
    const before = await placedList()
    expect(slot('suggestions').parentElement).toBe(container.querySelector('.composer'))

    await rerender(<DialogComposer host="mounted" />)
    await expect
      .poll(() => slot('suggestions').parentElement)
      .toBe(container.querySelector('[data-portal-host]'))
    const after = await placedList()
    expect(after.top).toBeCloseTo(before.top, 0)
    expect(slot('suggestions').style.position).toBe('fixed')
    await userEvent.click(page.getByRole('option', { name: 'Alice' }))
    await expect.element(composer()).toHaveValue('Alice')
  })

  it('keeps the body fallback for a nonmodal dialog', async () => {
    addStylesheet(composerCss('20px'))
    await renderBrowser(<DialogComposer modal={false} host="pending" />)
    await userEvent.type(composer(), '@')
    await placedList()

    expect(slot('suggestions').parentElement).toBe(document.body)
  })
})

describe('suggestions with a max-width, in an input wider than that', () => {
  it('open beside the caret, moved left only as far as the screen asks', async () => {
    await page.viewport(380, 700)
    addStylesheet(`${composerCss('22.75px')} .composer-list { max-width: 200px; }`)
    await renderBrowser(<Composer />)

    // Far enough along the line that a 200px list no longer fits to the right of the caret.
    await userEvent.type(composer(), 'thanks for the review ok @')
    const list = await placedList()
    const caret = document.querySelector('[data-mentions-caret]')!.getBoundingClientRect()
    const viewportWidth = document.documentElement.clientWidth

    expect(list.width).toBe(200)
    expect(list.right).toBeLessThanOrEqual(viewportWidth)
    // The list has to move, but only by what it is too wide for: placed by the 340px of the
    // input, it opened 158px to the left of the caret.
    const needed = caret.left + 200 - viewportWidth
    expect(needed).toBeGreaterThan(0)
    expect(needed).toBeLessThan(40)
    expect(caret.left - list.left).toBeCloseTo(needed, 0)
  })
})

describe('suggestions opened above the caret', () => {
  it.each(['22.75px', '40px'])('clear a line that is %s tall', async (lineHeight) => {
    addStylesheet(composerCss(lineHeight))
    await renderBrowser(
      <div style={{ paddingTop: 300 }}>
        <Composer suggestionsPlacement="above" />
      </div>
    )

    await userEvent.type(composer(), '@')
    const list = await placedList()
    const input = slot('input').getBoundingClientRect()
    // The first line starts below the input's border and padding.
    const lineTop = input.top + 1 + 8

    expect(list.bottom).toBeLessThanOrEqual(lineTop + 0.5)
    expect(lineTop - list.bottom).toBeLessThan(2)
  })
})

describe('a textarea that resizes itself up to a max-height', () => {
  it('scrolls once its text no longer fits', async () => {
    addStylesheet(`${composerCss('20px')} .composer-input { max-height: 80px; }`)
    await renderBrowser(<Composer autoResize />)
    const input = slot('input')

    await userEvent.type(composer(), 'one{Enter}two')
    // While the text fits, no scrollbar comes and goes as the height follows the text.
    expect(getComputedStyle(input).overflowY).toBe('hidden')
    expect(input.getBoundingClientRect().height).toBe(58)

    await userEvent.type(composer(), '{Enter}three{Enter}four{Enter}five{Enter}six')
    expect(input.getBoundingClientRect().height).toBe(80)
    expect(input.scrollHeight).toBeGreaterThan(input.clientHeight)
    // The textarea's own overflow again, with no `overflow: auto !important` from the app.
    expect(input.style.overflowY).toBe('')
    expect(getComputedStyle(input).overflowY).toBe('auto')
    // The caret is at the end, and the browser has scrolled the last line into view.
    expect(input.scrollTop).toBeGreaterThan(0)
  })
})

describe('a textarea that does not resize itself', () => {
  it('keeps the height and overflow that the app, or the resize handle, gave it', async () => {
    addStylesheet(composerCss('20px'))
    await renderBrowser(<Composer />)
    const input = slot('input')
    // What dragging the resize handle writes.
    input.style.height = '150px'
    input.style.overflowY = 'scroll'

    await userEvent.type(composer(), 'hello @al')
    await placedList()

    expect(input.style.height).toBe('150px')
    expect(input.style.overflowY).toBe('scroll')
    expect(input.getBoundingClientRect().height).toBe(150)
  })
})

describe('a server-rendered composer', () => {
  it('keeps typing when the owner makes the field read-only during hydration', async () => {
    const changes: MentionsInputChangeEvent[] = []
    const LockedComposer = () => {
      const input = useRef<InputElement>(null)
      useLayoutEffect(() => {
        input.current!.readOnly = true
      }, [])
      return <Composer inputRef={input} onChanged={(change) => changes.push(change)} />
    }
    const app = <LockedComposer />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)

    await userEvent.type(composer(), '@al')
    const root = hydrateRoot(container, app)
    try {
      await expect.poll(() => changes.map((change) => change.value)).toEqual(['@al'])
      await expect.element(composer()).toHaveValue('@al')
      await expect.element(composer()).toHaveAttribute('readonly')
      await expect.element(composer()).toHaveAttribute('aria-expanded', 'false')
    } finally {
      root.unmount()
      container.remove()
    }
  })

  // Text put in place of the same text changes nothing and leaves the caret after it. The
  // browser reports that move in a later task, to a field that can no longer take a pick.
  it('opens no suggestions when a command issued before the lock leaves the caret after a query', async () => {
    const changes: MentionsInputChangeEvent[] = []
    const LockedComposer = () => {
      const editor = useRef<MentionsInputHandle>(null)
      const input = useRef<InputElement>(null)
      useLayoutEffect(() => {
        editor.current!.insertText('@al')
        input.current!.readOnly = true
      }, [])
      return <Composer ref={editor} inputRef={input} onChanged={(change) => changes.push(change)} />
    }
    const app = <LockedComposer />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)

    await userEvent.type(composer(), '@al')
    const input = slot('input') as HTMLTextAreaElement
    input.setSelectionRange(0, 3)
    const root = hydrateRoot(container, app)
    try {
      await expect.poll(() => changes.map((change) => change.value)).toEqual(['@al'])
      await expect.poll(() => [input.selectionStart, input.selectionEnd]).toEqual([3, 3])
      await expect.element(composer()).toHaveAttribute('readonly')
      // Long enough for the select and selectionchange events that the caret's move queued.
      await new Promise((resolve) => setTimeout(resolve, 200))
      await expect.element(composer()).toHaveAttribute('aria-expanded', 'false')
      expect(page.getByRole('option').elements()).toHaveLength(0)
    } finally {
      root.unmount()
      container.remove()
    }
  })

  it('keeps the provider idle when the caret moves in a natively locked field after replay', async () => {
    const provide = vi.fn(() => users)
    const LockedComposer = () => {
      const editor = useRef<MentionsInputHandle>(null)
      const input = useRef<InputElement>(null)
      useLayoutEffect(() => {
        input.current!.setSelectionRange(0, 3)
        editor.current!.insertText('@al')
        input.current!.readOnly = true
      }, [])
      return (
        <MentionsInput aria-label="Composer" ref={editor} inputRef={input} value="@al">
          <Mention trigger="@" data={provide} />
        </MentionsInput>
      )
    }
    const app = <LockedComposer />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)
    const input = slot('input') as HTMLTextAreaElement
    const root = hydrateRoot(container, app)
    try {
      await expect.element(composer()).toHaveAttribute('readonly')
      await expect.element(composer()).toHaveFocus()
      await expect.poll(() => [input.selectionStart, input.selectionEnd]).toEqual([3, 3])

      // Apps can still move the selection of a read-only field through its DOM ref.
      for (const offset of [2, 3]) {
        input.setSelectionRange(offset, offset)
        input.dispatchEvent(new Event('selectionchange', { bubbles: true }))
      }
      expect(provide).not.toHaveBeenCalled()
      await expect.element(composer()).toHaveAttribute('aria-expanded', 'false')
    } finally {
      root.unmount()
      container.remove()
    }
  })

  it.each([
    ['caret', 1],
    ['selection', 3],
  ] as const)(
    'preserves the %s set by the focus handler after a selection-only command',
    async (_name, end) => {
      const provide = vi.fn(() => users)
      const Form = () => {
        const editor = useRef<MentionsInputHandle>(null)
        const input = useRef<InputElement>(null)
        useLayoutEffect(() => {
          input.current!.setSelectionRange(0, 3)
          editor.current!.insertText('@al')
        }, [])
        return (
          <MentionsInput
            aria-label="Composer"
            ref={editor}
            inputRef={input}
            value="@al"
            onFocus={({ currentTarget }) => currentTarget.setSelectionRange(1, end)}
          >
            <Mention trigger="@" data={provide} />
          </MentionsInput>
        )
      }
      const container = document.createElement('div')
      document.body.append(container)
      container.innerHTML = renderToString(<Form />)
      const root = hydrateRoot(container, <Form />)
      try {
        await expect.element(composer()).toHaveFocus()
        const input = slot('input') as HTMLTextAreaElement
        expect([input.selectionStart, input.selectionEnd]).toEqual([1, end])
        if (end !== 1) {
          expect(provide).not.toHaveBeenCalled()
          await expect.element(composer()).toHaveAttribute('aria-expanded', 'false')
        }
      } finally {
        root.unmount()
        container.remove()
      }
    }
  )

  // A command that a serializer refuses changes nothing, so the next one is issued to the field
  // as the owner has it by then. Read where the refused command was issued, it was dropped.
  it('deletes a selection that the owner made after a command was refused during hydration', async () => {
    const markup = createMarkupSerializer('@[__display__](__id__)')
    const serializer: MentionSerializer = {
      ...markup,
      findAll: (value) => {
        if (value.includes('BOOM')) {
          throw new RangeError('BOOM')
        }
        return markup.findAll(value)
      },
    }
    const definition = { kind: '@', serializer }
    const changes: MentionsInputChangeEvent[] = []
    const Form = () => {
      const editor = useRef<MentionsInputHandle>(null)
      const input = useRef<InputElement>(null)
      const [value, setValue] = useState('abc')
      useLayoutEffect(() => {
        input.current!.setSelectionRange(3, 3)
        editor.current!.insertText('BOOM')
        input.current!.setSelectionRange(0, 3)
        editor.current!.insertText('')
      }, [])
      return (
        <MentionsInput
          aria-label="Composer"
          ref={editor}
          inputRef={input}
          value={value}
          onMentionsChange={(change) => {
            changes.push(change)
            setValue(change.value)
          }}
        >
          <Mention trigger="@" definition={definition} data={users} />
        </MentionsInput>
      )
    }
    // Kept from the window, where the runner would take the report for a failure.
    const reportError = vi.fn()
    vi.stubGlobal('reportError', reportError)
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(<Form />)
    const root = hydrateRoot(container, <Form />)
    try {
      await expect.poll(() => changes.map((change) => change.value)).toEqual([''])
      await expect.element(composer()).toHaveValue('')
      await expect.element(composer()).toHaveFocus()
      expect(reportError).toHaveBeenCalledOnce()
      expect(reportError).toHaveBeenCalledWith(expect.any(RangeError))
    } finally {
      vi.unstubAllGlobals()
      root.unmount()
      container.remove()
    }
  })

  // A command takes focus as it is issued. Taken when it ran, after every layout effect, it
  // pulled focus back from the field that the owner focused after the command.
  it('leaves focus where the owner moves it after a command issued during hydration', async () => {
    const changes: MentionsInputChangeEvent[] = []
    const Form = () => {
      const editor = useRef<MentionsInputHandle>(null)
      const title = useRef<HTMLInputElement>(null)
      useLayoutEffect(() => {
        editor.current!.insertText('draft')
        title.current!.focus()
      }, [])
      return (
        <>
          <input ref={title} aria-label="Title" />
          <Composer ref={editor} onChanged={(change) => changes.push(change)} />
        </>
      )
    }
    const app = <Form />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)

    const root = hydrateRoot(container, app)
    try {
      await expect.poll(() => changes.map((change) => change.value)).toEqual(['draft'])
      await expect.element(composer()).toHaveValue('draft')
      await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveFocus()

      // The next key goes to the field that has focus.
      await userEvent.keyboard('x')
      await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveValue('x')
      await expect.element(composer()).toHaveValue('draft')
    } finally {
      root.unmount()
      container.remove()
    }
  })

  it('keeps what was typed into it before React hydrated it', async () => {
    const changes: MentionsInputChangeEvent[] = []
    const app = <Composer onChanged={(change) => changes.push(change)} />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)

    // Only the server's markup is on the page: this typing reaches no React handler.
    await userEvent.type(composer(), 'hi @alice')
    expect(changes).toHaveLength(0)

    const root = hydrateRoot(container, app)
    try {
      await expect.poll(() => changes).toHaveLength(1)
      expect(changes[0]).toMatchObject({ value: 'hi @alice', cause: { type: 'input' } })
      await expect.element(composer()).toHaveValue('hi @alice')

      // The owner's value has caught up, so later renders keep the text too.
      await userEvent.type(composer(), '!')
      await expect.element(composer()).toHaveValue('hi @alice!')
      expect(changes).toHaveLength(2)
    } finally {
      root.unmount()
      container.remove()
    }
  })

  // The owner's answer to the report must not write the text again: the browser would put the
  // caret at the end of it, and the next key would land there.
  it.each([
    ['a textarea', {}],
    ['a single-line input', { singleLine: true }],
  ])('leaves the caret where the typing was, in the middle of %s', async (_control, props) => {
    const changes: MentionsInputChangeEvent[] = []
    const app = <Composer {...props} onChanged={(change) => changes.push(change)} />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)

    await userEvent.type(composer(), 'left right')
    const input = slot('input') as HTMLTextAreaElement | HTMLInputElement
    input.setSelectionRange(4, 4)
    await userEvent.keyboard('!')
    expect(input.value).toBe('left! right')

    const root = hydrateRoot(container, app)
    try {
      await expect.poll(() => changes.map((change) => change.value)).toEqual(['left! right'])
      expect([input.selectionStart, input.selectionEnd]).toEqual([5, 5])

      await userEvent.keyboard('?')
      await expect.element(composer()).toHaveValue('left!? right')
      expect(changes.map((change) => change.value)).toEqual(['left! right', 'left!? right'])
    } finally {
      root.unmount()
      container.remove()
    }
  })

  // From the third report. A child's layout effects run before its parent's, so the input
  // reported the typing to a handler that was not set yet: it threw, and the form was gone.
  it('reports that typing to a handler that its parent sets in a layout effect', async () => {
    const changes: MentionsInputChangeEvent[] = []
    const app = <ComposerWithEventHandler onChanged={(change) => changes.push(change)} />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(app)

    await userEvent.type(composer(), 'hi @alice')
    const errors: unknown[] = []
    const root = hydrateRoot(container, app, { onUncaughtError: (error) => errors.push(error) })
    try {
      await expect.poll(() => changes).toHaveLength(1)
      expect(errors).toEqual([])
      expect(changes[0]).toMatchObject({ value: 'hi @alice', cause: { type: 'input' } })
      await expect.element(composer()).toHaveValue('hi @alice')

      await userEvent.type(composer(), '!')
      await expect.element(composer()).toHaveValue('hi @alice!')
      expect(changes).toHaveLength(2)
    } finally {
      root.unmount()
      container.remove()
    }
  })
})

describe('the accessibility tree', () => {
  it('contains suggestions while the modal portal host is pending', async () => {
    addStylesheet(composerCss('20px'))
    await renderBrowser(<DialogComposer host="pending" />)
    await userEvent.type(composer(), '@')
    await placedList()

    const text = await commands.accessibleText()
    expect(text).toContainEqual({
      text: 'Alice',
      within: expect.arrayContaining(['dialog', 'option']),
    })
  })

  it('has the text of the input once', async () => {
    addStylesheet(composerCss('20px'))
    await renderBrowser(<Composer initialValue="hello @[Alice](alice) and welcome" />)
    await expect.element(composer()).toHaveValue('hello Alice and welcome')
    // The highlighter draws the same text behind the input, mention and all.
    expect(slot('highlighter').textContent).toContain('hello Alice and welcome')

    const text = await commands.accessibleText()

    expect(text.map((run) => run.text).join('')).toBe('hello Alice and welcome')
    expect(text.every((run) => run.within.includes('combobox'))).toBe(true)
  })
})

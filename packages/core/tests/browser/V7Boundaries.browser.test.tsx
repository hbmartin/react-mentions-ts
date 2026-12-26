import { cloneElement, createRef, forwardRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { userEvent } from 'vitest/browser'
import {
  Mention,
  MentionsInput,
  createMarkupSerializer,
  createPlainTextSerializer,
  type MentionsInputHandle,
  type MentionsInputChangeEvent,
} from '../../src'
import type { InputComponentProps } from '../../src/types'
import { renderBrowser } from './render'

const people = [{ id: 7, display: 'Ada' }]
const person = { kind: 'person', serializer: createMarkupSerializer('@[__display__](__id__)') }
const team = { kind: 'team', serializer: createMarkupSerializer('#[__display__](__id__)') }
async function paint(count = 4) {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame)
}
async function select(start: number, end = start) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input')!
  input.focus()
  input.setSelectionRange(start, end)
  input.ownerDocument.dispatchEvent(new Event('selectionchange'))
  await paint()
  return input
}

it('keeps the original ID when a native insert follows a synchronous caret move', async () => {
  const edits: MentionsInputChangeEvent[] = []
  await renderBrowser(
    <MentionsInput defaultValue="@[Ada](7)!" onMentionsChange={(e) => edits.push(e)}>
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(0, 3)
  // A DOM range can change before the browser delivers selectionchange.
  input.setSelectionRange(3, 3)
  const inserted = document.execCommand('insertText', false, 'X')
  await paint()
  expect(inserted).toBe(true)
  expect(input.value).toBe('AdaX!')
  expect(edits).toHaveLength(1)
  expect({ value: edits[0].value, removed: edits[0].removedAtomic.map((m) => m.id) }).toEqual({
    value: '@[Ada](7)X!',
    removed: [],
  })
})

it('preserves two visible line breaks when deletion joins a free CR to a transformed LF', async () => {
  const edits: MentionsInputChangeEvent[] = []
  await renderBrowser(
    <MentionsInput defaultValue={'x\rZ@[Ada](7)'} onMentionsChange={(e) => edits.push(e)}>
      <Mention data={people} definition={{ ...person, displayTransform: () => '\nAda' }} />
    </MentionsInput>
  )
  const input = await select(3)
  expect(input.value).toBe('x\nZ\nAda')
  await userEvent.keyboard('{Backspace}')
  await paint()
  expect(edits).toHaveLength(1)
  expect({ text: input.value, value: edits[0].value, removed: edits[0].removedAtomic }).toEqual({
    text: 'x\n\nAda',
    value: 'x\r\n@[Ada](7)',
    removed: [],
  })
})

it('keeps rich clipboard text for a mention recognized only in its original context', async () => {
  const definition = {
    kind: 'person',
    serializer: {
      ...person.serializer,
      findAll: (value: string) =>
        person.serializer.findAll(value).filter((match) => value[match.index - 1] === '!'),
    },
  }
  await renderBrowser(
    <MentionsInput defaultValue="!@[Ada](7)">
      <Mention definition={definition} data={people} />
    </MentionsInput>
  )
  const input = await select(1, 4)
  const clipboardData = new DataTransfer()
  input.dispatchEvent(
    new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData })
  )
  const html = new DOMParser().parseFromString(clipboardData.getData('text/html'), 'text/html')
  expect(clipboardData.getData('text/plain')).toBe('Ada')
  expect(clipboardData.getData('text/react-mentions')).toBe('@[Ada](7)')
  expect(html.body.textContent).toBe('Ada')
})

it('keeps the original ID if selectionchange already delivered the caret move', async () => {
  const edits: MentionsInputChangeEvent[] = []
  await renderBrowser(
    <MentionsInput defaultValue="@[Ada](7)!" onMentionsChange={(e) => edits.push(e)}>
      <Mention data={people} />
    </MentionsInput>
  )
  await select(0, 3)
  await select(3)
  expect(document.execCommand('insertText', false, 'X')).toBe(true)
  await paint()
  expect(edits.map((e) => e.value)).toEqual(['@[Ada](7)X!'])
})

it('keeps a hidden atom when deleting a displayed newline ending at its only visible point', async () => {
  const edits: MentionsInputChangeEvent[] = []
  await renderBrowser(
    <MentionsInput defaultValue={'x\r@[Hidden](7)\nZ'} onMentionsChange={(e) => edits.push(e)}>
      <Mention definition={{ ...person, displayTransform: () => '' }} data={people} />
    </MentionsInput>
  )
  const input = await select(2)
  expect(input.value).toBe('x\nZ')
  await userEvent.keyboard('{Backspace}')
  await paint()
  expect(edits).toHaveLength(1)
  expect({ text: input.value, markup: edits[0].value, removed: edits[0].removedAtomic }).toEqual({
    text: 'xZ',
    markup: 'x@[Hidden](7)Z',
    removed: [],
  })
})

it('PBT-018 ignores the select echo when a keyless pick leaves the caret in place', async () => {
  const ref = createRef<MentionsInputHandle>()
  const edits: string[] = []
  await renderBrowser(
    <MentionsInput ref={ref} onMentionsChange={(e) => edits.push(e.value)}>
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(0)
  ref.current!.insertText('@Ad')
  await paint()
  await userEvent.keyboard('{Tab}')
  await paint()
  expect(input.selectionStart).toBe(3)
  await userEvent.keyboard('{Enter}')
  await paint()
  expect(edits).toEqual(['@Ad', '@[Ada](7)', '@[Ada](7)\n'])
})

it('PBT-021 leaves the caret at the start of an atom deleted before trailing text', async () => {
  await renderBrowser(
    <MentionsInput defaultValue="ab @[Ada](7)xyz">
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(3)
  await userEvent.keyboard('{Delete}')
  await paint()
  expect({ text: input.value, caret: input.selectionStart }).toEqual({ text: 'ab xyz', caret: 3 })
})

it('PBT-025 puts the caret after a paste of the selected text', async () => {
  const edits: string[] = []
  await renderBrowser(
    <MentionsInput defaultValue="x@y" onMentionsChange={(e) => edits.push(e.value)}>
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(1, 2)
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', '@')
  input.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
  )
  await paint()
  expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['x@y', 2, 2])
  await userEvent.keyboard('z')
  await paint()
  expect(edits).toEqual(['x@zy'])
})

it('keeps the selected text when an image is pasted over it', async () => {
  const edits: string[] = []
  await renderBrowser(
    <MentionsInput defaultValue="Hi @[Ada](7)" onMentionsChange={(e) => edits.push(e.value)}>
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(1, 4)
  const clipboardData = new DataTransfer()
  clipboardData.items.add(new File(['image'], 'image.png', { type: 'image/png' }))
  input.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
  )
  await paint()
  expect([input.value, input.selectionStart, input.selectionEnd, edits]).toEqual([
    'Hi Ada',
    1,
    4,
    [],
  ])
})

describe('PBT-025 the caret of a paste or insertText of the selected text', () => {
  const paste = (input: HTMLElement, text: string) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    input.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    )
  }
  const recorder = (queries: string[]) => async (query: string) => {
    queries.push(query)
    return [{ id: 7, display: 'abcd' }]
  }

  it('leaves focus, and the suggestions closed, where onPaste moved focus', async () => {
    const next = createRef<HTMLInputElement>()
    const queries: string[] = []
    const edits: string[] = []
    await renderBrowser(
      <>
        <MentionsInput
          defaultValue="@ab"
          onPaste={() => next.current?.focus()}
          onMentionsChange={(e) => edits.push(e.value)}
        >
          <Mention data={recorder(queries)} />
        </MentionsInput>
        <input ref={next} aria-label="next" />
      </>
    )
    const input = await select(1, 3)
    queries.length = 0
    paste(input, 'ab')
    await paint()
    expect(document.activeElement).toBe(next.current)
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['@ab', 3, 3])
    expect([queries, edits]).toEqual([[], []])
    expect(input.getAttribute('aria-expanded')).not.toBe('true')
    expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
  })

  it.each<[string, string, (input: HTMLTextAreaElement) => unknown]>([
    ['a paste', 'onPaste', (input) => paste(input, 'c')],
    ['a paste', 'onMentionsChange', (input) => paste(input, 'c')],
    ['typing', 'onMentionsChange', () => userEvent.keyboard('c')],
  ])(
    'leaves focus, and the suggestions closed, when %s changes the text and %s moves focus',
    async (_, handler, change) => {
      const next = createRef<HTMLInputElement>()
      const queries: string[] = []
      await renderBrowser(
        <>
          <MentionsInput defaultValue="@ab" {...{ [handler]: () => next.current?.focus() }}>
            <Mention data={recorder(queries)} />
          </MentionsInput>
          <input ref={next} aria-label="next" />
        </>
      )
      const input = await select(2, 3)
      queries.length = 0
      await change(input as HTMLTextAreaElement)
      await paint()
      expect(document.activeElement).toBe(next.current)
      expect([input.value, queries]).toEqual(['@ac', []])
      expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
    }
  )

  it('keeps the caret of a command that onPaste issues', async () => {
    const ref = createRef<MentionsInputHandle>()
    const edits: string[] = []
    await renderBrowser(
      <MentionsInput
        ref={ref}
        defaultValue="abcde"
        onPaste={() => ref.current?.insertText('WXYZ012')}
        onMentionsChange={(e) => edits.push(e.value)}
      >
        <Mention data={people} />
      </MentionsInput>
    )
    const input = await select(1, 5)
    paste(input, 'bcde')
    await paint()
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['aWXYZ012', 8, 8])
    await userEvent.keyboard('!')
    await paint()
    expect(edits).toEqual(['aWXYZ012', 'aWXYZ012!'])
  })

  it.each<
    [string, (handle: MentionsInputHandle, input: HTMLTextAreaElement) => void, string, unknown[]]
  >([
    [
      'an edit it renders at once',
      (handle) => flushSync(() => handle.insertText('c')),
      'abc',
      ['@abc', 4, 4],
    ],
    [
      'a command that only moves the caret',
      (handle, input) => {
        input.setSelectionRange(1, 2)
        handle.insertText('a')
      },
      'a',
      ['@ab', 2, 2],
    ],
  ])('reads only the last query when onFocus issues %s', async (_, command, query, after) => {
    const ref = createRef<MentionsInputHandle>()
    const queries: string[] = []
    await renderBrowser(
      <MentionsInput
        ref={ref}
        defaultValue="@ab"
        onFocus={(event) => command(ref.current!, event.currentTarget as HTMLTextAreaElement)}
      >
        <Mention data={recorder(queries)} />
      </MentionsInput>
    )
    const input = document.querySelector('textarea')!
    input.setSelectionRange(1, 3)
    ref.current?.insertText('ab')
    await paint()
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(after)
    expect(queries).toEqual([query])
  })

  it('places the caret before focusing, so an onFocus command reads it', async () => {
    const ref = createRef<MentionsInputHandle>()
    const edits: string[] = []
    await renderBrowser(
      <MentionsInput
        ref={ref}
        defaultValue="abcde"
        onFocus={() => ref.current?.insertText('X')}
        onMentionsChange={(e) => edits.push(e.value)}
      >
        <Mention data={people} />
      </MentionsInput>
    )
    const input = document.querySelector('textarea')!
    input.setSelectionRange(1, 3)
    ref.current?.insertText('bc')
    await paint()
    expect([edits, input.value, input.selectionStart]).toEqual([['abcXde'], 'abcXde', 4])
  })

  it('moves the caret of a pending change, so the next command in the batch reads it', async () => {
    const ref = createRef<MentionsInputHandle>()
    const edits: string[] = []
    await renderBrowser(
      <MentionsInput
        ref={ref}
        defaultValue="abcde"
        onMentionsChange={(e) => {
          edits.push(e.value)
          if ((e.nativeEvent as InputEvent | undefined)?.inputType === 'historyUndo') {
            ref.current?.insertText('bc')
            ref.current?.insertText('Y')
          }
        }}
      >
        <Mention data={people} />
      </MentionsInput>
    )
    const input = await select(1, 3)
    await userEvent.keyboard('X')
    await paint()
    // Native undo restores "abcde" with "bc" selected.
    expect(document.execCommand('undo')).toBe(true)
    await paint()
    expect([edits, input.value, input.selectionStart]).toEqual([
      ['aXde', 'abcde', 'abcYde'],
      'abcYde',
      4,
    ])
  })
})

it('PBT-026 empties a single-line input when select all and Delete remove its text', async () => {
  const edits: string[] = []
  await renderBrowser(
    <MentionsInput singleLine defaultValue={'a\nb\n'} onMentionsChange={(e) => edits.push(e.value)}>
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(0, 2)
  expect(input.value).toBe('ab')
  await userEvent.keyboard('{Delete}')
  await paint()
  expect(edits).toEqual([''])
})

describe('PBT-026 in a single-line input beside a mention it hides', () => {
  const hidden = { ...person, displayTransform: () => '' }
  const renderHiding = async (defaultValue: string, edits: string[]) => {
    await renderBrowser(
      <MentionsInput
        singleLine
        defaultValue={defaultValue}
        onMentionsChange={(e) => edits.push(e.value)}
      >
        <Mention data={people} definition={hidden} />
      </MentionsInput>
    )
    const input = await select(0, 3)
    expect(input.value).toBe('old')
    return input
  }
  const clipboard = (input: HTMLElement, type: 'cut' | 'paste', clipboardData: DataTransfer) =>
    input.dispatchEvent(
      new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true })
    )

  it('keeps the hidden mention and breaks when typing replaces all the text', async () => {
    const edits: string[] = []
    await renderHiding('@[Hidden](7)\nold\n', edits)
    await userEvent.keyboard('x')
    await paint()
    expect(edits).toEqual(['@[Hidden](7)\nx\n'])
  })

  it('changes nothing when the selected text is pasted over itself', async () => {
    const edits: string[] = []
    const input = await renderHiding('@[Hidden](7)\nold\n', edits)
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'old')
    clipboard(input, 'paste', clipboardData)
    await paint()
    expect(edits).toEqual([])
    expect(input.value).toBe('old')
  })

  it('restores the exact value when a cut that empties it is pasted back', async () => {
    const edits: string[] = []
    const input = await renderHiding('@[Hidden](7)old', edits)
    const clipboardData = new DataTransfer()
    clipboard(input, 'cut', clipboardData)
    await paint()
    expect(edits).toEqual([''])
    expect(clipboardData.getData('text/plain')).toBe('old')
    clipboard(input, 'paste', clipboardData)
    await paint()
    expect(edits).toEqual(['', '@[Hidden](7)old'])
    expect(input.value).toBe('old')
  })

  it('restores the value from HTML alone when the cut grew to a whole mention', async () => {
    const edits: string[] = []
    const value = '@[Hidden](8)\n@[Ada](7)\n'
    await renderBrowser(
      <MentionsInput singleLine defaultValue={value} onMentionsChange={(e) => edits.push(e.value)}>
        <Mention
          data={people}
          definition={{
            ...person,
            displayTransform: (id, display) => (id === '8' ? '' : (display ?? String(id))),
          }}
        />
      </MentionsInput>
    )
    const input = await select(1, 2)
    expect(input.value).toBe('Ada')
    const cut = new DataTransfer()
    clipboard(input, 'cut', cut)
    await paint()
    expect(edits).toEqual([''])
    expect(cut.getData('text/plain')).toBe('d')
    // An app that drops the custom type.
    const stripped = new DataTransfer()
    for (const type of ['text/plain', 'text/html']) stripped.setData(type, cut.getData(type))
    clipboard(input, 'paste', stripped)
    await paint()
    expect(edits).toEqual(['', value])
  })
})

it('restores the proposed caret if the owner merely reorders the same definitions on echo', async () => {
  const ref = createRef<MentionsInputHandle>()
  function Composer() {
    const [value, setValue] = useState('ab')
    const users = <Mention key="person" data={people} definition={person} />
    const teams = <Mention key="team" trigger="#" data={people} definition={team} />
    return (
      <MentionsInput value={value} ref={ref} onMentionsChange={(e) => setValue(e.value)}>
        {value === 'ab' ? [users, teams] : [teams, users]}
      </MentionsInput>
    )
  }
  await renderBrowser(<Composer />)
  const input = await select(1)
  ref.current!.insertText('X')
  await paint()
  expect(input.value).toBe('aXb')
  expect(input.selectionStart).toBe(2)
})

const CustomTextarea = forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) => (
  <textarea {...props} ref={ref} />
))

it('closes the old query when an unfocused textarea replaces the focused textarea', async () => {
  const field = (replace: boolean) => (
    <MentionsInput defaultValue="@a" inputComponent={replace ? CustomTextarea : undefined}>
      <Mention data={people} />
    </MentionsInput>
  )
  const { rerender } = await renderBrowser(field(false))
  const old = await select(2)
  expect(old.getAttribute('aria-expanded')).toBe('true')
  await rerender(field(true))
  await paint()
  const current = document.querySelector('textarea')!
  expect(current).not.toBe(old)
  expect(document.activeElement).not.toBe(current)
  expect({
    expanded: current.getAttribute('aria-expanded'),
    rows: document.querySelectorAll('[role=option]').length,
  }).toEqual({
    expanded: 'false',
    rows: 0,
  })
})

it('cancels a suggestion press that never clicks before focus leaves the editor', async () => {
  await renderBrowser(
    <>
      <MentionsInput defaultValue="@a">
        <Mention data={people} />
      </MentionsInput>
      <button>Outside</button>
    </>
  )
  const input = await select(2)
  const option = document.querySelector('[role=option]')!
  option.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  option.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))
  document.querySelector('button')!.focus()
  await paint()
  expect(document.activeElement?.tagName).toBe('BUTTON')
  expect(input.getAttribute('aria-expanded')).toBe('false')
})

it('closes the current session when resetting an unchanged uncontrolled field', async () => {
  await renderBrowser(
    <form>
      <MentionsInput defaultValue="@a">
        <Mention data={people} />
      </MentionsInput>
    </form>
  )
  const input = await select(2)
  expect(input.getAttribute('aria-expanded')).toBe('true')
  input.form!.reset()
  await paint()
  expect(input.getAttribute('aria-expanded')).toBe('false')
})

it('ends composition tracking when the composing input is detached', async () => {
  const field = (replace: boolean) => (
    <MentionsInput defaultValue="@a" inputComponent={replace ? CustomTextarea : undefined}>
      <Mention data={people} />
    </MentionsInput>
  )
  const { rerender } = await renderBrowser(field(false))
  const old = await select(2)
  old.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  await paint()
  expect(old.getAttribute('aria-expanded')).toBe('false')
  // Detached controls need not send a matching compositionend.
  await rerender(field(true))
  const current = await select(1)
  expect(current).not.toBe(old)
  expect(document.activeElement).toBe(current)
  expect(current.getAttribute('aria-expanded')).toBe('true')
})

it('resets against the currently associated form after a form prop change', async () => {
  const field = (form: string) => (
    <>
      <form id="oldForm" />
      <form id="newForm" />
      <MentionsInput form={form} defaultValue="@">
        <Mention data={people} />
      </MentionsInput>
    </>
  )
  const { rerender } = await renderBrowser(field('oldForm'))
  await rerender(field('newForm'))
  const input = await select(1)
  await userEvent.keyboard('a')
  await paint()
  expect(input.value).toBe('@a')
  expect(input.form!.id).toBe('newForm')
  input.form!.reset()
  await paint()
  expect({ value: input.value, expanded: input.getAttribute('aria-expanded') }).toEqual({
    value: '@',
    expanded: 'false',
  })
})

it('only exposes and accepts options when a custom container mounts the supplied list', async () => {
  const edits: string[] = []
  await renderBrowser(
    <MentionsInput
      defaultValue="@a"
      customSuggestionsContainer={() => <div>Loading custom list</div>}
      onMentionsChange={(e) => edits.push(e.value)}
    >
      <Mention data={people} />
    </MentionsInput>
  )
  const input = await select(2)
  expect(document.querySelector('[role=listbox]')).toBeNull()
  const controls = input.getAttribute('aria-controls')
  const active = input.getAttribute('aria-activedescendant')
  const native = input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  )
  await paint()
  expect({ controls, active, native, edits }).toEqual({
    controls: null,
    active: null,
    native: true,
    edits: [],
  })
})

async function inlineDrift(scale: number) {
  await renderBrowser(
    <section style={{ transform: 'scale(' + String(scale) + ')', transformOrigin: 'top left' }}>
      <style>
        {
          '[data-slot=highlighter],[data-slot=input]{font:16px/24px monospace;padding:0;border:0;width:300px;}'
        }
      </style>
      <MentionsInput defaultValue="prefix @a" suggestionsDisplay="inline">
        <Mention data={people} />
      </MentionsInput>
    </section>
  )
  await select(9)
  const marker = document.querySelector('[data-mentions-caret]')!.getBoundingClientRect()
  const hint = document.querySelector('[data-slot=inline-suggestion]')!.getBoundingClientRect()
  return Math.abs(marker.left - hint.left)
}

it('places the inline suffix at the caret without a transform', async () => {
  expect(await inlineDrift(1)).toBeLessThan(1)
})

it('places the inline suffix at the caret under scale 1.5', async () => {
  expect(await inlineDrift(1.5)).toBeLessThan(1)
})

it('previews the remaining plain-text handle that ArrowRight will actually insert', async () => {
  const definition = { kind: 'handle', serializer: createPlainTextSerializer('@') }
  await renderBrowser(
    <MentionsInput defaultValue="@a" suggestionsDisplay="inline">
      <Mention definition={definition} data={[{ id: 'ada', display: 'Ada Lovelace' }]} />
    </MentionsInput>
  )
  const input = await select(2)
  const suffix = document.querySelector('[data-slot=inline-suggestion-suffix]')?.textContent
  await userEvent.keyboard('{ArrowRight}')
  await paint()
  expect(input.value).toBe('@ada')
  expect(suffix).toBe('da')
})

it('publishes the focused option only while the custom list renders its children', async () => {
  const field = (ready: boolean) => (
    <MentionsInput
      defaultValue="@a"
      customSuggestionsContainer={(list) => (ready ? list : cloneElement(list, {}, null))}
    >
      <Mention data={people} />
    </MentionsInput>
  )
  const view = await renderBrowser(field(false))
  const input = await select(2)
  expect(document.querySelector('[role=listbox]')).not.toBeNull()
  expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  expect(input.hasAttribute('aria-controls')).toBe(false)
  await view.rerender(field(true))
  await paint()
  expect(input.getAttribute('aria-controls')).toBe(document.querySelector('[role=listbox]')!.id)
  expect(input.getAttribute('aria-activedescendant')).toBe(
    document.querySelector('[role=option]')!.id
  )
  await userEvent.keyboard('{Enter}')
  expect(input.value).toBe('Ada')
})

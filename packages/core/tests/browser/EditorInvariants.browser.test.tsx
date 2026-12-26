// Regression traces from the review of bce95d3.
import { createRef, useLayoutEffect, useRef, useState } from 'react'
import { userEvent } from 'vitest/browser'
import {
  Mention,
  MentionsInput,
  createPlainTextSerializer,
  createMarkupSerializer,
  type MentionsInputHandle,
  type MentionsInputChangeEvent,
} from '../../src'
import { renderBrowser } from './render'

const people = [
  { id: '1', display: 'Ada' },
  { id: '2', display: 'Abe' },
]
async function paint(count = 4) {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame)
}
async function place(at: number) {
  const input = document.querySelector('textarea')!
  input.focus()
  input.setSelectionRange(at, at)
  input.ownerDocument.dispatchEvent(new Event('selectionchange'))
  await paint()
  return input
}

it('composes two synchronous insertText calls in one uncontrolled editor', async () => {
  const ref = createRef<MentionsInputHandle>()
  const events: string[][] = []
  await renderBrowser(
    <>
      <MentionsInput
        ref={ref}
        defaultValue="X"
        onMentionsChange={(e) => events.push([e.previousValue, e.value])}
      >
        <Mention data={people} />
      </MentionsInput>
      <button
        onClick={() => {
          ref.current!.insertText('a')
          ref.current!.insertText('b')
        }}
      >
        Run
      </button>
    </>
  )
  const input = await place(1)
  document.querySelector('button')!.click()
  await paint()
  expect({ value: input.value, events }).toEqual({
    value: 'Xab',
    events: [
      ['X', 'Xa'],
      ['Xa', 'Xab'],
    ],
  })
})

it('preserves an atomic mention when typing at its visible left edge across a folded CRLF', async () => {
  const definition = {
    kind: 'person',
    serializer: createMarkupSerializer('@[__display__](__id__)'),
    displayTransform: () => '\nAda',
  }
  const events: MentionsInputChangeEvent[] = []
  await renderBrowser(
    <MentionsInput defaultValue={'x\r@[Ada](1)!'} onMentionsChange={(e) => events.push(e)}>
      <Mention definition={definition} data={people} />
    </MentionsInput>
  )
  const input = await place(2)
  expect(input.value).toBe('x\nAda!')
  await userEvent.keyboard('T')
  await paint()
  expect(events).toHaveLength(1)
  expect({ stored: events[0].value, removed: events[0].removedAtomic.map((a) => a.id) }).toEqual({
    stored: expect.stringContaining('@[Ada](1)'),
    removed: [],
  })
})

it('allows Tab out after accepting the exact plain-text name', async () => {
  const definition = { kind: 'handle', serializer: createPlainTextSerializer('@') }
  const changes: string[] = []
  await renderBrowser(
    <>
      <MentionsInput defaultValue="@Ada" onMentionsChange={(e) => changes.push(e.value)}>
        <Mention definition={definition} data={[{ id: 'Ada', display: 'Ada' }]} />
      </MentionsInput>
      <button>Next</button>
    </>
  )
  const input = await place(4)
  expect(input.getAttribute('aria-expanded')).toBe('true')
  for (let i = 0; i < 2; i++) {
    await userEvent.keyboard('{Tab}')
    await paint()
  }
  expect({
    focused: document.activeElement === input,
    open: input.getAttribute('aria-expanded'),
    changes,
  }).toEqual({ focused: false, open: 'false', changes: [] })
})

it('suspends queries during a paste between compositionstart and compositionend', async () => {
  const calls: string[] = []
  await renderBrowser(
    <MentionsInput>
      <Mention
        data={(q) => {
          calls.push(q)
          return people
        }}
      />
    </MentionsInput>
  )
  const input = await place(0)
  input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  await paint()
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', '@a')
  input.dispatchEvent(
    new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
  )
  await paint()
  expect({ value: input.value, calls, open: input.getAttribute('aria-expanded') }).toEqual({
    value: '@a',
    calls: [],
    open: 'false',
  })
})

it('observes only the actual focused caret after external replacements', async () => {
  const calls: string[] = []
  const data = (q: string) => {
    calls.push(q)
    return people
  }
  const field = (value: string) => (
    <MentionsInput value={value}>
      <Mention data={data} />
    </MentionsInput>
  )
  const { rerender } = await renderBrowser(field('@a'))
  const input = await place(2)
  await rerender(field('@bob'))
  await paint()
  expect(input.selectionStart).toBe(4)
  await rerender(field('prefix @ab'))
  await paint()
  expect(input.selectionStart).toBe(10)
  expect({ calls, open: input.getAttribute('aria-expanded') }).toEqual({
    calls: ['a', 'bob', 'ab'],
    open: 'true',
  })
})

it('never points aria-controls at a missing element in a status-only overlay', async () => {
  await renderBrowser(
    <MentionsInput defaultValue="@zz">
      <Mention data={[]} />
    </MentionsInput>
  )
  const input = await place(3)
  const id = input.getAttribute('aria-controls')
  expect(id === null || document.getElementById(id) !== null).toBe(true)
})

it('keeps focus on the fallback item if a missing item later returns', async () => {
  const data = (q: string) => (q === 'ab' ? people.slice(0, 1) : people)
  await renderBrowser(
    <MentionsInput defaultValue="@a">
      <Mention data={data} />
    </MentionsInput>
  )
  const input = await place(2)
  const focused = () =>
    document.getElementById(input.getAttribute('aria-activedescendant')!)?.textContent
  const trace = []
  for (const key of ['{ArrowDown}', 'b', 'c']) {
    await userEvent.keyboard(key)
    await paint()
    trace.push(focused())
  }
  expect(trace).toEqual(['Abe', 'Ada', 'Ada'])
})

it('does not treat an old pointer gesture as a fresh pick after a query changes', async () => {
  const ref = createRef<MentionsInputHandle>()
  const changes: string[] = []
  const data = (q: string) => (q === 'a' ? people : new Promise<typeof people>(() => {}))
  await renderBrowser(
    <MentionsInput ref={ref} defaultValue="@a" onMentionsChange={(e) => changes.push(e.value)}>
      <Mention data={data} />
    </MentionsInput>
  )
  await place(2)
  const row = document.querySelector<HTMLElement>('[role=option]')!
  row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  ref.current!.insertText('b')
  await paint()
  row.click()
  await paint()
  expect(changes).toEqual(['@ab'])
})

const css =
  '[data-slot=highlighter],[data-slot=input] {font:16px/24px monospace; padding:0; border:none; height:72px; width:300px; box-sizing:border-box;}'
it('PBT-020 positions the overlay at the new caret from the first frame', async () => {
  await renderBrowser(
    <>
      <style>{css}</style>
      <MentionsInput>
        <Mention data={[{ id: 'a', display: 'Alice' }]} />
      </MentionsInput>
    </>
  )
  const input = await place(0)
  await userEvent.keyboard('ab{Enter}cd @Al{Escape}{Enter}f xyz')
  await paint()
  const trace: number[] = []
  const sample = (n: number) => {
    const rect = document.querySelector('[data-slot=suggestions]')?.getBoundingClientRect()
    if (rect) trace.push(Math.round(rect.top - input.getBoundingClientRect().top))
    if (n > 0 && trace.length < 5) requestAnimationFrame(() => sample(n - 1))
  }
  input.addEventListener('keydown', () => sample(30), { once: true })
  await userEvent.keyboard('{ArrowUp}')
  await paint(12)
  expect(input.selectionStart).toBe(8)
  expect(trace.length).toBeGreaterThan(1)
  expect(trace).toEqual(trace.map(() => trace.at(-1)))
})

// Chrome scrolls the input up a line while it deletes, and back once the input event is over.
it.each([
  { lines: 3, height: 72, keys: 'abc{Enter}def{Enter}ghi{Enter}jkl{Enter}x{Home}' },
  { lines: 3, height: 72, keys: 'abc{Enter}def{Enter}ghi{Enter}x{Home}' },
  { lines: 2, height: 48, keys: '{Enter}{Enter}x{Home}' },
  { lines: 2, height: 48, keys: '{Enter}x{ArrowLeft}{Enter}' },
  { lines: 2, height: 48, keys: 'a{Enter}b{Enter}c{Enter}d{Enter}x{Home}' },
])(
  'PBT-023 keeps scroll aligned after deleting the final character of the last line: $keys in $lines lines',
  async ({ height, keys }) => {
    await renderBrowser(
      <>
        <style>{css.replace('72px', `${height}px`)}</style>
        <MentionsInput>
          <Mention data={people} />
        </MentionsInput>
      </>
    )
    const input = await place(0)
    await userEvent.keyboard(keys)
    await paint()
    expect(input.scrollTop).toBeGreaterThan(0)
    await userEvent.keyboard('{Delete}')
    await paint()
    expect(input.scrollTop).toBeGreaterThan(0)
    expect(document.querySelector('[data-slot=highlighter]')?.scrollTop).toBe(input.scrollTop)
  }
)

it('keeps a serializer eligibility failure from aborting delivery of a valid edit', async () => {
  const serializer = createMarkupSerializer('@[__display__](__id__)')
  const definition = {
    kind: 'person',
    serializer: {
      findAll: serializer.findAll,
      insert: serializer.insert,
      canStart: () => {
        throw new Error('eligibility failed')
      },
    },
  }
  const ref = createRef<MentionsInputHandle>()
  const events: string[] = []
  await renderBrowser(
    <MentionsInput ref={ref} onMentionsChange={(e) => events.push(e.value)}>
      <Mention definition={definition} data={people} />
    </MentionsInput>
  )
  const input = await place(0)
  let thrown: string | undefined
  try {
    ref.current!.insertText('@a')
  } catch (error) {
    thrown = String(error)
  }
  await paint()
  expect({ value: input.value, events, thrown }).toEqual({
    value: '@a',
    events: ['@a'],
    thrown: undefined,
  })
})

it('review 15 preserves focus across an overlay to inline change and Escape advances from the visible hint', async () => {
  const data = [
    { id: 'a1', display: 'a' },
    { id: 'ada', display: 'Ada' },
    { id: 'a2', display: 'a' },
    { id: 'amy', display: 'Amy' },
  ]
  const field = (inline: boolean) => (
    <MentionsInput
      value="@a"
      suggestionsDisplay={inline ? 'inline' : 'overlay'}
      onMentionsChange={() => {}}
    >
      <Mention data={data} />
    </MentionsInput>
  )
  const { rerender } = await renderBrowser(field(false))
  await place(2)
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
  await paint()
  await rerender(field(true))
  await paint()
  const hint = () => document.querySelector('[data-slot=inline-suggestion-suffix]')?.textContent
  const trace = [hint()]
  for (let count = 0; count < 2; count++) {
    await userEvent.keyboard('{Escape}')
    await paint()
    trace.push(hint())
  }
  expect(trace).toEqual(['my', 'da', 'my'])
})

const answering = async (initial: string, transform: (value: string) => string) => {
  function Answering() {
    const [value, setValue] = useState(initial)
    return (
      <MentionsInput value={value} onMentionsChange={(change) => setValue(transform(change.value))}>
        <Mention data={people} />
      </MentionsInput>
    )
  }
  await renderBrowser(<Answering />)
}

it('keeps the caret by the text beside it when the owner transforms an edit', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await answering('ab cd', (value) => value.toUpperCase())
    const input = await place(2)
    await userEvent.keyboard('xy')
    await paint()
    expect(input.value).toBe('ABXY CD')
    expect(input.selectionStart).toBe(4)
    await userEvent.keyboard('{Backspace}')
    await paint()
    expect(input.value).toBe('ABX CD')
    expect(input.selectionStart).toBe(3)
    await userEvent.keyboard(' @a')
    await vi.waitFor(() => expect(document.querySelector('[role=option]')).not.toBeNull())
    expect(input.value).toBe('ABX @A CD')
    expect(input.selectionStart).toBe(6)
    await userEvent.keyboard('{Enter}')
    await paint()
    expect(input.value).toBe('ABX ADA CD')
    expect(input.selectionStart).toBe(7)
    expect(document.querySelector('[role=option]')).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})

it('keeps the caret before a suffix appended at the end across keystrokes', async () => {
  await answering('', (value) => {
    const digits = value.replaceAll('%', '')
    return digits ? `${digits}%` : ''
  })
  const input = await place(0)
  await userEvent.keyboard('5')
  await paint()
  expect(input.value).toBe('5%')
  expect(input.selectionStart).toBe(1)
  await userEvent.keyboard('0')
  await paint()
  expect(input.value).toBe('50%')
  expect(input.selectionStart).toBe(2)
})

it('keeps a plain-text mention closed and preserves mounted rows on transformed queries', async () => {
  const serializer = createPlainTextSerializer('@')
  const pending: Array<{
    query: string
    resolve: (items: { id: string; display: string }[]) => void
  }> = []
  const data = (query: string) =>
    new Promise<{ id: string; display: string }[]>((resolve) => {
      pending.push({ query, resolve })
    })
  function PlainTextShouting() {
    const [value, setValue] = useState('@ zz')
    return (
      <MentionsInput
        value={value}
        onMentionsChange={(change) => setValue(change.value.toUpperCase())}
      >
        <Mention definition={{ kind: 'person', serializer }} debounceMs={10} data={data} />
      </MentionsInput>
    )
  }
  await renderBrowser(<PlainTextShouting />)
  const input = await place(1)
  await userEvent.keyboard('a')
  await vi.waitFor(() => expect(pending.some((entry) => entry.query === 'A')).toBe(true))
  pending.at(-1)?.resolve([
    { id: 'ada', display: 'Ada' },
    { id: 'abe', display: 'Abe' },
  ])
  await vi.waitFor(() => expect(document.querySelectorAll('[role=option]')).toHaveLength(2))
  const listBefore = document.querySelector('[role=listbox]')

  await userEvent.keyboard('d')
  await paint()
  expect(input.value).toBe('@AD ZZ')
  expect(input.selectionStart).toBe(3)
  expect(document.querySelector('[role=listbox]')).toBe(listBefore)
  expect(document.querySelectorAll('[role=option]')).toHaveLength(2)

  await vi.waitFor(() => expect(pending.some((entry) => entry.query === 'AD')).toBe(true))
  pending.at(-1)?.resolve([{ id: 'ada', display: 'Ada' }])
  await vi.waitFor(() => expect(document.querySelectorAll('[role=option]')).toHaveLength(1))

  await userEvent.keyboard('{Enter}')
  await paint()
  expect(input.value).toBe('@ADA ZZ')
  expect(input.selectionStart).toBe(4)
  expect(document.querySelector('[role=option]')).toBeNull()
})

it('keeps the suggestions at the caret in every frame of a transformed edit', async () => {
  const [padding, before] = [60, 'Hello there @']
  function Shouting() {
    const [value, setValue] = useState(`${before} zz`)
    return (
      <div style={{ padding, width: 500 }}>
        <MentionsInput
          value={value}
          onMentionsChange={(change) => setValue(change.value.toUpperCase())}
        >
          <Mention data={people} />
        </MentionsInput>
      </div>
    )
  }
  await renderBrowser(<Shouting />)
  const input = await place(before.length)
  const lefts: number[] = []
  let rafId = 0
  let watching = true
  const watch = () => {
    const list = document.querySelector('[data-slot=suggestions]')
    if (list) lefts.push(list.getBoundingClientRect().left)
    if (watching) rafId = requestAnimationFrame(watch)
  }
  rafId = requestAnimationFrame(watch)
  try {
    // The list opens on the first letter and stays mounted through the second.
    await userEvent.keyboard('a')
    await vi.waitFor(() => expect(document.querySelector('[role=option]')).not.toBeNull())
    await paint()
    const opened = lefts.at(-1)!
    await userEvent.keyboard('d')
    await paint()
    expect(input.value).toBe('HELLO THERE @AD ZZ')
    expect(opened).toBeGreaterThan(padding)
    // Without a place, the list is drawn at the start of the page.
    expect(Math.min(...lefts)).toBe(opened)
    expect(lefts.at(-1)).toBeGreaterThan(opened)
  } finally {
    watching = false
    cancelAnimationFrame(rafId)
  }
})

it('keeps above-placed wrapping suggestions clear of the input in every frame of a transformed edit', async () => {
  const longPeople = [
    { id: '1', display: 'Ada Lovelace, mathematician and pioneer of computing' },
    { id: '2', display: 'Alan Turing, computer scientist and logician' },
  ]
  function AboveShouting() {
    const [value, setValue] = useState('@ zz')
    return (
      <div style={{ paddingTop: 260, paddingLeft: 40, width: 180 }}>
        <MentionsInput
          value={value}
          suggestionsPlacement="above"
          onMentionsChange={(change) => setValue(change.value.toUpperCase())}
        >
          <Mention data={longPeople} debounceMs={50} />
        </MentionsInput>
      </div>
    )
  }
  await renderBrowser(<AboveShouting />)
  const input = await place(1)
  const bottoms: number[] = []
  let rafId = 0
  let watching = true
  const watch = () => {
    const list = document.querySelector('[data-slot=suggestions]')
    if (list) bottoms.push(list.getBoundingClientRect().bottom)
    if (watching) rafId = requestAnimationFrame(watch)
  }
  rafId = requestAnimationFrame(watch)
  try {
    await userEvent.keyboard('a')
    await vi.waitFor(() => expect(document.querySelector('[role=option]')).not.toBeNull())
    await paint()
    const openedBottom = bottoms.at(-1)!
    expect(openedBottom).toBeLessThan(input.getBoundingClientRect().bottom)
    bottoms.length = 0
    await userEvent.keyboard('d')
    await paint()
    expect(input.value).toBe('@AD ZZ')
    expect(bottoms.length).toBeGreaterThan(0)
    // Clearing suggestionsPosition on Commit 1 drops `width`, unwrapping items during Commit 2's
    // height measurement and letting the re-wrapped list drop below its anchored bottom for a frame.
    expect(Math.max(...bottoms)).toBeLessThanOrEqual(openedBottom + 1)
  } finally {
    watching = false
    cancelAnimationFrame(rafId)
  }
})

it('warns in development when the owner keeps neither side of the caret and it jumps', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const paired = (value: string) =>
    value.replaceAll('-', '').replaceAll(/(..)(?=.)/g, (pair) => `${pair}-`)
  try {
    await answering('12-34-5', paired)
    const input = await place(5)
    await userEvent.keyboard('9')
    await paint()
    expect(input.value).toBe('12-34-95')
    // The edit left the caret after the 9, in 12-349-5. The browser puts it at the end of a
    // value the page sets, and nothing in this one tells the input where to move it back to.
    expect(input.selectionStart).toBe(8)
    expect(warn).toHaveBeenCalledOnce()
    await place(2)
    await userEvent.keyboard('8')
    await paint()
    expect(input.value).toBe('12-83-49-5')
    expect(warn).toHaveBeenCalledOnce()
  } finally {
    warn.mockRestore()
  }
})

it('stays silent in development when the owner restores the caret in a layout effect', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  function ShoutingWithCaret() {
    const [value, setValue] = useState('ab cd')
    const inputRef = useRef<HTMLTextAreaElement>(null)
    const pendingCaret = useRef<number | null>(null)
    useLayoutEffect(() => {
      if (pendingCaret.current !== null && inputRef.current) {
        inputRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current)
        pendingCaret.current = null
      }
    }, [value])
    return (
      <MentionsInput
        inputRef={inputRef}
        value={value}
        onMentionsChange={(change) => {
          pendingCaret.current = 3
          setValue(change.value.toUpperCase())
        }}
      >
        <Mention data={people} />
      </MentionsInput>
    )
  }
  try {
    await renderBrowser(<ShoutingWithCaret />)
    const input = await place(2)
    await userEvent.keyboard('x')
    await paint()
    expect(input.value).toBe('ABX CD')
    expect(input.selectionStart).toBe(3)
    expect(warn).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})

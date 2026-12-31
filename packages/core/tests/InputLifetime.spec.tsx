import { Activity, forwardRef, Suspense, useLayoutEffect, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { flushSync } from 'react-dom'
import { Mention, MentionsInput } from '../src'
import type { InputComponentProps } from '../src/types'

const people = [{ id: 7, display: 'Ada' }]
const ForwardingField = forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) => (
  <textarea
    {...props}
    ref={(node) => {
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    }}
  />
))

it('keeps a live query across callback ref churn and ends it on actual control replacement', async () => {
  const data = vi.fn(() => people)
  const field = (custom: boolean) => (
    <MentionsInput defaultValue="@a" inputComponent={custom ? ForwardingField : undefined}>
      <Mention data={data} />
    </MentionsInput>
  )
  const { rerender } = render(field(true))
  const input = screen.getByRole<HTMLTextAreaElement>('combobox')
  fireEvent.select(input, { target: { selectionStart: 2, selectionEnd: 2 } })
  const option = await screen.findByRole('option')
  rerender(field(true))
  expect(screen.getByRole('combobox')).toBe(input)
  expect(screen.getByRole('option')).toBe(option)
  expect(data).toHaveBeenCalledOnce()
  rerender(field(false))
  expect(screen.getByRole('combobox')).not.toBe(input)
  expect(screen.queryByRole('option')).toBeNull()
})

it('has nothing to do with a paste in a field that another one replaced', () => {
  const field = (singleLine: boolean) => (
    <MentionsInput defaultValue="abc" singleLine={singleLine}>
      <Mention data={people} />
    </MentionsInput>
  )
  const { rerender } = render(field(false))
  const input = screen.getByRole('combobox')
  rerender(field(true))
  expect(screen.getByRole('combobox')).not.toBe(input)
  // As when the app keeps the old field for something else.
  const host = document.createElement('div')
  document.body.append(host)
  host.attachShadow({ mode: 'open' }).append(input)
  const spies = [
    vi.spyOn(EventTarget.prototype, 'addEventListener'),
    vi.spyOn(globalThis, 'setTimeout'),
  ]
  onTestFinished(() => {
    host.remove()
    for (const spy of spies) spy.mockRestore()
  })

  input.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true, composed: true }))
  for (const spy of spies) expect(spy).not.toHaveBeenCalled()
})

it('releases a retired field when a custom inputComponent temporarily unmounts it', async () => {
  let showField = true
  const ConditionalField = forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) =>
    showField ? <textarea {...props} ref={ref} /> : <div data-testid="placeholder" />
  )
  const field = () => (
    <MentionsInput defaultValue="abc" inputComponent={ConditionalField}>
      <Mention data={people} />
    </MentionsInput>
  )
  const { rerender } = render(field())
  const input = screen.getByRole('combobox')
  showField = false
  rerender(field())
  expect(screen.getByTestId('placeholder')).toBeInTheDocument()
  // The field stays until the next task, as a handler can bring it back before that.
  await new Promise((resolve) => setTimeout(resolve))

  const host = document.createElement('div')
  document.body.append(host)
  host.attachShadow({ mode: 'open' }).append(input)
  const spies = [
    vi.spyOn(EventTarget.prototype, 'addEventListener'),
    vi.spyOn(globalThis, 'setTimeout'),
  ]
  onTestFinished(() => {
    host.remove()
    for (const spy of spies) spy.mockRestore()
  })

  input.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true, composed: true }))
  for (const spy of spies) expect(spy).not.toHaveBeenCalled()
})

it.each(['stays', 'moves to another root'])(
  'handles a paste that onPaste hides and shows the field of an inputComponent on (it %s)',
  (then) => {
    let visible = true
    const HidingField = forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) => (
      <Activity mode={visible ? 'visible' : 'hidden'}>
        <textarea {...props} ref={ref} />
      </Activity>
    ))
    const edits: string[] = []
    const field = () => (
      <MentionsInput
        defaultValue="abc"
        inputComponent={HidingField}
        onMentionsChange={(change) => edits.push(change.value)}
        onPaste={toggle}
      >
        <Mention data={people} />
      </MentionsInput>
    )
    const host = document.createElement('div')
    document.body.append(host)
    onTestFinished(() => host.remove())
    // React then listens on the shadow root itself, as the editor does.
    const container = host.attachShadow({ mode: 'open' }) as unknown as HTMLElement
    const { rerender } = render(field(), { container })
    const input = container.querySelector('textarea')!
    const show = (next: boolean) => {
      visible = next
      flushSync(() => rerender(field()))
    }
    function toggle() {
      show(false)
      if (then === 'moves to another root') {
        document.body.append(input)
        onTestFinished(() => input.remove())
      }
      show(true)
      input.setSelectionRange(0, 1)
    }

    const paste = Object.assign(
      new Event('paste', { bubbles: true, cancelable: true, composed: true }),
      { clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'x' : '') } }
    )
    act(() => {
      input.dispatchEvent(paste)
    })
    expect(paste.defaultPrevented).toBe(true)
    expect(edits).toEqual(['xbc'])
  }
)

it('preserves clipboard routing when an Activity editor is revealed after hiding settled', () => {
  const edits: string[] = []
  const ui = (visible: boolean) => (
    <Activity mode={visible ? 'visible' : 'hidden'}>
      <MentionsInput defaultValue="abc" onMentionsChange={(change) => edits.push(change.value)}>
        <Mention data={people} />
      </MentionsInput>
    </Activity>
  )
  const { rerender } = render(ui(true))
  const input = screen.getByRole<HTMLTextAreaElement>('combobox')
  // Hiding inside act() lets the offscreen ref detach commit `mounted = null`.
  rerender(ui(false))

  const next = document.createElement('div')
  document.body.append(next)
  onTestFinished(() => next.remove())
  const shadow = next.attachShadow({ mode: 'closed' })

  input.addEventListener(
    'paste',
    () => {
      shadow.append(input)
      flushSync(() => rerender(ui(true)))
      input.setSelectionRange(0, 1)
    },
    { once: true }
  )

  const paste = Object.assign(
    new Event('paste', { bubbles: true, cancelable: true, composed: true }),
    {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? 'x' : ''),
      },
    }
  )
  act(() => {
    input.dispatchEvent(paste)
  })
  expect(paste.defaultPrevented).toBe(true)
  expect(edits).toEqual(['xbc'])
})

it.each(['editor', 'field first', 'field reveal hides editor'] as const)(
  'routes paste after Activity re-hide (%s)',
  async (scenario) => {
    const edits: string[] = []
    let setVisible: (visible: boolean) => void
    let rehideOnReveal = false
    let setFieldVisible: (visible: boolean) => void
    const Field = forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) => {
      const [visible, set] = useState(true)
      setFieldVisible = set
      useLayoutEffect(() => {
        if (visible && rehideOnReveal && scenario === 'field reveal hides editor') {
          rehideOnReveal = false
          setVisible(false)
        }
      }, [visible])
      return (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <textarea {...props} ref={ref} />
        </Activity>
      )
    })
    function Editor() {
      const [visible, set] = useState(true)
      setVisible = set
      useLayoutEffect(() => {
        if (visible && rehideOnReveal && scenario !== 'field reveal hides editor') {
          rehideOnReveal = false
          set(false)
        }
      }, [visible])
      return (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <MentionsInput
            inputComponent={scenario === 'editor' ? undefined : Field}
            defaultValue="abc"
            onMentionsChange={(change) => edits.push(change.value)}
          >
            <Mention data={people} />
          </MentionsInput>
        </Activity>
      )
    }

    const host = document.createElement('div')
    document.body.append(host)
    onTestFinished(() => host.remove())
    const container = host.attachShadow({ mode: 'open' }) as unknown as HTMLElement
    render(<Editor />, { container })
    const input = container.querySelector('textarea')!

    if (scenario === 'field reveal hides editor') {
      // Hiding the field schedules retirement; revealing it while the editor is still visible
      // reattaches the ref before a layout effect hides the outer Activity.
      act(() => setFieldVisible(false))
      rehideOnReveal = true
      act(() => setFieldVisible(true))
    } else {
      // Hide and settle so the offscreen ref detach commits `mounted = null`.
      // In `field first`, hiding the field first schedules retirement before restoring it under
      // the hidden editor so the reveal reattaches the same textarea.
      if (scenario === 'field first') {
        act(() => setFieldVisible(false))
      }
      act(() => setVisible(false))
      if (scenario === 'field first') {
        act(() => setFieldVisible(true))
      }
      // Reveal while a parent layout effect immediately re-hides before `mounted` catches up.
      rehideOnReveal = true
      act(() => setVisible(true))
    }
    await new Promise((resolve) => setTimeout(resolve))

    const next = document.createElement('div')
    document.body.append(next)
    onTestFinished(() => next.remove())
    const shadow = next.attachShadow({ mode: 'closed' })

    input.addEventListener(
      'paste',
      () => {
        shadow.append(input)
        flushSync(() => setVisible(true))
        input.setSelectionRange(0, 1)
      },
      { once: true }
    )

    const paste = Object.assign(
      new Event('paste', { bubbles: true, cancelable: true, composed: true }),
      { clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'x' : '') } }
    )
    act(() => {
      input.dispatchEvent(paste)
    })
    expect(paste.defaultPrevented).toBe(true)
    expect(edits).toEqual(['xbc'])
  }
)

it('does not schedule a timer when revealing a settled Activity editor', () => {
  const ui = (visible: boolean) => (
    <Activity mode={visible ? 'visible' : 'hidden'}>
      <MentionsInput defaultValue="abc">
        <Mention data={people} />
      </MentionsInput>
    </Activity>
  )
  const { rerender } = render(ui(true))
  rerender(ui(false))

  // jsdom backs requestAnimationFrame with setTimeout; stub frames so only direct timers show up.
  const frames = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(0)
  const timers = vi.spyOn(globalThis, 'setTimeout')
  onTestFinished(() => {
    timers.mockRestore()
    frames.mockRestore()
  })
  rerender(ui(true))
  expect(timers).not.toHaveBeenCalled()
})

const never = new Promise<void>(() => {})
function Gate({ blocked }: { blocked: boolean }) {
  if (blocked) throw never
  return null
}

it('observes an uncontrolled form reset while a Suspense fallback hides the field', () => {
  const field = (blocked: boolean) => (
    <form aria-label="editor">
      <Suspense fallback={<div>Waiting</div>}>
        <MentionsInput defaultValue="original" name="message">
          <Mention data={people} />
        </MentionsInput>
        <Gate blocked={blocked} />
      </Suspense>
    </form>
  )
  const { rerender } = render(field(false))
  const form = screen.getByRole<HTMLFormElement>('form')
  const input = screen.getByRole('combobox')
  fireEvent.change(input, { target: { value: 'changed' } })
  expect(new FormData(form).get('message')).toBe('changed')
  rerender(field(true))
  expect(screen.getByText('Waiting')).toBeVisible()
  act(() => form.reset())
  rerender(field(false))
  expect(screen.getByRole('combobox')).toHaveValue('original')
  expect(form.elements.namedItem('message')).toHaveValue('original')
  expect(new FormData(form).get('message')).toBe('original')
})

it('ends the visible interaction while Suspense retains the form field', async () => {
  const field = (blocked: boolean) => (
    <Suspense fallback={<div>Waiting</div>}>
      <MentionsInput defaultValue="@a">
        <Mention data={people} />
      </MentionsInput>
      <Gate blocked={blocked} />
    </Suspense>
  )
  const { rerender } = render(field(false))
  fireEvent.select(screen.getByRole('combobox'), { target: { selectionStart: 2, selectionEnd: 2 } })
  await screen.findByRole('option')
  rerender(field(true))
  await act(async () => {
    await Promise.resolve()
  })
  rerender(field(false))
  expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('option')).toBeNull()
})

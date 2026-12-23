import { forwardRef, Suspense } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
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

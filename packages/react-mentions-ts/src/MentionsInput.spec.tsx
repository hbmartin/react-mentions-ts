import { createRef } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { twMerge } from 'tailwind-merge'
import { Mention, MentionsInput } from './index'
import type { MentionsInputHandle } from './index'

const data = [
  { id: 'first', display: 'First entry' },
  { id: 'second', display: 'Second entry' },
]

const slot = (name: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
  if (!element) {
    throw new Error(`No ${name} slot was rendered`)
  }
  return element
}

const openSuggestions = async (caret = 1): Promise<void> => {
  const input = screen.getByRole<HTMLTextAreaElement>('combobox')
  fireEvent.focus(input)
  input.setSelectionRange(caret, caret)
  fireEvent.select(input)
  await waitFor(() => {
    expect(document.querySelector('[data-slot="suggestions"]')).not.toBeNull()
  })
}

describe('MentionsInput with default classes', () => {
  it('puts the default classes on the root, the control, the input and each mention', () => {
    render(
      <MentionsInput value="@[First entry](first)">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(slot('root').className).toBe('overflow-y-visible')
    expect(slot('control').className).toBe('border border-rm-border bg-rm-card text-rm-foreground')
    expect(slot('input')).toHaveClass(
      'w-full',
      'm-0',
      'box-border',
      'text-inherit',
      'h-full',
      'overflow-hidden',
      'resize-none'
    )
    expect(slot('mention').className).toBe('rounded-md bg-rm-primary/20')
    // A slot with no default class gets no class attribute.
    expect(slot('highlighter')).not.toHaveAttribute('class')
  })

  it('leaves the multi-line classes off a single-line input', () => {
    render(
      <MentionsInput value="" singleLine>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(slot('input')).toHaveClass('w-full', 'box-border')
    expect(slot('input')).not.toHaveClass('h-full', 'overflow-hidden', 'resize-none')
  })

  it('puts the default classes on the suggestions, the list and its items', async () => {
    render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    await openSuggestions()

    expect(slot('suggestions')).toHaveClass(
      'z-[100]',
      'box-border',
      'w-full',
      'min-w-[16rem]',
      'bg-rm-popover'
    )
    expect(slot('suggestions-list')).toHaveClass('max-h-64', 'list-none', 'overflow-y-auto')
    for (const item of screen.getAllByRole('option')) {
      expect(item).toHaveClass(
        'cursor-pointer',
        'select-none',
        'data-[focused=true]:text-rm-primary'
      )
      expect(item.firstElementChild).toHaveClass('inline-block')
    }
  })

  it('styles a plain-text status and leaves a custom status node as it is', async () => {
    const { rerender } = render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={() => Promise.resolve([])} />
      </MentionsInput>
    )
    await openSuggestions(2)
    await waitFor(() => {
      expect(slot('suggestions-status')).toHaveTextContent('No suggestions found')
    })
    expect(slot('suggestions-status').className).toBe(
      'px-4 py-2.5 text-left text-sm leading-relaxed text-rm-muted-foreground'
    )

    const renderEmpty = () => <span>Nothing here</span>
    rerender(
      <MentionsInput value="@a">
        <Mention trigger="@" data={() => Promise.resolve([])} renderEmpty={renderEmpty} />
      </MentionsInput>
    )
    await waitFor(() => {
      expect(slot('suggestions-status')).toHaveTextContent('Nothing here')
    })
    expect(slot('suggestions-status')).not.toHaveAttribute('class')
  })

  it('gives a plain-text error status the error class', async () => {
    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={() => Promise.reject(new Error('offline'))} />
      </MentionsInput>
    )
    await openSuggestions(2)
    await waitFor(() => {
      expect(slot('suggestions-status')).toHaveTextContent('Unable to load suggestions')
    })

    expect(slot('suggestions-status')).toHaveClass('px-4', 'text-rm-destructive')
    expect(slot('suggestions-status')).not.toHaveClass('text-rm-muted-foreground')
  })

  it('joins the classes of the app after the defaults when no class merger is passed', async () => {
    render(
      <MentionsInput
        value="@[First entry](first) @"
        className="overflow-y-auto"
        classNames={{
          control: 'bg-white',
          suggestionItem: 'text-slate-600',
          suggestionItemFocused: 'text-indigo-600',
        }}
      >
        <Mention trigger="@" data={data} className="rounded-sm bg-indigo-500/25" />
      </MentionsInput>
    )
    await openSuggestions(13)

    expect(slot('root').className).toBe('overflow-y-visible overflow-y-auto')
    expect(slot('control').className).toBe(
      'border border-rm-border bg-rm-card text-rm-foreground bg-white'
    )
    expect(slot('mention').className).toBe(
      'rounded-md bg-rm-primary/20 rounded-sm bg-indigo-500/25'
    )
    const [focused, unfocused] = screen.getAllByRole('option')
    expect(focused.className.endsWith(' text-slate-600 text-indigo-600')).toBe(true)
    expect(unfocused.className.endsWith(' text-slate-600')).toBe(true)
  })

  it('lets the classes of the app win conflicts when the class merger is twMerge', async () => {
    render(
      <MentionsInput
        value="@[First entry](first) @"
        mergeClassNames={twMerge}
        className="overflow-y-auto"
        classNames={{
          control: 'bg-white',
          input: 'h-40',
          suggestionItem: 'text-slate-600',
          suggestionItemFocused: 'text-indigo-600',
        }}
      >
        <Mention trigger="@" data={data} className="rounded-sm bg-indigo-500/25" />
      </MentionsInput>
    )
    await openSuggestions(13)

    expect(slot('root').className).toBe('overflow-y-auto')
    expect(slot('control').className).toBe('border border-rm-border text-rm-foreground bg-white')
    expect(slot('input')).toHaveClass('h-40', 'overflow-hidden')
    expect(slot('input')).not.toHaveClass('h-full')
    // The class merger given to the input reaches the mentions it renders.
    expect(slot('mention').className).toBe('rounded-sm bg-indigo-500/25')
    const [focused, unfocused] = screen.getAllByRole('option')
    expect(focused).toHaveClass('text-indigo-600')
    expect(focused).not.toHaveClass('text-slate-600', 'text-rm-muted-foreground')
    expect(unfocused).toHaveClass('text-slate-600')
    expect(unfocused).not.toHaveClass('text-rm-muted-foreground')
  })

  it('gives a class function of the app the state of its slot', () => {
    render(
      <MentionsInput
        value=""
        singleLine
        classNames={{ input: ({ singleLine }) => (singleLine ? 'one-line' : 'many-lines') }}
      >
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(slot('input')).toHaveClass('w-full', 'one-line')
  })

  it('keeps mergeClassNames off the input element', () => {
    render(
      <MentionsInput value="" mergeClassNames={twMerge}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const attributes = slot('input').getAttributeNames()
    expect(attributes.filter((name) => name.toLowerCase().includes('merge'))).toEqual([])
  })

  it('passes its ref to the core input', () => {
    const ref = createRef<MentionsInputHandle>()
    render(
      <MentionsInput value="" ref={ref}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(ref.current?.insertText).toEqual(expect.any(Function))
  })

  it('does not re-run mergeClassNames for static slots when value changes with stable classNames', () => {
    const merge = vi.fn((...parts: Array<string | undefined>) => twMerge(...parts))
    const stableClassNames = { control: 'bg-white' }
    const { rerender } = render(
      <MentionsInput value="a" mergeClassNames={merge} classNames={stableClassNames}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const initialStaticCalls = merge.mock.calls.filter(([first]) => first?.includes('bg-rm-card'))
    expect(initialStaticCalls).toHaveLength(1)

    rerender(
      <MentionsInput value="ab" mergeClassNames={merge} classNames={stableClassNames}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const afterRerenderStaticCalls = merge.mock.calls.filter(([first]) =>
      first?.includes('bg-rm-card')
    )
    expect(afterRerenderStaticCalls).toHaveLength(1)
  })

  it('tolerates null classNames and null slot values from untyped JavaScript callers', () => {
    const { rerender } = render(
      <MentionsInput value="" classNames={null as unknown as Record<string, string>}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    expect(slot('control').className).toBe('border border-rm-border bg-rm-card text-rm-foreground')

    rerender(
      <MentionsInput
        value=""
        classNames={{
          control: null as unknown as undefined,
          input: (() => null) as unknown as undefined,
        }}
      >
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    expect(slot('control').className).toBe('border border-rm-border bg-rm-card text-rm-foreground')
    expect(slot('input')).toHaveClass('w-full', 'text-inherit')

    rerender(
      <MentionsInput
        value=""
        mergeClassNames={twMerge}
        classNames={{ control: 'bg-gray-900 text-gray-100' }}
      >
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    expect(slot('control').className).toBe('border border-rm-border bg-gray-900 text-gray-100')
    expect(slot('input')).toHaveClass('text-inherit')
  })
})

describe('Mention with default classes', () => {
  it('joins its default classes and className when no MentionsInput renders it', () => {
    const { container } = render(<Mention trigger="@" data={[]} display="Ada" className="chip" />)

    expect(container.firstElementChild?.className).toBe('rounded-md bg-rm-primary/20 chip')
    expect(container.firstElementChild).toHaveAttribute('data-slot', 'mention')
  })

  it('joins its default classes with what a class function returns for each mention', () => {
    render(
      <MentionsInput value="@[First entry](first) @[Gone](gone)" mergeClassNames={twMerge}>
        <Mention
          trigger="@"
          data={data}
          className={({ id }) =>
            data.some((item) => item.id === id) ? undefined : 'bg-transparent'
          }
        />
      </MentionsInput>
    )

    const mentions = [...document.querySelectorAll('[data-slot="mention"]')]
    expect(mentions.map((mention) => mention.className)).toEqual([
      'rounded-md bg-rm-primary/20',
      'rounded-md bg-transparent',
    ])
  })
})

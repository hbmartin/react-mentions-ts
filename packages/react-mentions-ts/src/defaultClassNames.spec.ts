import { twMerge } from 'tailwind-merge'
import type { SlotClassName } from 'react-mentions-ts-core'
import { joinClassNames } from './classMerger'
import { buildClassNames } from './defaultClassNames'

const resolve = <State>(className: SlotClassName<State> | undefined, state: State) =>
  typeof className === 'function' ? className(state) : className

// The classes each slot had before the package was split, written out so a change to any
// of them shows here.
const INPUT = [
  'w-full m-0 box-border text-inherit transition placeholder:text-rm-muted-foreground',
  '[font-family:inherit] [font-size:inherit] [letter-spacing:inherit]',
].join(' ')
const ITEM = [
  'cursor-pointer select-none text-sm text-rm-muted-foreground transition-colors hover:bg-rm-muted',
  'data-[focused=true]:bg-rm-primary/10 data-[focused=true]:text-rm-primary',
].join(' ')
const STATUS = 'px-4 py-2.5 text-left text-sm leading-relaxed'

describe('buildClassNames', () => {
  it('gives each slot with the same class in every state its default classes', () => {
    const {
      input: _input,
      suggestionItem: _suggestionItem,
      suggestionsStatus: _suggestionsStatus,
      ...staticSlots
    } = buildClassNames(joinClassNames)

    expect(staticSlots).toEqual({
      control: 'border border-rm-border bg-rm-card text-rm-foreground',
      highlighter: undefined,
      highlighterSubstring: undefined,
      highlighterCaret: undefined,
      inlineSuggestion: 'opacity-80',
      inlineSuggestionText: 'items-baseline text-rm-muted-foreground',
      inlineSuggestionPrefix: undefined,
      inlineSuggestionSuffix: undefined,
      suggestions:
        'z-[100] box-border w-full min-w-[16rem] border border-rm-border bg-rm-popover text-rm-popover-foreground backdrop-blur supports-[backdrop-filter]:bg-rm-popover/95',
      suggestionsList:
        'm-0 max-h-64 list-none divide-y divide-rm-border overflow-y-auto scroll-py-1 p-0 focus:outline-none',
      suggestionDisplay: 'inline-block',
      suggestionHighlight: 'font-semibold text-rm-primary',
      loadingIndicator: 'flex justify-center py-4',
      loadingSpinner:
        'flex items-center gap-2 text-rm-primary appearance-none border-0 bg-transparent p-0',
      loadingSpinnerElement:
        'inline-block h-1.5 w-1.5 animate-bounce motion-reduce:animate-none rounded-full bg-current',
    })
  })

  it('never calls the class merger for slots where both default and app classes are empty', () => {
    const merge = vi.fn(joinClassNames)
    const classNames = buildClassNames(merge, { highlighter: '' })

    expect(classNames.highlighter).toBeUndefined()
    expect(classNames.inlineSuggestionSuffix).toBeUndefined()
    expect(
      merge.mock.calls.filter((args) => args.every((arg) => arg === undefined || arg === ''))
    ).toEqual([])
  })

  it('never forwards the focused item class, which it merges into the item class', () => {
    const classNames = buildClassNames(joinClassNames, { suggestionItemFocused: 'app-focused' })

    expect(classNames).not.toHaveProperty('suggestionItemFocused')
  })

  it('adds the multi-line classes to the input only when it is not single-line', () => {
    const { input } = buildClassNames(joinClassNames)

    expect(resolve(input, { singleLine: true })).toBe(INPUT)
    expect(resolve(input, { singleLine: false })).toBe(
      `${INPUT} h-full overflow-hidden resize-none`
    )
  })

  it('gives a plain-text status its default classes by type, and a custom node none', () => {
    const { suggestionsStatus } = buildClassNames(joinClassNames)

    expect(resolve(suggestionsStatus, { type: 'empty', plainText: true })).toBe(
      `${STATUS} text-rm-muted-foreground`
    )
    expect(resolve(suggestionsStatus, { type: 'error', plainText: true })).toBe(
      `${STATUS} text-rm-destructive`
    )
    expect(resolve(suggestionsStatus, { type: 'empty', plainText: false })).toBeUndefined()
    expect(resolve(suggestionsStatus, { type: 'error', plainText: false })).toBeUndefined()
  })

  it('joins the classes of the app after the defaults, in order', () => {
    const classNames = buildClassNames(joinClassNames, {
      control: 'bg-white',
      highlighter: 'px-2 px-4',
      input: 'h-40',
      suggestionItem: 'text-slate-600',
      suggestionItemFocused: 'text-indigo-600',
      suggestionsStatus: 'px-2',
    })

    expect(classNames.control).toBe(
      'border border-rm-border bg-rm-card text-rm-foreground bg-white'
    )
    expect(classNames.highlighter).toBe('px-2 px-4')
    expect(resolve(classNames.input, { singleLine: false })).toBe(
      `${INPUT} h-full overflow-hidden resize-none h-40`
    )
    expect(resolve(classNames.suggestionItem, { focused: false })).toBe(`${ITEM} text-slate-600`)
    expect(resolve(classNames.suggestionItem, { focused: true })).toBe(
      `${ITEM} text-slate-600 text-indigo-600`
    )
    expect(resolve(classNames.suggestionsStatus, { type: 'empty', plainText: true })).toBe(
      `${STATUS} text-rm-muted-foreground px-2`
    )
    expect(resolve(classNames.suggestionsStatus, { type: 'empty', plainText: false })).toBe('px-2')
  })

  it('lets the class of the app win a conflict when the class merger is twMerge', () => {
    const classNames = buildClassNames(twMerge, {
      control: 'bg-white',
      highlighter: 'px-2 px-4',
      input: 'h-40',
      suggestionItem: 'text-slate-600',
      suggestionItemFocused: 'text-indigo-600',
      suggestionsStatus: 'px-2 text-rose-600',
    })

    expect(classNames.control).toBe('border border-rm-border text-rm-foreground bg-white')
    // A slot with no default still goes through the class merger, as it did before the split.
    expect(classNames.highlighter).toBe('px-4')

    const input = resolve(classNames.input, { singleLine: false })?.split(' ')
    expect(input).toContain('h-40')
    expect(input).not.toContain('h-full')
    expect(input).toContain('overflow-hidden')

    // The focused class wins over the item class, and the item class over the default.
    const unfocused = resolve(classNames.suggestionItem, { focused: false })?.split(' ')
    expect(unfocused).toContain('text-slate-600')
    expect(unfocused).not.toContain('text-rm-muted-foreground')
    const focused = resolve(classNames.suggestionItem, { focused: true })?.split(' ')
    expect(focused).toContain('text-indigo-600')
    expect(focused).not.toContain('text-slate-600')

    expect(resolve(classNames.suggestionsStatus, { type: 'error', plainText: true })).toBe(
      'py-2.5 text-left text-sm leading-relaxed px-2 text-rose-600'
    )
  })

  it('strips text-rm-foreground on control and text-inherit on input for conflicting colors with twMerge while keeping them for font sizes', () => {
    const colored = buildClassNames(twMerge, {
      control: 'bg-gray-900 text-gray-100',
      input: 'text-gray-100',
    })
    expect(colored.control).toBe('border border-rm-border bg-gray-900 text-gray-100')
    const coloredInput = resolve(colored.input, { singleLine: true })?.split(' ')
    expect(coloredInput).toContain('text-gray-100')
    expect(coloredInput).not.toContain('text-inherit')

    const sized = buildClassNames(twMerge, {
      control: 'text-sm',
      input: 'text-sm',
    })
    expect(sized.control).toBe('border border-rm-border bg-rm-card text-rm-foreground text-sm')
    const sizedInput = resolve(sized.input, { singleLine: true })?.split(' ')
    expect(sizedInput).toContain('text-inherit')
    expect(sizedInput).toContain('text-sm')
  })

  it('tolerates null classNames and normalizes null or non-string slot values before calling a custom merger', () => {
    const fromNull = buildClassNames(
      joinClassNames,
      null as unknown as Parameters<typeof buildClassNames>[1]
    )
    expect(fromNull.control).toBe('border border-rm-border bg-rm-card text-rm-foreground')

    const receivedArgs: Array<Array<string | undefined>> = []
    const strictMerger = (...parts: Array<string | undefined>): string => {
      receivedArgs.push(parts)
      for (const part of parts) {
        if (part !== undefined && typeof part !== 'string') {
          throw new TypeError(`Unexpected non-string part: ${String(part)}`)
        }
      }
      return parts.filter(Boolean).join(' ')
    }

    const sanitized = buildClassNames(strictMerger, {
      control: null as unknown as undefined,
      highlighter: null as unknown as undefined,
      input: (() => null) as unknown as undefined,
      suggestionItem: false as unknown as undefined,
      suggestionItemFocused: null as unknown as undefined,
      suggestionsStatus: (() => 123) as unknown as undefined,
    })

    expect(sanitized.control).toBe('border border-rm-border bg-rm-card text-rm-foreground')
    expect(sanitized.highlighter).toBeUndefined()
    expect(resolve(sanitized.input, { singleLine: true })).toBe(INPUT)
    expect(resolve(sanitized.suggestionItem, { focused: true })).toBe(ITEM)
    expect(
      resolve(sanitized.suggestionsStatus, { type: 'empty', plainText: false })
    ).toBeUndefined()
    expect(
      receivedArgs.every((args) =>
        args.every((arg) => arg === undefined || typeof arg === 'string')
      )
    ).toBe(true)

    // A custom merger that returns null at runtime degrades cleanly to undefined.
    const nullReturningMerger = () => null as unknown as string
    const degraded = buildClassNames(nullReturningMerger, { control: 'custom' })
    expect(degraded.control).toBeUndefined()
  })

  it('passes an empty string on, so a class merger can tell it from a slot left out', () => {
    // The last class given replaces the ones before it, and an empty one drops them.
    const replace = (...parts: Array<string | undefined>): string =>
      parts.findLast((part) => part !== undefined) ?? ''
    const classNames = buildClassNames(replace, {
      control: '',
      input: '',
      suggestionItem: () => '',
      suggestionsStatus: '',
    })

    expect(classNames.control).toBeUndefined()
    expect(resolve(classNames.input, { singleLine: true })).toBeUndefined()
    expect(resolve(classNames.suggestionItem, { focused: false })).toBeUndefined()
    expect(
      resolve(classNames.suggestionsStatus, { type: 'empty', plainText: true })
    ).toBeUndefined()
    // Slots left out keep their defaults.
    expect(classNames.suggestionDisplay).toBe('inline-block')

    const focused = buildClassNames(replace, { suggestionItem: 'app', suggestionItemFocused: '' })
    expect(resolve(focused.suggestionItem, { focused: false })).toBe('app')
    expect(resolve(focused.suggestionItem, { focused: true })).toBeUndefined()
  })

  it('gives a class function of the app the state of its slot', () => {
    const input = vi.fn(({ singleLine }: { singleLine: boolean }) => (singleLine ? 'one' : 'many'))
    const suggestionItem = vi.fn(({ focused }: { focused: boolean }) => (focused ? 'on' : 'off'))
    const suggestionsStatus = vi.fn(
      ({ type, plainText }: { type: 'empty' | 'error'; plainText: boolean }) =>
        plainText ? `text-${type}` : undefined
    )
    const classNames = buildClassNames(joinClassNames, { input, suggestionItem, suggestionsStatus })

    expect(resolve(classNames.input, { singleLine: true })).toBe(`${INPUT} one`)
    expect(resolve(classNames.suggestionItem, { focused: true })).toBe(`${ITEM} on`)
    expect(resolve(classNames.suggestionsStatus, { type: 'error', plainText: true })).toBe(
      `${STATUS} text-rm-destructive text-error`
    )
    expect(
      resolve(classNames.suggestionsStatus, { type: 'error', plainText: false })
    ).toBeUndefined()
    expect(input).toHaveBeenCalledWith({ singleLine: true })
    expect(suggestionItem).toHaveBeenCalledWith({ focused: true })
    expect(suggestionsStatus).toHaveBeenCalledWith({ type: 'error', plainText: false })
  })
})

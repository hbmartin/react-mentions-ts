import * as documentEngine from '../src/engine/document'
import { useOwnerBinding } from '../src/useOwnerBinding'
import React from 'react'
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import type { Mock, MockInstance } from 'vitest'
import * as mentionsInputLayout from '../src/MentionsInputLayout'
import * as readConfigFromChildrenModule from '../src/utils/readConfigFromChildren'
import { makeTriggerRegex } from '../src/utils/makeTriggerRegex'
import {
  Mention,
  MentionsInput,
  createMarkupSerializer,
  createPlainTextSerializer,
} from '../src/index'
import { useMentionsComposition } from '../src/useMentionsComposition'
import { useSuggestionKeys } from '../src/useSuggestionKeys'
import { useCaretLayout } from '../src/useCaretLayout'
import { useMentionValueSnapshot } from '../src/useMentionValueSnapshot'
import { useMentionsEditing } from '../src/useMentionsEditing'
import { useMentionsInputState } from '../src/MentionsInputState'
import { useSuggestionsQuery } from '../src/useSuggestionsQuery'
import { restoreRealTimers } from './realTimers'
import type {
  InputComponentProps,
  InputElement,
  MentionsInputChangeEvent,
  MentionsInputHandle,
  MentionsInputProps,
  MentionSearchContext,
  MentionSerializer,
  QueryInfo,
} from '../src/types'
const mentionSerializer1 = createMarkupSerializer('@[__display__](__id__)|0')
const mentionSerializer2 = createMarkupSerializer('@[__display__](__id__)|1')
const mentionSerializer3 = createMarkupSerializer('#[__display__](__id__)')
const mentionSerializer4 = createMarkupSerializer('@[__display__](__id__)')
const mentionSerializer5 = createMarkupSerializer('%[__display__](__id__)')
const mentionSerializer6 = createMarkupSerializer('[__id__]')

const data = [
  { id: 'first', value: 'First entry' },
  { id: 'second', value: 'Second entry' },
  { id: 'third', value: 'Third' },
]

function insertion(markup: string, id: string | number, prefix = '', suffix = '') {
  return {
    markup: prefix + markup + suffix,
    mention: { start: prefix.length, end: prefix.length + markup.length },
    expectedId: String(id),
  }
}
const createColonSerializer = (): MentionSerializer => ({
  insert: ({ id }) => insertion(`:${id}`, id),
  findAll: (value) => {
    const regex = /:(\S+)/g
    const matches = []
    let match: RegExpExecArray | null
    while ((match = regex.exec(value)) !== null) {
      matches.push({
        markup: match[0],
        index: match.index,
        id: match[1],
        display: null,
      })
    }
    return matches
  },
})

// Custom controls whose kind differs from what `singleLine` renders.
const CustomInputControl = React.forwardRef<HTMLInputElement, InputComponentProps>((props, ref) => (
  <input ref={ref} {...props} />
))
const CustomTextareaControl = React.forwardRef<HTMLTextAreaElement, InputComponentProps>(
  (props, ref) => <textarea ref={ref} {...props} />
)

const getLastMentionsChange = (mock: Mock): MentionsInputChangeEvent => {
  const calls = mock.mock.calls
  if (calls.length === 0) {
    throw new Error('Expected onMentionsChange to have been called')
  }
  return calls[calls.length - 1][0] as MentionsInputChangeEvent
}

const parseBorderWidth = (value: string): number => {
  const parsed = Number.parseFloat(value || '0')
  return Number.isNaN(parsed) ? 0 : parsed
}

const scrollSuggestionsNearBottom = (): HTMLUListElement => {
  const list = document.querySelector('[data-slot="suggestions-list"]') as HTMLUListElement | null
  if (!list) {
    throw new Error('Expected suggestions list to be rendered')
  }

  Object.defineProperty(list, 'scrollHeight', { value: 200, configurable: true })
  Object.defineProperty(list, 'clientHeight', { value: 100, configurable: true })
  list.scrollTop = 60
  fireEvent.scroll(list)
  return list
}

const MentionsInputInternalsHarness = React.forwardRef<MentionsInputHandle, MentionsInputProps>(
  (props, ref) => {
    const { state, stateRef, setState } = useMentionsInputState()
    const { preparedChildren, currentSnapshot, cacheSnapshot } = useMentionValueSnapshot(
      props.children,
      props.value
    )
    const config = preparedChildren.config
    const mentionChildren = preparedChildren.mentionChildren
    const inputElementRef = React.useRef<InputElement | null>(null)
    const [mounted, setMounted] = React.useState<InputElement | null>(null)
    const owner = useOwnerBinding(currentSnapshot, false, inputElementRef, state, setState)
    const composition = useMentionsComposition({ stateRef, inputElementRef })
    const suggestionsQuery = useSuggestionsQuery({
      props,
      owner,
      composing: composition.isComposingRef,
      setState,
      mentionChildren,
      config,
    })
    const isInlineAutocomplete = suggestionsQuery.inline
    const hasInlineSuggestion = suggestionsQuery.inlineSuggestionDetails !== null
    const canApplyInlineSuggestion = () => suggestionsQuery.getInlineSuggestionDetails() !== null
    const caretLayout = useCaretLayout({
      frame: owner.frame,
      props,
      inputElementRef,
      mounted,
      state,
      stateRef,
      setState,
      isInlineAutocomplete,
      hasInlineSuggestion,
      getHasInlineSuggestion: () => suggestionsQuery.getInlineSuggestionDetails() !== null,
      suggestionsLayoutKey: suggestionsQuery.layoutKey,
    })
    const editing = useMentionsEditing({
      mounted,
      composition,
      propose: owner.propose,
      advanceSelection: owner.advanceSelection,
      nextCommand: owner.nextCommand,
      committed: owner.committed,
      answered: owner.answered,
      projection: owner.frame.view,
      props,
      stateRef,
      setState,
      inputElementRef: caretLayout.inputElementRef,
      config,
      acceptRow: suggestionsQuery.acceptRow,
      cacheSnapshot,
      updateMentionsQueries: suggestionsQuery.updateMentionsQueries,
      clearSuggestions: suggestionsQuery.clearSuggestions,
      requestHighlighterScrollSync: caretLayout.requestHighlighterScrollSync,
    })

    const { handleKeyDown, onFocusedOption, hasOption } = useSuggestionKeys(
      props,
      suggestionsQuery,
      editing
    )
    const selectFocused = () => {
      const row = suggestionsQuery.getFocusedSuggestionEntry()
      if (row) editing.addMention(row.result, row.queryInfo)
    }
    React.useImperativeHandle(ref, () => {
      const handle = Object.assign(
        {
          insertText: editing.insertText,
          resetTextareaHeight: caretLayout.resetTextareaHeight,
          updateSuggestionsPosition: caretLayout.updateSuggestionsPosition,
          updateInlineSuggestionPosition: caretLayout.updateInlineSuggestionPosition,
          updateHighlighterScroll: caretLayout.updateHighlighterScroll,
          requestHighlighterScrollSync: caretLayout.requestHighlighterScrollSync,
          requestViewSync: caretLayout.requestViewSync,
          flushPendingViewSync: caretLayout.flushPendingViewSync,
          scheduleHighlighterRecompute: caretLayout.scheduleHighlighterRecompute,
          ensureGeneratedIdIfNeeded: caretLayout.ensureGeneratedIdIfNeeded,
          updateMentionsQueries: suggestionsQuery.updateMentionsQueries,
          clearSuggestions: suggestionsQuery.clearSuggestions,
          loadMoreSuggestions: suggestionsQuery.loadMoreSuggestions,
          shiftFocus: suggestionsQuery.shiftFocus,
          selectFocused,
          addMention: editing.addMention,
          canApplyInlineSuggestion,
          handleKeyDown,
          handleClipboard: editing.handleClipboard,
          saveSelectionToClipboard: editing.saveSelectionToClipboard,
          syncSelectionFromInput: editing.syncSelectionFromInput,
          handleChange: editing.handleChange,
          handleDocumentScroll: caretLayout.handleDocumentScroll,
          handleCompositionStart: editing.handleCompositionStart,
          handleCompositionEnd: editing.handleCompositionEnd,
          handleSuggestionsMouseDown: editing.handleSuggestionsMouseDown,
        },
        {}
      ) as MentionsInputHandle & Record<string, unknown>

      Object.defineProperties(handle, {
        state: {
          get: () => stateRef.current,
        },
        inputElement: {
          get: () => caretLayout.inputElementRef.current,
          set: (element: InputElement | null) => {
            caretLayout.inputElementRef.current = element
          },
        },
        highlighterElement: {
          get: () => caretLayout.highlighterElementRef.current,
          set: (element: HTMLDivElement | null) => {
            caretLayout.highlighterElementRef.current = element
          },
        },
        suggestionsElement: {
          get: () => caretLayout.suggestionsElementRef.current,
          set: (element: HTMLDivElement | null) => {
            caretLayout.suggestionsElementRef.current = element
          },
        },
        containerElement: {
          get: () => caretLayout.containerElementRef.current,
          set: (element: HTMLDivElement | null) => {
            caretLayout.containerElementRef.current = element
          },
        },
        _autoResizeFrame: {
          get: () => caretLayout.autoResizeFrameRef.current,
          set: (frame: number | null) => {
            caretLayout.autoResizeFrameRef.current = frame
          },
        },
        _scrollSyncFrame: {
          get: () => caretLayout.scrollSyncFrameRef.current,
          set: (frame: number | null) => {
            caretLayout.scrollSyncFrameRef.current = frame
          },
        },
        _pendingViewSync: {
          get: () => caretLayout.pendingViewSyncRef.current,
          set: (pendingViewSync: unknown) => {
            caretLayout.pendingViewSyncRef.current =
              pendingViewSync as typeof caretLayout.pendingViewSyncRef.current
          },
        },
        _isComposing: {
          get: () => editing.isComposingRef.current,
          set: (isComposing: boolean) => {
            editing.isComposingRef.current = isComposing
          },
        },
        setState: {
          value: setState,
        },
      })

      return handle
    })

    const { setInputRef } = caretLayout
    const mountInput = React.useCallback(
      (element: HTMLTextAreaElement | null) => {
        setInputRef(element)
        setMounted(element)
      },
      [setInputRef]
    )

    return (
      <div ref={caretLayout.setContainerElement}>
        <div data-slot="highlighter" ref={caretLayout.setHighlighterElement} />
        <textarea
          aria-label="test harness input"
          aria-controls="test-harness-suggestions"
          aria-expanded={hasOption}
          aria-activedescendant={
            hasOption ? `test-option-${suggestionsQuery.focusIndex}` : undefined
          }
          ref={mountInput}
          role="combobox"
          value={currentSnapshot.plainText}
          onBlur={editing.handleBlur}
          onChange={editing.handleChange}
          onCompositionEnd={editing.handleCompositionEnd}
          onCompositionStart={editing.handleCompositionStart}
          onSelect={editing.handleSelect}
        />
        <div ref={caretLayout.setSuggestionsElement}>
          <ul id="test-harness-suggestions" role="listbox">
            {suggestionsQuery.visible.map((row, index) => (
              <li
                key={row.result.id}
                id={`test-option-${index}`}
                role="option"
                ref={
                  index === suggestionsQuery.focusIndex
                    ? (node) => onFocusedOption(node, row)
                    : undefined
                }
                aria-selected={index === suggestionsQuery.focusIndex}
              />
            ))}
          </ul>
        </div>
      </div>
    )
  }
) as typeof MentionsInput

function mountCaret(highlighter: HTMLDivElement, left = 0, top = 0) {
  const marker = document.createElement('span')
  marker.setAttribute('data-mentions-caret', '')
  Object.defineProperties(marker, { offsetLeft: { value: left }, offsetTop: { value: top } })
  highlighter.append(marker)
}
const PublicMentionsInput = MentionsInput

describe('MentionsInput', () => {
  it('should render a textarea by default.', () => {
    render(
      <MentionsInput value="">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    // MentionsInput renders both textarea and input, but only one is visible
    const textarea = screen.getByDisplayValue('')
    expect(textarea).toBeInTheDocument()
    expect(textarea.tagName).toBe('TEXTAREA')
  })

  it('defaults to an empty input value when value is omitted.', () => {
    render(
      <MentionsInput>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(screen.getByRole<InputElement>('combobox')).toHaveValue('')
  })

  it('leaves spell checking to the browser by default.', () => {
    render(
      <MentionsInput value="">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(screen.getByDisplayValue('')).not.toHaveAttribute('spellcheck')
  })

  it('turns spell checking off when asked to.', () => {
    render(
      <MentionsInput value="" spellCheck={false}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(screen.getByDisplayValue('')).toHaveAttribute('spellcheck', 'false')
  })

  it('aligns whitespace and break handling between the textarea and highlighter layers.', () => {
    const { container } = render(
      <MentionsInput value="">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    const highlighter = container.querySelector('[data-slot="highlighter"]')
    expect(highlighter).not.toBeNull()
    expect(textarea).toHaveStyle({ whiteSpace: 'pre-wrap', overflowWrap: 'break-word' })
    expect(highlighter).toHaveStyle({ whiteSpace: 'pre-wrap', overflowWrap: 'break-word' })
  })

  it('keeps the root positioned whatever style the app passes', () => {
    const { container } = render(
      <MentionsInput value="" style={{ position: 'static', margin: 4 }}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const root = container.firstElementChild
    expect(root).toHaveStyle({ position: 'relative', margin: '4px' })
  })

  it('should allow enabling spell checking via the spellCheck prop.', () => {
    render(
      <MentionsInput value="" spellCheck>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByDisplayValue('')
    expect(textarea).toHaveAttribute('spellcheck', 'true')
  })

  it('omits editing handlers when the input is read-only or disabled.', () => {
    const onChange = vi.fn()
    const onMentionsChange = vi.fn()
    const { rerender } = render(
      <MentionsInput value="fixed" readOnly onChange={onChange} onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const readOnlyInput = screen.getByRole<InputElement>('combobox')
    fireEvent.change(readOnlyInput, { target: { value: 'changed' } })

    expect(readOnlyInput).toHaveAttribute('readonly')
    expect(onChange).not.toHaveBeenCalled()
    expect(onMentionsChange).not.toHaveBeenCalled()

    rerender(
      <MentionsInput value="fixed" disabled onChange={onChange} onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const disabledInput = screen.getByRole<InputElement>('combobox')
    fireEvent.change(disabledInput, { target: { value: 'changed' } })

    expect(disabledInput).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
    expect(onMentionsChange).not.toHaveBeenCalled()
  })

  it('should render a regular input when singleLine is set to true.', () => {
    render(
      <MentionsInput value="" singleLine>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    // When singleLine is true, the visible input should be an input element
    const input = screen.getByDisplayValue('')
    expect(input).toBeInTheDocument()
    expect(input.tagName).toBe('INPUT')
  })

  describe('single-line versus multi-line modes', () => {
    it('switches DOM structure and data attributes when toggling modes.', () => {
      const { container, rerender } = render(
        <MentionsInput value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const initialRoot = container.firstElementChild as HTMLElement
      expect(initialRoot).toHaveAttribute('data-slot', 'root')
      expect(initialRoot).toHaveAttribute('data-multi-line', 'true')
      expect(initialRoot).not.toHaveAttribute('data-single-line')

      let inputElement = container.querySelector('[data-slot="input"]') as HTMLElement
      expect(inputElement.tagName).toBe('TEXTAREA')
      expect(inputElement).toHaveAttribute('data-multi-line', 'true')
      expect(inputElement).not.toHaveAttribute('data-single-line')

      rerender(
        <MentionsInput value="" singleLine>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const updatedRoot = container.firstElementChild as HTMLElement
      expect(updatedRoot).toHaveAttribute('data-single-line', 'true')
      expect(updatedRoot).not.toHaveAttribute('data-multi-line')

      inputElement = container.querySelector('[data-slot="input"]') as HTMLElement
      expect(inputElement.tagName).toBe('INPUT')
      expect(inputElement).toHaveAttribute('data-single-line', 'true')
      expect(inputElement).not.toHaveAttribute('data-multi-line')
    })

    it('keeps the highlighter whitespace handling in sync with the singleLine prop.', () => {
      const { container, rerender } = render(
        <MentionsInput value="Hello">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const control = container.querySelector('[data-slot="control"]') as HTMLElement
      const initialHighlighter = control.firstElementChild as HTMLElement
      expect(initialHighlighter).toHaveStyle({ whiteSpace: 'pre-wrap', overflowWrap: 'break-word' })

      rerender(
        <MentionsInput value="Hello" singleLine>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const updatedControl = container.querySelector('[data-slot="control"]') as HTMLElement
      const updatedHighlighter = updatedControl.firstElementChild as HTMLElement
      expect(updatedHighlighter).toHaveStyle({ whiteSpace: 'pre', overflowWrap: 'normal' })
    })
  })

  describe('validation', () => {
    let consoleError: MockInstance

    beforeEach(() => {
      consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
      consoleError.mockRestore()
    })

    it('should throw when children include non-mention elements.', () => {
      expect(() =>
        render(
          <MentionsInput value="">
            <div>Invalid child</div>
          </MentionsInput>
        )
      ).toThrow('MentionsInput only accepts Mention components as children. Found: div')
    })

    it('should throw when children include non-element content.', () => {
      // @ts-expect-error A JavaScript caller can still supply invalid children.
      expect(() => render(<MentionsInput value="">text child</MentionsInput>)).toThrow(
        'MentionsInput only accepts Mention components as children. Found: unknown component'
      )
    })

    it('should allow multiple Mention children to share the same trigger.', async () => {
      render(
        <MentionsInput value="@a">
          <Mention
            definition={{ kind: '@-1', serializer: mentionSerializer1 }}
            trigger="@"
            data={[{ id: 'alice', display: 'Alice' }]}
          />
          <Mention
            definition={{ kind: '@-2', serializer: mentionSerializer2 }}
            trigger="@"
            data={[{ id: 'acme', display: 'Acme Team' }]}
          />
        </MentionsInput>
      )

      const combobox = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(combobox)
      combobox.setSelectionRange(2, 2)
      fireEvent.select(combobox)

      await waitFor(() => {
        const options = screen.getAllByRole('option', { hidden: true })
        expect(options).toHaveLength(2)
      })
    })

    it('should support custom Mention components that wrap the base Mention.', () => {
      const MyMention = (props: React.ComponentProps<typeof Mention>) => (
        <Mention className="coolStyle" {...props} />
      )

      const mentionId = data[0].id
      const mentionDisplay = data[0].value
      const valueWithMention = `@[${mentionDisplay}](${mentionId})`

      const { container } = render(
        <MentionsInput value={valueWithMention}>
          <MyMention trigger="@" data={data} />
        </MentionsInput>
      )

      expect(consoleError).not.toHaveBeenCalled()

      const renderedMention = container.querySelector('[data-slot="highlighter"] .coolStyle')
      expect(renderedMention).not.toBeNull()
      expect(renderedMention?.textContent).toContain(mentionDisplay)
    })
  })

  it('should show a list of suggestions once the trigger key has been entered.', async () => {
    render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)

    // Set selection after the trigger character
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    // Wait for suggestions to appear
    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })
  })

  it('refreshes suggestions immediately after ordinary input changes.', async () => {
    let value = ''
    const handleChange = vi.fn(
      (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        value = event.target.value
        renderResult.rerender(
          <MentionsInput value={value} onChange={handleChange}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }
    )
    const renderResult = render(
      <MentionsInput value={value} onChange={handleChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(0, 0)
    fireEvent.change(textarea, {
      target: {
        value: '@',
        selectionStart: 1,
        selectionEnd: 1,
      },
      nativeEvent: {
        data: '@',
        isComposing: false,
      },
    })

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })
  })

  it('should be possible to navigate through the suggestions with the up and down arrows.', async () => {
    render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    // Wait for suggestions to appear
    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })

    // Get initial focused suggestion
    let suggestions = screen.getAllByRole('option', { hidden: true })
    expect(suggestions[0]).toHaveAttribute('aria-selected', 'true')

    // Press down arrow
    fireEvent.keyDown(textarea, { key: 'ArrowDown', keyCode: 40 })

    suggestions = screen.getAllByRole('option', { hidden: true })
    expect(suggestions[0]).toHaveAttribute('aria-selected', 'false')
    expect(suggestions[1]).toHaveAttribute('aria-selected', 'true')

    // Press up arrow
    fireEvent.keyDown(textarea, { key: 'ArrowUp', keyCode: 38 })

    suggestions = screen.getAllByRole('option', { hidden: true })
    expect(suggestions[0]).toHaveAttribute('aria-selected', 'true')
    expect(suggestions[1]).toHaveAttribute('aria-selected', 'false')
  })

  it('forwards unhandled keydown events while overlay suggestions are open.', async () => {
    const onKeyDown = vi.fn()
    render(
      <MentionsInput value="@" onKeyDown={onKeyDown}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })

    fireEvent.keyDown(textarea, { key: 'a' })

    expect(onKeyDown).toHaveBeenCalledTimes(1)
  })

  it('passes through handled overlay keys while suggestions are closed.', () => {
    const onKeyDown = vi.fn()
    render(
      <MentionsInput value="plain" onKeyDown={onKeyDown}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

    expect(onKeyDown).toHaveBeenCalledTimes(1)
  })

  it('should update the focused suggestion when hovering over items.', async () => {
    render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const combobox = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(combobox)
    combobox.setSelectionRange(1, 1)
    fireEvent.select(combobox)

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(1)
    })

    const initialSuggestions = screen.getAllByRole('option', { hidden: true })
    expect(initialSuggestions[0]).toHaveAttribute('aria-selected', 'true')

    fireEvent.mouseEnter(initialSuggestions[1])

    await waitFor(() => {
      const updatedSuggestions = screen.getAllByRole('option', { hidden: true })
      expect(updatedSuggestions[1]).toHaveAttribute('aria-selected', 'true')
      expect(updatedSuggestions[0]).toHaveAttribute('aria-selected', 'false')
    })

    const activeDescendant = combobox.getAttribute('aria-activedescendant')
    const refreshedSuggestions = screen.getAllByRole('option', { hidden: true })
    expect(activeDescendant).toBe(refreshedSuggestions[1].id)
  })

  it('keeps arrow-key navigation ahead of a stationary hovered suggestion.', async () => {
    render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const combobox = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(combobox)
    combobox.setSelectionRange(1, 1)
    fireEvent.select(combobox)

    await waitFor(() => {
      expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(data.length)
    })

    let suggestions = screen.getAllByRole('option', { hidden: true })
    fireEvent.mouseEnter(suggestions[1], { clientX: 20, clientY: 20 })

    await waitFor(() => {
      suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions[1]).toHaveAttribute('aria-selected', 'true')
    })

    fireEvent.keyDown(combobox, { key: 'ArrowDown', keyCode: 40 })

    suggestions = screen.getAllByRole('option', { hidden: true })
    expect(suggestions[2]).toHaveAttribute('aria-selected', 'true')

    fireEvent.mouseEnter(suggestions[1], { clientX: 20, clientY: 20 })

    suggestions = screen.getAllByRole('option', { hidden: true })
    expect(suggestions[2]).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(combobox, { key: 'ArrowDown', keyCode: 40 })

    suggestions = screen.getAllByRole('option', { hidden: true })
    expect(suggestions[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('should be possible to select a suggestion with enter.', async () => {
    const onMentionsChange = vi.fn()

    render(
      <MentionsInput value="@" onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    // Wait for suggestions to appear
    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })

    // Press enter to select the first suggestion
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

    // Verify onMentionsChange was called with the selected mention
    await waitFor(() => {
      expect(onMentionsChange).toHaveBeenCalled()
      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.value).toContain(data[0].id)
      expect(payload.cause).toMatchObject({ type: 'pick', choice: { id: data[0].id } })
      expect(payload.cause.type).toBe('pick')
    })
  })

  const handlePattern = /[A-Za-z0-9_]{1,25}/
  const handles = createPlainTextSerializer('@', { idPattern: handlePattern })
  const defaultHandles = createPlainTextSerializer('@')
  it('shows a plain-text mention as stored and puts the caret after it', async () => {
    const onMentionsChange = vi.fn()
    const PlainTextInput = () => {
      const [value, setValue] = React.useState('hi @al and more')

      return (
        <MentionsInput
          value={value}
          onMentionsChange={(change) => {
            onMentionsChange(change)
            setValue(change.value)
          }}
        >
          <Mention
            definition={{
              kind: '@',
              serializer: handles,
            }}
            trigger="@"
            data={[{ id: 'alice', display: 'Alice Liddell' }]}
          />
        </MentionsInput>
      )
    }

    render(<PlainTextInput />)

    const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(6, 6)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
    })

    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

    await waitFor(() => {
      expect(textarea.value).toBe('hi @alice and more')
      expect(textarea.selectionStart).toBe('hi @alice'.length)
    })
    const payload = getLastMentionsChange(onMentionsChange)
    expect(payload.value).toBe('hi @alice and more')
    expect(payload.plainTextValue).toBe('hi @alice and more')
    expect(payload.mentions).toEqual([
      expect.objectContaining({
        id: 'alice',
        display: '@alice',
        plain: expect.objectContaining({ start: 3 }),
      }),
    ])
  })

  describe('plain-text mentions are edited as text', () => {
    const plainTextData = [
      { id: 'alan', display: 'Alan Turing' },
      { id: 'alice', display: 'Alice Liddell' },
    ]

    const PlainTextInput = ({
      initialValue,
      onMentionsChange,
      idPattern = handlePattern,
      suggestionsDisplay,
    }: {
      initialValue: string
      onMentionsChange: (change: MentionsInputChangeEvent) => void
      idPattern?: RegExp
      suggestionsDisplay?: 'inline'
    }) => {
      const [value, setValue] = React.useState(initialValue)
      const serializer = React.useMemo(
        () => createPlainTextSerializer('@', { idPattern }),
        [idPattern]
      )

      return (
        <MentionsInput
          value={value}
          suggestionsDisplay={suggestionsDisplay}
          onMentionsChange={(change) => {
            onMentionsChange(change)
            setValue(change.value)
          }}
        >
          <Mention
            definition={{ kind: '@', serializer: serializer }}
            trigger="@"
            data={plainTextData}
          />
        </MentionsInput>
      )
    }

    it('replaces the whole mention when picking with the caret inside it', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PlainTextInput initialValue="hi @alice and more" onMentionsChange={onMentionsChange} />
      )

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(6, 6)
      fireEvent.select(textarea)

      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
      })
      fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

      await waitFor(() => {
        expect(textarea.value).toBe('hi @alan and more')
        expect(textarea.selectionStart).toBe('hi @alan'.length)
      })
      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.cause.type).toBe('pick')
      expect(payload.cause).toMatchObject({ type: 'pick', choice: { id: 'alan' } })
      expect(payload.mentions).toEqual([expect.objectContaining({ id: 'alan', display: '@alan' })])
    })

    it('opens no list where a plain-text mention could not start', async () => {
      render(
        <MentionsInput value="#[Topic](42)@al hi @al">
          <Mention
            definition={{ kind: '#', serializer: mentionSerializer3 }}
            trigger="#"
            data={[{ id: 42, display: 'Topic' }]}
          />
          <Mention
            definition={{ kind: '@', serializer: defaultHandles }}
            trigger="@"
            data={plainTextData}
          />
        </MentionsInput>
      )

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      // `Topic@al`: stored as `#[Topic](42)@al`, which reads back as no mention.
      textarea.setSelectionRange(8, 8)
      fireEvent.select(textarea)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(screen.queryAllByRole('option', { hidden: true })).toHaveLength(0)

      textarea.setSelectionRange(15, 15)
      fireEvent.select(textarea)
      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
      })
    })

    it('reports typing in a mention as input, without atomic removals', () => {
      const onMentionsChange = vi.fn()
      render(<PlainTextInput initialValue="hi @a" onMentionsChange={onMentionsChange} />)

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(5, 5)
      fireEvent.change(textarea, {
        target: { value: 'hi @al', selectionStart: 6, selectionEnd: 6 },
      })

      const typed = getLastMentionsChange(onMentionsChange)
      expect(typed.cause.type).toBe('input')
      expect(typed.mentions).toEqual([expect.objectContaining({ id: 'al' })])

      fireEvent.change(textarea, { target: { value: 'hi ', selectionStart: 3, selectionEnd: 3 } })

      const deleted = getLastMentionsChange(onMentionsChange)
      expect(deleted.cause.type).toBe('input')
      expect(deleted.mentions).toEqual([])
      expect(deleted.removedAtomic).toEqual([])
      expect(typed.removedAtomic).toEqual([])
    })

    it('shows the list instead of an inline hint while the caret is inside a mention', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PlainTextInput
          initialValue="hi @alic"
          onMentionsChange={onMentionsChange}
          suggestionsDisplay="inline"
        />
      )

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(8, 8)
      fireEvent.select(textarea)
      await waitFor(() => {
        expect(document.querySelector('[data-slot="inline-suggestion-suffix"]')).toHaveTextContent(
          'e'
        )
      })
      expect(screen.queryByRole('listbox', { hidden: true })).toBeNull()
      expect(textarea).toHaveAttribute('aria-autocomplete', 'inline')

      // A hint at `@al|ic` would cover `ic`, so the list opens there instead.
      textarea.setSelectionRange(6, 6)
      fireEvent.select(textarea)
      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
      })
      expect(document.querySelector('[data-slot="inline-suggestion"]')).toBeNull()
      expect(textarea).toHaveAttribute('aria-autocomplete', 'list')

      fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })
      await waitFor(() => {
        expect(textarea.value).toBe('hi @alan')
      })
      expect(getLastMentionsChange(onMentionsChange).cause.type).toBe('pick')
    })

    it("keeps the rest of a handle when another trigger's pick ends inside it", async () => {
      const onMentionsChange = vi.fn()
      const Input = () => {
        const [value, setValue] = React.useState('#topic @alice')
        return (
          <MentionsInput
            value={value}
            onMentionsChange={(change) => {
              onMentionsChange(change)
              setValue(change.value)
            }}
          >
            <Mention
              definition={{ kind: 'mention', serializer: mentionSerializer3 }}
              trigger={/(#([^#]*))$/}
              data={() => [{ id: 't', display: 'Topic' }]}
            />
            <Mention
              definition={{ kind: '@', serializer: defaultHandles }}
              trigger="@"
              data={plainTextData}
            />
          </MentionsInput>
        )
      }
      render(<Input />)

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      // `#topic @al|ice`: the # query `topic @al` ends inside `@alice`, which isn't its own.
      textarea.setSelectionRange(10, 10)
      fireEvent.select(textarea)
      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true })[0]).toHaveTextContent('Topic')
      })
      fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('#[Topic](t)ice')
      })
      expect(textarea.selectionStart).toBe('Topic'.length)
    })

    it('reports nothing for a pick that would not read back as a mention', () => {
      const onMentionsChange = vi.fn()
      const ref = React.createRef<MentionsInputHandle>()
      render(
        <MentionsInputInternalsHarness
          ref={ref}
          value="#[Topic](42)@al hi @alice@bob"
          onMentionsChange={onMentionsChange}
        >
          <Mention
            definition={{ kind: '#', serializer: mentionSerializer3 }}
            trigger="#"
            data={[]}
          />
          <Mention
            definition={{
              kind: 'mention',
              serializer: createPlainTextSerializer('@', { idPattern: /[a-z@]+/ }),
            }}
            trigger={/(@([a-z]*))$/}
            data={plainTextData}
          />
        </MentionsInputInternalsHarness>
      )
      const instance = ref.current as unknown as {
        addMention: (suggestion: { id: string; display: string }, queryInfo: QueryInfo) => void
      }

      act(() => {
        // `Topic@al`: plain text right after a markup mention reads back as text.
        instance.addMention(
          { id: 'alice', display: 'Alice' },
          { childIndex: 1, query: 'al', querySequenceStart: 5, querySequenceEnd: 8 }
        )
        // `hi @alice@b|ob`: a query that starts inside a handle would merge into it.
        instance.addMention(
          { id: 'alan', display: 'Alan' },
          { childIndex: 1, query: 'b', querySequenceStart: 18, querySequenceEnd: 20 }
        )
      })

      expect(onMentionsChange).not.toHaveBeenCalled()
      expect(screen.getByRole<HTMLTextAreaElement>('combobox').value).toBe('Topic@al hi @alice@bob')
    })

    const PickInput = ({
      initialValue,
      onMentionsChange,
      singleLine = false,
      inputRef,
      children,
      ...rest
    }: {
      initialValue: string
      onMentionsChange: (change: MentionsInputChangeEvent) => void
      singleLine?: boolean
      inputRef?: React.Ref<MentionsInputHandle>
      children: MentionsInputProps['children']
    } & Pick<MentionsInputProps, 'rejectedPickKey' | 'onKeyDown' | 'onRejectedPick'>) => {
      const [value, setValue] = React.useState(initialValue)
      return (
        <MentionsInput
          {...rest}
          ref={inputRef}
          singleLine={singleLine}
          value={value}
          onMentionsChange={(change) => {
            onMentionsChange(change)
            setValue(change.value)
          }}
        >
          {children}
        </MentionsInput>
      )
    }

    const openAt = async (
      caret: number,
      root: HTMLElement = document.body
    ): Promise<HTMLTextAreaElement> => {
      const textarea = within(root).getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(caret, caret)
      fireEvent.select(textarea)
      await waitFor(() => {
        expect(within(root).getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
      })
      return textarea
    }

    const pickFirstAt = async (
      caret: number,
      root: HTMLElement = document.body
    ): Promise<HTMLTextAreaElement> => {
      const textarea = await openAt(caret, root)
      fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })
      return textarea
    }

    it('changes nothing for a pick that would run into the next word, and reports it', async () => {
      const onMentionsChange = vi.fn()
      const reportError = vi.fn()
      vi.stubGlobal('reportError', reportError)
      try {
        render(
          <PickInput initialValue="#topic @alice" onMentionsChange={onMentionsChange}>
            <Mention
              definition={{ kind: 'mention', serializer: createPlainTextSerializer('#') }}
              trigger={/(#([^#]*))$/}
              data={() => [{ id: 'news', display: 'News' }]}
            />
            <Mention
              definition={{ kind: '@', serializer: defaultHandles }}
              trigger="@"
              data={plainTextData}
            />
          </PickInput>
        )

        // `#news` + `ice` would read back as `#newsice`.
        const textarea = await pickFirstAt(10)
        await waitFor(() => {
          expect(screen.queryAllByRole('option', { hidden: true })).toHaveLength(0)
        })
        expect(textarea.value).toBe('#topic @alice')
        expect(onMentionsChange).not.toHaveBeenCalled()
        expect(reportError).toHaveBeenCalledOnce()
        expect(reportError).toHaveBeenCalledWith(expect.any(TypeError))
        // The kind only: the markup, id and display can hold what the person typed or chose.
        const message = String(reportError.mock.calls[0][0])
        expect(message).toContain('"mention"')
        expect(message).not.toMatch(/news|ice|topic/i)
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('reports an id the serializer refuses instead of throwing', async () => {
      const onMentionsChange = vi.fn()
      const reportError = vi.fn()
      vi.stubGlobal('reportError', reportError)
      try {
        render(
          <PickInput initialValue="hi @a" onMentionsChange={onMentionsChange}>
            <Mention
              definition={{
                kind: '@',
                serializer: createPlainTextSerializer('@', { idPattern: /a|a-b/ }),
              }}
              trigger="@"
              data={() => [{ id: 'a-b', display: 'A-B' }]}
            />
          </PickInput>
        )

        const textarea = await pickFirstAt(5)
        await waitFor(() => {
          expect(reportError).toHaveBeenCalledWith(expect.any(TypeError))
        })
        expect(textarea.value).toBe('hi @a')
        expect(onMentionsChange).not.toHaveBeenCalled()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    describe('onRejectedPick', () => {
      it('gets a pick that does not read back, and nothing is reported', async () => {
        const onMentionsChange = vi.fn()
        const onRejectedPick = vi.fn()
        const reportError = vi.fn()
        vi.stubGlobal('reportError', reportError)
        try {
          render(
            <PickInput
              initialValue="hi @An"
              onMentionsChange={onMentionsChange}
              onRejectedPick={onRejectedPick}
            >
              <Mention trigger="@" data={[{ id: 'a)b', display: 'Ann', team: 'west' }]} />
            </PickInput>
          )

          const textarea = await pickFirstAt(6)
          await waitFor(() => {
            expect(screen.queryAllByRole('option', { hidden: true })).toHaveLength(0)
          })
          expect(textarea.value).toBe('hi @An')
          expect(onMentionsChange).not.toHaveBeenCalled()
          expect(reportError).not.toHaveBeenCalled()
          expect(onRejectedPick).toHaveBeenCalledOnce()
          expect(onRejectedPick).toHaveBeenCalledWith({
            kind: '@',
            choice: { id: 'a)b', display: 'Ann', team: 'west' },
            reason: 'id',
            error: expect.any(TypeError),
          })
          // The kind and the reason only, as without the callback.
          const { message } = (onRejectedPick.mock.calls[0][0] as { error: TypeError }).error
          expect(message).toBe(`A "@" pick doesn't read back as that mention: its id is cut short`)
        } finally {
          vi.unstubAllGlobals()
        }
      })

      it('gets what the serializer threw for the pick', async () => {
        const onRejectedPick = vi.fn()
        const reportError = vi.fn()
        vi.stubGlobal('reportError', reportError)
        try {
          render(
            <PickInput
              initialValue="hi @a"
              onMentionsChange={vi.fn()}
              onRejectedPick={onRejectedPick}
            >
              <Mention
                definition={{
                  kind: 'handle',
                  serializer: createPlainTextSerializer('@', { idPattern: /a|a-b/ }),
                }}
                trigger="@"
                data={() => [{ id: 'a-b', display: 'A-B' }]}
              />
            </PickInput>
          )

          await pickFirstAt(5)
          await waitFor(() => {
            expect(onRejectedPick).toHaveBeenCalledOnce()
          })
          expect(onRejectedPick).toHaveBeenCalledWith({
            kind: 'handle',
            choice: { id: 'a-b', display: 'A-B' },
            reason: 'serializer',
            error: expect.any(TypeError),
          })
          expect(reportError).not.toHaveBeenCalled()
        } finally {
          vi.unstubAllGlobals()
        }
      })

      it('can change the text, and the list it opens stays open', async () => {
        const inputRef = React.createRef<MentionsInputHandle>()
        const onRejectedPick = vi.fn(() => {
          inputRef.current?.insertText(' @b')
        })
        vi.stubGlobal('reportError', vi.fn())
        try {
          render(
            <PickInput
              initialValue="hi @a"
              inputRef={inputRef}
              onMentionsChange={vi.fn()}
              onRejectedPick={onRejectedPick}
            >
              <Mention
                trigger="@"
                data={(query: string) =>
                  query === 'a' ? [{ id: 'a)b', display: 'Ann' }] : [{ id: 'bo', display: 'Bo' }]
                }
              />
            </PickInput>
          )

          const textarea = await pickFirstAt(5)
          await waitFor(() => {
            expect(textarea.value).toBe('hi @a @b')
          })
          await waitFor(() => {
            expect(
              screen.getAllByRole('option', { hidden: true }).map((option) => option.textContent)
            ).toEqual(['Bo'])
          })
          expect(onRejectedPick).toHaveBeenCalledOnce()
        } finally {
          vi.unstubAllGlobals()
        }
      })

      it('leaves a serializer that throws while typing to reportError', () => {
        const base = createMarkupSerializer('@[__display__](__id__)')
        const serializer: MentionSerializer = {
          ...base,
          findAll: (value) => {
            if (value.includes('boom')) {
              throw new RangeError('boom')
            }
            return base.findAll(value)
          },
        }
        const onRejectedPick = vi.fn()
        const reportError = vi.fn()
        vi.stubGlobal('reportError', reportError)
        try {
          render(
            <PickInput initialValue="hi" onMentionsChange={vi.fn()} onRejectedPick={onRejectedPick}>
              <Mention definition={{ kind: '@', serializer }} trigger="@" data={[]} />
            </PickInput>
          )

          const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
          fireEvent.change(textarea, {
            target: { value: 'hi boom', selectionStart: 7, selectionEnd: 7 },
          })

          expect(reportError).toHaveBeenCalledOnce()
          expect(reportError).toHaveBeenCalledWith(expect.any(RangeError))
          expect(onRejectedPick).not.toHaveBeenCalled()
        } finally {
          vi.unstubAllGlobals()
        }
      })

      it('calls onRejectedPick when picking a suggestion by mouse click and does not leak the prop to the input', async () => {
        const onMentionsChange = vi.fn()
        const onRejectedPick = vi.fn()
        const reportError = vi.fn()
        vi.stubGlobal('reportError', reportError)
        try {
          render(
            <PickInput
              initialValue="hi @Ops"
              onMentionsChange={onMentionsChange}
              onRejectedPick={onRejectedPick}
            >
              <Mention trigger="@" data={[{ id: 'ops', display: 'Ops] West' }]} />
            </PickInput>
          )

          const textarea = await openAt(7)
          expect(textarea).not.toHaveAttribute('onrejectedpick')
          const option = screen.getByRole('option', { hidden: true })
          fireEvent.click(option)

          await waitFor(() => {
            expect(onRejectedPick).toHaveBeenCalledOnce()
          })
          expect(onRejectedPick).toHaveBeenCalledWith({
            kind: '@',
            choice: { id: 'ops', display: 'Ops] West' },
            reason: 'markup',
            error: expect.any(TypeError),
          })
          expect(textarea.value).toBe('hi @Ops')
          expect(onMentionsChange).not.toHaveBeenCalled()
          expect(reportError).not.toHaveBeenCalled()
        } finally {
          vi.unstubAllGlobals()
        }
      })

      it('forwards the key to onKeyDown when paired with rejectedPickKey="native"', async () => {
        const onRejectedPick = vi.fn()
        const onKeyDown = vi.fn()
        vi.stubGlobal('reportError', vi.fn())
        try {
          render(
            <PickInput
              initialValue="hi @An"
              rejectedPickKey="native"
              onKeyDown={onKeyDown}
              onMentionsChange={vi.fn()}
              onRejectedPick={onRejectedPick}
            >
              <Mention trigger="@" data={[{ id: 'a)b', display: 'Ann' }]} />
            </PickInput>
          )

          await pickFirstAt(6)
          await waitFor(() => {
            expect(onRejectedPick).toHaveBeenCalledOnce()
          })
          expect(onKeyDown).toHaveBeenCalledOnce()
          expect(onKeyDown.mock.calls[0][0].defaultPrevented).toBe(false)
        } finally {
          vi.unstubAllGlobals()
        }
      })
    })

    it('picks a name that holds ] with the default format, and shows a saved one', async () => {
      const onMentionsChange = vi.fn()
      const reportError = vi.fn()
      vi.stubGlobal('reportError', reportError)
      try {
        const { unmount } = render(
          <PickInput initialValue="@Pri" onMentionsChange={onMentionsChange}>
            <Mention trigger="@" data={[{ id: 'price', display: 'Price [USD]' }]} />
          </PickInput>
        )

        const textarea = await pickFirstAt(4)
        await waitFor(() => {
          expect(textarea.value).toBe('Price [USD]')
        })
        expect(reportError).not.toHaveBeenCalled()
        expect(onMentionsChange).toHaveBeenCalledOnce()
        expect(onMentionsChange.mock.calls[0][0]).toMatchObject({
          value: '@[Price [USD]](price)',
          cause: { type: 'pick', mention: { id: 'price', display: 'Price [USD]' } },
        })
        unmount()

        render(
          <PickInput
            initialValue="Sum of @[Price [USD]](price)"
            onMentionsChange={onMentionsChange}
          >
            <Mention trigger="@" data={[]} />
          </PickInput>
        )
        expect(screen.getByRole<HTMLTextAreaElement>('combobox').value).toBe('Sum of Price [USD]')
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it.each([
      // A stray `@[note]` or `@[note` takes in no tag whose name holds a pair.
      ['@[note] #[Ops [West]](ops)', '@[note] Ops [West]'],
      ['@[note #[Ops [West]](ops)', '@[note Ops [West]'],
      // A `]` that closes nothing ends no name and is part of none: neither kind reads this.
      ['@[note] #[Ops] West](ops)', '@[note] #[Ops] West](ops)'],
    ])('shows %j as %j with a second kind in the same brackets', (value, shown) => {
      render(
        <PickInput initialValue={value} onMentionsChange={vi.fn()}>
          <Mention trigger="@" data={[]} />
          <Mention trigger="#" data={[]} definition={{ serializer: mentionSerializer3 }} />
        </PickInput>
      )

      expect(screen.getByRole<HTMLTextAreaElement>('combobox').value).toBe(shown)
    })

    it('picks a paired-bracket name of a second trigger after stray text of the first', async () => {
      const onMentionsChange = vi.fn()
      const reportError = vi.fn()
      vi.stubGlobal('reportError', reportError)
      try {
        render(
          <PickInput initialValue="@[note] #Pri" onMentionsChange={onMentionsChange}>
            <Mention trigger="@" data={[]} />
            <Mention trigger="#" data={[{ id: 'price', display: 'Price [USD]' }]} />
          </PickInput>
        )

        const textarea = await pickFirstAt(12)
        await waitFor(() => {
          expect(textarea.value).toBe('@[note] Price [USD]')
        })
        expect(reportError).not.toHaveBeenCalled()
        expect(onMentionsChange).toHaveBeenCalledOnce()
        expect(onMentionsChange.mock.calls[0][0]).toMatchObject({
          value: '@[note] #[Price [USD]](price)',
          cause: { type: 'pick', mention: { kind: '#', id: 'price', display: 'Price [USD]' } },
        })
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it.each([
      [
        '[Draft [USD] @[John Doe](user:johndoe)](email:joe@smoe.com)',
        '[Draft [USD] John Doe](email:joe@smoe.com)',
      ],
      [
        '@[Draft [USD] [joe@smoe.com](email:joe@smoe.com)](user:johndoe)',
        '@[Draft [USD] joe@smoe.com](user:johndoe)',
      ],
      ['[Fees [USD]](email:fees@smoe.com)', 'Fees [USD]'],
      // An id holding `[` does not let a trailing `](email:...)` override the person mention.
      ['@[John Doe](user:a[b)](email:joe@smoe.com)', 'John Doe](email:joe@smoe.com)'],
    ])('shows %j as %j with user and email templates sharing brackets', (value, shown) => {
      const person = createMarkupSerializer('@[__display__](user:__id__)')
      const email = createMarkupSerializer('[__display__](email:__id__)')
      render(
        <PickInput initialValue={value} onMentionsChange={vi.fn()}>
          <Mention trigger="@" data={[]} definition={{ kind: 'user', serializer: person }} />
          <Mention
            trigger={/(([^\s@]+@[^\s@]+\.[^\s@]+))$/}
            data={[]}
            definition={{ kind: 'email', serializer: email }}
          />
        </PickInput>
      )

      expect(screen.getByRole<HTMLTextAreaElement>('combobox').value).toBe(shown)
    })

    it.each(['a] b', '[[x]]', 'a [b] [c'])(
      'calls onRejectedPick with reason "markup" for %j',
      async (display) => {
        const onMentionsChange = vi.fn()
        const onRejectedPick = vi.fn()
        const reportError = vi.fn()
        vi.stubGlobal('reportError', reportError)
        try {
          render(
            <PickInput
              initialValue="hi @x"
              onMentionsChange={onMentionsChange}
              onRejectedPick={onRejectedPick}
            >
              <Mention trigger="@" data={() => [{ id: 'item', display }]} />
            </PickInput>
          )

          const textarea = await pickFirstAt(5)
          await waitFor(() => {
            expect(screen.queryAllByRole('option', { hidden: true })).toHaveLength(0)
          })
          expect(onRejectedPick).toHaveBeenCalledOnce()
          expect(textarea.value).toBe('hi @x')
          expect(onMentionsChange).not.toHaveBeenCalled()
          expect(reportError).not.toHaveBeenCalled()
          expect(onRejectedPick).toHaveBeenCalledWith({
            kind: '@',
            choice: { id: 'item', display },
            reason: 'markup',
            error: expect.any(TypeError),
          })
          const { message } = (onRejectedPick.mock.calls[0][0] as { error: TypeError }).error
          expect(message).toBe(`A "@" pick doesn't read back as that mention on its own`)
        } finally {
          vi.unstubAllGlobals()
        }
      }
    )

    it('keeps a user mention intact beside a spaced email template and reads pairs a displayPattern allows', () => {
      const person = createMarkupSerializer('@[__display__](user:__id__)')
      const spacedEmail = createMarkupSerializer('[__display__] (email:__id__)')
      const { unmount } = render(
        <PickInput
          initialValue="Note: [Draft [USD] @[John Doe](user:johndoe)] (email:joe@smoe.com)"
          onMentionsChange={vi.fn()}
        >
          <Mention trigger="@" data={[]} definition={{ kind: 'user', serializer: person }} />
          <Mention
            trigger={/(([^\s@]+@[^\s@]+\.[^\s@]+))$/}
            data={[]}
            definition={{ kind: 'email', serializer: spacedEmail }}
          />
        </PickInput>
      )
      expect(screen.getByRole<HTMLTextAreaElement>('combobox').value).toBe(
        'Note: [Draft [USD] John Doe] (email:joe@smoe.com)'
      )
      unmount()

      const repeatedClose = createMarkupSerializer('[[__display__]]__id__!', {
        // eslint-disable-next-line security/detect-unsafe-regex -- each branch starts with a distinct character, so there is one match path.
        displayPattern: /(?:[^[\]]|\[[^[\]]*\](?!\())+/,
      })
      render(
        <PickInput initialValue="Total [[Price [USD] net]]price!" onMentionsChange={vi.fn()}>
          <Mention trigger="@" data={[]} definition={{ kind: 'item', serializer: repeatedClose }} />
        </PickInput>
      )
      expect(screen.getByRole<HTMLTextAreaElement>('combobox').value).toBe('Total Price [USD] net')
    })

    describe('rejectedPickKey', () => {
      // `#news` + `ice` would read back as `#newsice`; `a-b` reads back as `a`, so insert throws.
      const fixtures = {
        'unreadable-pick': {
          initialValue: '#topic @alice',
          caret: 10,
          children: [
            <Mention
              key="tag"
              definition={{ kind: 'mention', serializer: createPlainTextSerializer('#') }}
              trigger={/(#([^#]*))$/}
              data={() => [{ id: 'news', display: 'News' }]}
            />,
            <Mention
              key="user"
              definition={{ kind: '@', serializer: defaultHandles }}
              trigger="@"
              data={plainTextData}
            />,
          ],
        },
        serializer: {
          initialValue: 'hi @a',
          caret: 5,
          children: (
            <Mention
              definition={{
                kind: '@',
                serializer: createPlainTextSerializer('@', { idPattern: /a|a-b/ }),
              }}
              trigger="@"
              data={() => [{ id: 'a-b', display: 'A-B' }]}
            />
          ),
        },
      }
      const press = async (
        reason: keyof typeof fixtures,
        key: string,
        rejectedPickKey?: 'consume' | 'native'
      ) => {
        const { initialValue, caret, children } = fixtures[reason]
        const onKeyDown = vi.fn()
        const onMentionsChange = vi.fn()
        vi.stubGlobal('reportError', vi.fn())
        try {
          render(
            <PickInput
              initialValue={initialValue}
              onMentionsChange={onMentionsChange}
              onKeyDown={onKeyDown}
              rejectedPickKey={rejectedPickKey}
            >
              {children}
            </PickInput>
          )
          const textarea = await openAt(caret)
          const native = fireEvent.keyDown(textarea, { key })
          expect(textarea.value).toBe(initialValue)
          expect(onMentionsChange).not.toHaveBeenCalled()
          return { native, onKeyDown: onKeyDown.mock.calls.length }
        } finally {
          vi.unstubAllGlobals()
        }
      }

      it.each([
        ['unreadable-pick', 'Enter'],
        ['unreadable-pick', 'Tab'],
        ['serializer', 'Enter'],
        ['serializer', 'Tab'],
      ] as const)(
        'a rejected pick (%s) ends the %s by default, as a successful pick does',
        async (reason, key) => {
          expect(await press(reason, key)).toEqual({ native: false, onKeyDown: 0 })
        }
      )

      it.each([
        ['unreadable-pick', 'Enter'],
        ['serializer', 'Tab'],
      ] as const)('a rejected pick (%s) lets the %s go on with "native"', async (reason, key) => {
        expect(await press(reason, key, 'native')).toEqual({ native: true, onKeyDown: 1 })
      })

      it('never reaches the textarea as an attribute', () => {
        render(
          <MentionsInput value="" rejectedPickKey="native">
            <Mention trigger="@" data={[]} />
          </MentionsInput>
        )
        expect(screen.getByRole('combobox').hasAttribute('rejectedpickkey')).toBe(false)
      })
    })

    describe('Enter with a modifier key, while the list is open', () => {
      const press = async (modifier: KeyboardEventInit) => {
        const onKeyDown = vi.fn()
        const onMentionsChange = vi.fn()
        render(
          <PickInput initialValue="hi @a" onMentionsChange={onMentionsChange} onKeyDown={onKeyDown}>
            <Mention trigger="@" data={[{ id: 'alice', display: 'Alice' }]} />
          </PickInput>
        )
        const textarea = await openAt(5)
        const native = fireEvent.keyDown(textarea, { key: 'Enter', ...modifier })
        return {
          native,
          onKeyDown: onKeyDown.mock.calls.length,
          picked: onMentionsChange.mock.calls.length,
          options: screen.queryAllByRole('option', { hidden: true }).length,
        }
      }

      it.each([
        ['Ctrl', { ctrlKey: true }],
        ['⌘', { metaKey: true }],
        ['Ctrl+Shift', { ctrlKey: true, shiftKey: true }],
      ])(
        'leaves %s+Enter to the app: nothing is picked and the list stays',
        async (_, modifier) => {
          expect(await press(modifier)).toEqual({
            native: true,
            onKeyDown: 1,
            picked: 0,
            options: 1,
          })
        }
      )

      it.each([
        ['Shift', { shiftKey: true }],
        ['Alt', { altKey: true }],
      ])('picks with %s+Enter, as with Enter alone', async (_, modifier) => {
        expect(await press(modifier)).toMatchObject({ native: false, onKeyDown: 0, picked: 1 })
      })
    })

    it('accepts a custom insert that puts text before the mention', async () => {
      const onMentionsChange = vi.fn()
      const base = createMarkupSerializer('@[__display__](__id__)')
      render(
        <PickInput initialValue="hi @" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: {
                ...base,
                insert: (mention) => insertion(base.insert(mention).markup, mention.id, ' '),
              },
            }}
            trigger="@"
            data={[{ id: 'a', display: 'A' }]}
          />
        </PickInput>
      )

      const textarea = await pickFirstAt(4)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('hi  @[A](a)')
      })
      expect(textarea.selectionStart).toBe('hi  A'.length)
    })

    it('accepts a pick its serializer reads with the text after it', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="hi @!" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: createMarkupSerializer('@__id__', { idPattern: /ada(?=!)|a/ }),
            }}
            trigger="@"
            data={[{ id: 'ada', display: 'Ada' }]}
            // `@ada` alone reads as `a`; followed by `!` it reads as `ada`.
          />
        </PickInput>
      )

      await pickFirstAt(4)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('hi @ada!')
      })
      expect(getLastMentionsChange(onMentionsChange).cause).toMatchObject({
        type: 'pick',
        choice: { id: 'ada' },
      })
    })

    it('accepts a pick its display-only serializer reads only with the text after it', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="hi @!" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: createMarkupSerializer('@__display__', { displayPattern: /Ada(?=!)/ }),
            }}
            trigger="@"
            data={[{ id: 'user-42', display: 'Ada' }]}
            // `@Ada` alone reads as no mention; followed by `!` it reads as `Ada`.
          />
        </PickInput>
      )

      await pickFirstAt(4)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('hi @Ada!')
      })
      expect(getLastMentionsChange(onMentionsChange).cause).toMatchObject({
        type: 'pick',
        choice: { id: 'user-42' },
      })
    })

    it('puts the caret inside a mention stored as shown that a custom insert opens', async () => {
      const onMentionsChange = vi.fn()
      const base = createMarkupSerializer('@[__display__](__id__)')
      render(
        <PickInput initialValue="@bob" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: {
                ...base,
                insert: (mention) => insertion(base.insert(mention).markup, mention.id, '', ' #'),
              },
            }}
            trigger="@"
            data={[{ id: 'ada', display: 'Ada' }]}
          />
          <Mention
            definition={{ kind: '#', serializer: createPlainTextSerializer('#') }}
            trigger="#"
            data={[]}
          />
        </PickInput>
      )

      const textarea = await pickFirstAt(1)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada) #bob')
      })
      // After the `#` the pick added, before the `bob` that was there.
      expect(textarea.selectionStart).toBe('Ada #'.length)
    })

    // A Mention element, not a component: MentionsInput reads its children's props.
    const lineBreakMention = (suffix: string) => {
      const base = createMarkupSerializer('@[__display__](__id__)')
      return (
        <Mention
          definition={{
            kind: '@',
            serializer: {
              ...base,
              insert: (mention) => insertion(base.insert(mention).markup, mention.id, '', suffix),
            },
          }}
          trigger="@"
          data={[{ id: 'ada', display: 'Ada' }]}
        />
      )
    }

    // Types with the caret at `from`, where it ends at `caret`.
    const typeAt = (
      control: HTMLTextAreaElement,
      from: number,
      value: string,
      caret: number
    ): void => {
      control.setSelectionRange(from, from)
      fireEvent.select(control)
      fireEvent.change(control, { target: { value, selectionStart: caret, selectionEnd: caret } })
    }

    const pasteText = (control: HTMLTextAreaElement, text: string): void => {
      const event = new Event('paste', { bubbles: true })
      Object.assign(event, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') },
      })
      fireEvent(control, event)
    }

    it.each([
      ['a textarea, which holds \\r\\n as \\n', false, '\r\n', 'Ada\n'],
      ['an input, which drops line breaks', true, '\n', 'Ada'],
    ])(
      'keeps the line breaks a pick adds and counts the caret as %s',
      async (_name, singleLine, suffix, shownBeforeCaret) => {
        const onMentionsChange = vi.fn()
        const ref = React.createRef<MentionsInputHandle>()
        render(
          <PickInput
            initialValue="@X"
            onMentionsChange={onMentionsChange}
            singleLine={singleLine}
            inputRef={ref}
          >
            {lineBreakMention(suffix)}
          </PickInput>
        )

        const control = await pickFirstAt(1)
        await waitFor(() => {
          expect(getLastMentionsChange(onMentionsChange).value).toBe(`@[Ada](ada)${suffix}X`)
        })
        expect(control.value).toBe(`${shownBeforeCaret}X`)
        expect(control.selectionStart).toBe(shownBeforeCaret.length)

        // The next edit lands at the caret, after the line break, not between `\r` and `\n`.
        act(() => {
          ref.current?.insertText('!')
        })
        await waitFor(() => {
          expect(getLastMentionsChange(onMentionsChange).value).toBe(`@[Ada](ada)${suffix}!X`)
        })
        expect(control.selectionStart).toBe(`${shownBeforeCaret}!`.length)
      }
    )

    it('keeps the line breaks a pick adds in a single-line input in another window', async () => {
      const frame = document.createElement('iframe')
      document.body.append(frame)
      const frameBody = (frame.contentDocument as Document).body
      const container = frameBody.ownerDocument.createElement('div')
      frameBody.append(container)

      try {
        const onMentionsChange = vi.fn()
        render(
          <PickInput initialValue="@X" onMentionsChange={onMentionsChange} singleLine>
            {lineBreakMention('\n')}
          </PickInput>,
          { container }
        )

        const control = await pickFirstAt(1, frameBody)
        // Not an instance of this window's HTMLInputElement, but an input all the same.
        expect(control).not.toBeInstanceOf(HTMLInputElement)
        await waitFor(() => {
          expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\nX')
        })
        expect(control.selectionStart).toBe('Ada'.length)
      } finally {
        frame.remove()
      }
    })

    it('stores an id with a line break as it is in a single-line input', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="@" onMentionsChange={onMentionsChange} singleLine>
          <Mention trigger="@" data={[{ id: 'team\n1', display: 'Ada' }]} />
        </PickInput>
      )

      const control = await pickFirstAt(1)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](team\n1)')
      })
      const change = getLastMentionsChange(onMentionsChange)
      expect(change.mentions.map((mention) => mention.id)).toEqual(['team\n1'])
      expect(change.idValue).toContain('team\n1')
      expect(change.cause).toMatchObject({ type: 'pick', choice: { id: 'team\n1' } })
      expect(getLastMentionsChange(onMentionsChange).cause).toMatchObject({
        type: 'pick',
        choice: { id: 'team\n1' },
      })
      expect(control.value).toBe('Ada')
    })

    it('keeps a pick whose template holds a line break', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="@" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: createMarkupSerializer('@[__display__]\r\n(__id__)'),
            }}
            trigger="@"
            data={[{ id: 'ada', display: 'Ada' }]}
          />
        </PickInput>
      )

      const control = await pickFirstAt(1)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada]\r\n(ada)')
      })
      expect(control.value).toBe('Ada')
      expect(control.selectionStart).toBe('Ada'.length)
    })

    it('lets a \\r a pick adds and the \\n after it make one line break', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue={'@\nXYZ'} onMentionsChange={onMentionsChange}>
          {lineBreakMention('\r')}
        </PickInput>
      )

      const control = await pickFirstAt(1)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\r\nXYZ')
      })
      expect(control.value).toBe('Ada\nXYZ')
      expect(control.selectionStart).toBe('Ada\n'.length)
    })

    it.each([
      ['a textarea', false, 'Ada\n'],
      ['an input', true, 'Ada'],
    ])(
      'counts the caret after a pick whose display transform adds a line break in %s',
      async (_name, singleLine, shownMention) => {
        const onMentionsChange = vi.fn()
        render(
          <PickInput
            initialValue="@XYZ"
            onMentionsChange={onMentionsChange}
            singleLine={singleLine}
          >
            <Mention
              definition={{
                kind: '@',
                serializer: mentionSerializer4,
                displayTransform: (_id, display) => `${display}\r\n`,
              }}
              trigger="@"
              data={[{ id: 'ada', display: 'Ada' }]}
            />
          </PickInput>
        )

        const control = await pickFirstAt(1)
        await waitFor(() => {
          expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)XYZ')
        })
        expect(control.value).toBe(`${shownMention}XYZ`)
        expect(control.selectionStart).toBe(shownMention.length)

        // Typing there goes after the mention and keeps it.
        typeAt(control, shownMention.length, `${shownMention}!XYZ`, `${shownMention}!`.length)
        const change = getLastMentionsChange(onMentionsChange)
        expect(change.value).toBe('@[Ada](ada)!XYZ')
        expect(change.mentions.map((mention) => mention.id)).toEqual(['ada'])
        expect(control.selectionStart).toBe(`${shownMention}!`.length)
      }
    )

    it('keeps the mentions after the line breaks a pick adds when typing after them', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="@ @[Bob](bob)" onMentionsChange={onMentionsChange}>
          {lineBreakMention('\r\n')}
        </PickInput>
      )

      const control = await pickFirstAt(1)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\r\n @[Bob](bob)')
      })

      typeAt(control, 'Ada\n Bob'.length, 'Ada\n Bob!', 'Ada\n Bob!'.length)
      const change = getLastMentionsChange(onMentionsChange)
      expect(change.value).toBe('@[Ada](ada)\r\n @[Bob](bob)!')
      expect(change.mentions.map((mention) => mention.id)).toEqual(['ada', 'bob'])
    })

    it('pastes at the caret after the line breaks a pick adds', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="@X" onMentionsChange={onMentionsChange}>
          {lineBreakMention('\r\n')}
        </PickInput>
      )

      const control = await pickFirstAt(1)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\r\nX')
      })

      pasteText(control, 'hi ')
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\r\nhi X')
      })
      expect(control.selectionStart).toBe('Ada\nhi '.length)
    })

    // Selects `[start, end)` in the control, as a person would.
    const selectIn = (control: InputElement, start: number, end = start): void => {
      fireEvent.focus(control)
      control.setSelectionRange(start, end)
      fireEvent.select(control)
    }

    const pasteData = (control: HTMLTextAreaElement, data: Record<string, string>): void => {
      const event = new Event('paste', { bubbles: true })
      Object.assign(event, { clipboardData: { getData: (type: string) => data[type] ?? '' } })
      fireEvent(control, event)
    }

    it.each([
      [
        'insertText',
        (_control: HTMLTextAreaElement, ref: React.RefObject<MentionsInputHandle | null>) => {
          act(() => {
            ref.current?.insertText('X')
          })
        },
      ],
      [
        'typing',
        (control: HTMLTextAreaElement) => {
          typeAt(control, 0, 'XAda', 1)
        },
      ],
    ])(
      'keeps a mention a display transform starts with a line break in an input, %s before it',
      async (_name, edit) => {
        const onMentionsChange = vi.fn()
        const ref = React.createRef<MentionsInputHandle>()
        render(
          <PickInput
            initialValue="@[Ada](ada)"
            onMentionsChange={onMentionsChange}
            singleLine
            inputRef={ref}
          >
            <Mention
              definition={{
                kind: '@',
                serializer: mentionSerializer4,
                displayTransform: (_id, display) => `\n${display}`,
              }}
              trigger="@"
              data={[]}
            />
          </PickInput>
        )
        const control = screen.getByRole<HTMLTextAreaElement>('combobox')
        expect(control.value).toBe('Ada')

        selectIn(control, 0)
        edit(control, ref)

        const change = getLastMentionsChange(onMentionsChange)
        expect(change.value).toBe('X@[Ada](ada)')
        expect(change.mentions.map((mention) => mention.id)).toEqual(['ada'])
        await waitFor(() => {
          expect(control.selectionStart).toBe(1)
        })
      }
    )

    it.each([
      ['typing a line break after it', 'A\rB', 2, 'A\n\nB', 3],
      ['deleting what stood between it and a \\n', 'A\rX\nB', 3, 'A\n\nB', 2],
    ])('keeps a lone \\r apart from a \\n, %s', async (_name, initialValue, from, typed, caret) => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue={initialValue} onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={[]} />
        </PickInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, from)
      typeAt(control, from, typed, caret)

      expect(getLastMentionsChange(onMentionsChange).value).toBe('A\r\n\nB')
      await waitFor(() => {
        expect(control.value).toBe('A\n\nB')
        expect(control.selectionStart).toBe(caret)
      })
    })

    it('picks with the query a composition typed after a \\r\\n', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue={'@[Ada](ada)\r\n @'} onMentionsChange={onMentionsChange}>
          <Mention
            trigger="@"
            data={[
              { id: 'ada', display: 'Ada' },
              { id: 'bob', display: 'Bob' },
            ]}
          />
        </PickInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 'Ada\n @'.length)
      fireEvent.compositionStart(control)
      fireEvent.input(control, {
        target: { value: 'Ada\n @b', selectionStart: 7, selectionEnd: 7 },
        data: 'b',
        isComposing: true,
      })
      expect(screen.queryByRole('option', { hidden: true })).toBeNull()
      fireEvent.compositionEnd(control)
      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(1)
      })
      fireEvent.click(screen.getByRole('option', { hidden: true }))

      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\r\n @[Bob](bob)')
      })
    })

    it('pastes a mention whose template holds a \\r\\n as it was copied', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: createMarkupSerializer('@[__display__]\r\n(__id__)'),
            }}
            trigger="@"
            data={[]}
          />
        </PickInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 0)
      pasteData(control, { 'text/plain': 'Ada', 'text/react-mentions': '@[Ada]\r\n(ada)' })

      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada]\r\n(ada)')
      })
      expect(getLastMentionsChange(onMentionsChange).mentions.map((mention) => mention.id)).toEqual(
        ['ada']
      )
    })

    it('keeps the mentions of HTML copied across line breaks an input dropped', async () => {
      const copied = new Map<string, string>()
      const { unmount } = render(
        <PickInput
          initialValue={'@[Ada](ada)\r\n@[Bob](bob)'}
          onMentionsChange={vi.fn()}
          singleLine
        >
          <Mention trigger="@" data={[]} />
        </PickInput>
      )
      const source = screen.getByRole<HTMLTextAreaElement>('combobox')
      expect(source.value).toBe('AdaBob')
      selectIn(source, 0, 'AdaBob'.length)
      const copy = new Event('copy', { bubbles: true })
      Object.assign(copy, {
        clipboardData: { setData: (type: string, text: string) => copied.set(type, text) },
      })
      fireEvent(source, copy)
      expect(copied.get('text/plain')).toBe('AdaBob')
      unmount()

      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={[]} />
        </PickInput>
      )
      const target = screen.getByRole<HTMLTextAreaElement>('combobox')
      selectIn(target, 0)
      // An app that drops the custom type keeps the plain text and the HTML.
      pasteData(target, {
        'text/plain': copied.get('text/plain') ?? '',
        'text/html': copied.get('text/html') ?? '',
      })

      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n@[Bob](bob)')
      })
    })

    it('accepts an inline hint after a \\r\\n the value holds', async () => {
      const onMentionsChange = vi.fn()
      function InlineInput() {
        const [value, setValue] = React.useState('@[Ada](ada)\r\n@a')
        return (
          <MentionsInput
            value={value}
            suggestionsDisplay="inline"
            onMentionsChange={(change) => {
              onMentionsChange(change)
              setValue(change.value)
            }}
          >
            <Mention trigger="@" data={[{ id: 'ada', display: 'Ada' }]} />
          </MentionsInput>
        )
      }
      render(<InlineInput />)
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 'Ada\n@a'.length)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\r\n@[Ada](ada)')
    })

    it('reports a selection of a mention after a \\r\\n as the control shows it', async () => {
      const onMentionSelectionChange = vi.fn()
      const { container } = render(
        <MentionsInput
          value={'@[Ada](ada)\r\n @[Bob](bob)'}
          onMentionSelectionChange={onMentionSelectionChange}
        >
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')
      expect(control.value).toBe('Ada\n Bob')

      selectIn(control, 'Ada\n '.length, 'Ada\n Bob'.length)

      await waitFor(() => {
        expect(onMentionSelectionChange.mock.lastCall?.[0]).toMatchObject([
          { id: 'bob', selection: 'full' },
        ])
      })
      expect(
        container.querySelector('[data-slot="highlighter"] [data-mention-selection]')
      ).toHaveAttribute('data-mention-selection', 'full')
    })

    it('draws the highlighter caret after the text before it, past a \\r\\n', async () => {
      const { container } = render(
        <MentionsInput value={'@[Ada](ada)\r\nxyz'}>
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 'Ada\nxy'.length)

      await waitFor(() => {
        const caret = container.querySelector('[data-mentions-caret]')
        expect(caret?.previousElementSibling?.textContent).toBe('\nxy')
      })
    })

    it('adds no line break for a \\r inside a mention a line break typed in it removes', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue={'Hi @[Ada\rBob](ada) end'} onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={[]} />
        </PickInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')
      expect(control.value).toBe('Hi Ada\nBob end')

      selectIn(control, 'Hi Ada\n'.length)
      typeAt(control, 'Hi Ada\n'.length, 'Hi Ada\n\nBob end', 'Hi Ada\n\n'.length)

      expect(getLastMentionsChange(onMentionsChange).value).toBe('Hi \n end')
      await waitFor(() => {
        expect(control.value).toBe('Hi \n end')
        expect(control.selectionStart).toBe('Hi \n'.length)
      })
    })

    it.each(['Bob', 'Bobby'])(
      'puts the caret after a line break typed in a mention %s that follows a lone \\r',
      async (display) => {
        const onMentionsChange = vi.fn()
        render(
          <PickInput
            initialValue={`A\r@[${display}](bob) suffix`}
            onMentionsChange={onMentionsChange}
          >
            <Mention trigger="@" data={[]} />
          </PickInput>
        )
        const control = screen.getByRole<HTMLTextAreaElement>('combobox')

        selectIn(control, 'A\nB'.length)
        typeAt(control, 'A\nB'.length, `A\nB\n${display.slice(1)} suffix`, 'A\nB\n'.length)

        expect(getLastMentionsChange(onMentionsChange).value).toBe('A\r\n\n suffix')
        await waitFor(() => {
          expect(control.value).toBe('A\n\n suffix')
          expect(control.selectionStart).toBe('A\n\n'.length)
        })
      }
    )

    // An inline input whose value the test can change as a parent would.
    const inlineData = [{ id: 'ada', display: 'Ada' }]
    function ControlledInline({
      initialValue,
      trigger = '@',
      onMentionsChange,
      valueRef,
      singleLine = true,
      children,
    }: {
      initialValue: string
      trigger?: string | RegExp
      onMentionsChange: (change: MentionsInputChangeEvent) => void
      valueRef?: { current: ((value: string) => void) | null }
      singleLine?: boolean
      children?: MentionsInputProps['children']
    }) {
      const [value, setValue] = React.useState(initialValue)
      if (valueRef !== undefined) {
        valueRef.current = setValue
      }
      return (
        <MentionsInput
          value={value}
          singleLine={singleLine}
          suggestionsDisplay="inline"
          onMentionsChange={(change) => {
            onMentionsChange(change)
            setValue(change.value)
          }}
        >
          {children ?? (
            <Mention
              definition={{ kind: 'mention', serializer: mentionSerializer4 }}
              trigger={trigger}
              data={inlineData}
            />
          )}
        </MentionsInput>
      )
    }

    it('accepts an inline hint at the caret an input shows before a line break it dropped', async () => {
      const onMentionsChange = vi.fn()
      render(
        <ControlledInline
          initialValue={'@a\n'}
          trigger={/(@([a-z]+))(?=\n|$)/}
          onMentionsChange={onMentionsChange}
        />
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')
      expect(control.value).toBe('@a')

      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n')
    })

    it('accepts an inline hint after the value gains a line break the input drops', async () => {
      const onMentionsChange = vi.fn()
      const valueRef: { current: ((value: string) => void) | null } = { current: null }
      render(
        <ControlledInline
          initialValue="@a"
          onMentionsChange={onMentionsChange}
          valueRef={valueRef}
        />
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      act(() => {
        valueRef.current?.('@a\n')
      })
      expect(control.value).toBe('@a')
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n')
    })

    it('queries before the line breaks an input dropped at the caret', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue={'@a\n'} onMentionsChange={onMentionsChange} singleLine>
          <Mention trigger="@" data={[{ id: 'ada', display: 'Ada' }]} />
        </PickInput>
      )

      const control = await pickFirstAt(2)

      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n')
      })
      expect(control.selectionStart).toBe('Ada'.length)
    })

    it('puts the caret after inserted text the new value reads otherwise than alone', async () => {
      // Reads a mention only at the start of a value: the inserted text alone is one, and
      // between X and Y it is text.
      const atStart: MentionSerializer = {
        insert: ({ id, display }) => insertion(`@[${display}]\r\n(${String(id)})`, id),
        findAll: (value) => {
          const match = /^@\[([^\]]+)\]\r\n\(([^)]+)\)/.exec(value)
          return match === null
            ? []
            : [{ markup: match[0], index: 0, id: match[2], display: match[1] }]
        },
      }
      const onMentionsChange = vi.fn()
      const ref = React.createRef<MentionsInputHandle>()
      render(
        <PickInput initialValue="XY" onMentionsChange={onMentionsChange} inputRef={ref}>
          <Mention definition={{ kind: '@', serializer: atStart }} trigger="@" data={[]} />
        </PickInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 1)
      act(() => {
        ref.current?.insertText('@[Ada]\r\n(ada)')
      })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('X@[Ada]\r\n(ada)Y')
      await waitFor(() => {
        expect(control.value).toBe('X@[Ada]\n(ada)Y')
        expect(control.selectionStart).toBe('X@[Ada]\n(ada)'.length)
      })
    })

    it('reports no selection change when only the line endings of the value change', async () => {
      const onMentionSelectionChange = vi.fn()
      const { rerender } = render(
        <MentionsInput value={'A\r\nB'} onMentionSelectionChange={onMentionSelectionChange}>
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 'A\nB'.length)
      await waitFor(() => {
        expect(onMentionSelectionChange).toHaveBeenCalled()
      })
      onMentionSelectionChange.mockClear()

      rerender(
        <MentionsInput value={'A\nB'} onMentionSelectionChange={onMentionSelectionChange}>
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )

      expect(control.selectionStart).toBe('A\nB'.length)
      expect(onMentionSelectionChange).not.toHaveBeenCalled()
    })

    it('rebinds an unchanged visible query to its new stored interval', async () => {
      const onMentionsChange = vi.fn()
      const valueRef: { current: ((value: string) => void) | null } = { current: null }
      render(
        <ControlledInline
          initialValue={'\n@a'}
          onMentionsChange={onMentionsChange}
          valueRef={valueRef}
        />
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      act(() => {
        valueRef.current?.('@a\n\n')
      })
      expect(control.value).toBe('@a')
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange)).toMatchObject({
        value: '@[Ada](ada)\n\n',
        replaced: { start: 0, end: 2 },
      })
    })

    it.each([
      ['input without singleLine', CustomInputControl, false, '\nabc', 2, 'ab'],
      ['textarea with singleLine', CustomTextareaControl, true, 'X\r\nYZ', 3, 'X\nY'],
    ] as const)(
      'draws the line breaks a custom %s holds',
      async (_name, inputComponent, singleLine, value, caret, beforeCaret) => {
        const { container } = render(
          <MentionsInput value={value} singleLine={singleLine} inputComponent={inputComponent}>
            <Mention trigger="@" data={[]} />
          </MentionsInput>
        )
        const control = screen.getByRole<HTMLTextAreaElement>('combobox')

        selectIn(control, caret)

        await waitFor(() => {
          const marker = container.querySelector('[data-mentions-caret]')
          expect(marker?.previousElementSibling?.textContent).toBe(beforeCaret)
        })
      }
    )

    it('reports a mention the selection meets once the control drops line breaks', async () => {
      const onMentionSelectionChange = vi.fn()
      const renderWith = (singleLine: boolean) => (
        <MentionsInput
          value={'A\n@[Ada](ada)Z'}
          singleLine={singleLine}
          onMentionSelectionChange={onMentionSelectionChange}
        >
          <Mention trigger="@" data={[]} />
        </MentionsInput>
      )
      const { rerender } = render(renderWith(false))

      selectIn(screen.getByRole<HTMLTextAreaElement>('combobox'), 1)
      await waitFor(() => {
        expect(onMentionSelectionChange).toHaveBeenCalled()
      })
      expect(onMentionSelectionChange.mock.lastCall?.[0]).toEqual([])

      // The input shows `AAdaZ`: offset 1 is where Ada starts.
      rerender(renderWith(true))
      selectIn(screen.getByRole<HTMLTextAreaElement>('combobox'), 1)

      await waitFor(() => {
        expect(onMentionSelectionChange.mock.lastCall?.[0]).toMatchObject([
          { id: 'ada', selection: 'boundary' },
        ])
      })
    })

    it('keeps the caret after a character an IME replaces in a mention, and the mention before', async () => {
      const onMentionsChange = vi.fn()
      render(
        <PickInput initialValue="@[Ada](ada)@[Bob](bob)Z" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={[]} />
        </PickInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      // Each update reports the same caret, as one replacing a character does.
      selectIn(control, 'AdaB'.length)
      fireEvent.compositionStart(control)
      fireEvent.input(control, {
        target: { value: 'Ada\u1E02obZ', selectionStart: 4, selectionEnd: 4 },
        data: '\u1E02',
        isComposing: true,
      })
      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\u1E02Z')
      await waitFor(() => {
        expect(control.selectionStart).toBe('Ada\u1E02'.length)
      })

      fireEvent.input(control, {
        target: { value: 'Ada\u1E04Z', selectionStart: 4, selectionEnd: 4 },
        data: '\u1E04',
        isComposing: true,
      })
      fireEvent.compositionEnd(control)

      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\u1E04Z')
    })

    it('reads no inline query whose range ends before the caret', async () => {
      const onMentionsChange = vi.fn()
      const provider = vi.fn(() => [{ id: 'ada', display: 'Ada' }])
      render(
        <ControlledInline initialValue="@a!" singleLine={false} onMentionsChange={onMentionsChange}>
          <Mention
            definition={{ kind: 'mention', serializer: mentionSerializer4 }}
            trigger={/(@([a-z]+))!$/}
            data={provider}
          />
        </ControlledInline>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, '@a!'.length)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
      expect(provider).not.toHaveBeenCalled()
      expect(screen.queryByText('da')).toBeNull()
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(onMentionsChange).not.toHaveBeenCalled()
    })

    it('shows the inline hint of a trigger whose range ends at the caret, past one whose range ends before', async () => {
      const onMentionsChange = vi.fn()
      render(
        <ControlledInline initialValue="@a!" singleLine={false} onMentionsChange={onMentionsChange}>
          {[
            <Mention
              definition={{ kind: 'mention-1', serializer: mentionSerializer4 }}
              key="before"
              trigger={/(@([a-z]+))!$/}
              data={[{ id: 'amy', display: 'Amy' }]}
            />,
            <Mention
              definition={{ kind: 'mention-2', serializer: mentionSerializer3 }}
              key="at"
              trigger={/(@([a-z]+)!)$/}
              data={[{ id: 'ada', display: 'Ada' }]}
            />,
          ]}
        </ControlledInline>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, '@a!'.length)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      expect(screen.queryByText('my')).toBeNull()
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('#[Ada](ada)')
    })

    it('shows the inline hint of a suggestion that completes the query, past one the query reads in full', async () => {
      const onMentionsChange = vi.fn()
      render(
        <ControlledInline initialValue={'@a\n'} onMentionsChange={onMentionsChange}>
          {[
            <Mention
              definition={{ kind: 'mention', serializer: mentionSerializer3 }}
              key="line-break"
              trigger={/(@([a-z]+))\n$/}
              data={[{ id: 'a', display: 'a' }]}
            />,
            <Mention key="plain" trigger="@" data={[{ id: 'ada', display: 'Ada' }]} />,
          ]}
        </ControlledInline>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n')
    })

    it('cycles the inline hint with Escape among the suggestions that complete the query', async () => {
      render(
        <ControlledInline initialValue="@a" onMentionsChange={vi.fn()}>
          <Mention
            trigger="@"
            data={[
              { id: 'a', display: 'a' },
              { id: 'ada', display: 'Ada' },
              { id: 'amy', display: 'Amy' },
            ]}
          />
        </ControlledInline>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.getByText('my')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
    })

    const beforeLineBreak = /(@([a-z]+))\n$/
    const upToLineBreaks = /(@([a-z]+))\n+$/
    it.each([
      ['@a\r', false, /(@([a-z]+)\r)$/, 3],
      ['@a\n', true, beforeLineBreak, 2],
      ['@a\n\nZ', true, upToLineBreaks, 2],
      ['@a\n\nZ', true, /(@([a-z]+)\n+)$/, 2],
      ['x @\n', true, '@\n', 3],
    ] as const)(
      'does not match hidden or normalized breaks in %j',
      async (value, singleLine, trigger, caret) => {
        const provider = vi.fn(() => inlineData)
        const onMentionsChange = vi.fn()
        render(
          <ControlledInline
            initialValue={value}
            singleLine={singleLine}
            onMentionsChange={onMentionsChange}
          >
            <Mention
              definition={{ kind: 'mention', serializer: mentionSerializer4 }}
              trigger={trigger}
              data={provider}
            />
          </ControlledInline>
        )
        const control = screen.getByRole<HTMLInputElement>('combobox')
        selectIn(control, caret)
        await act(async () => {
          await Promise.resolve()
        })
        expect(provider).not.toHaveBeenCalled()
        expect(fireEvent.keyDown(control, { key: 'Enter' })).toBe(true)
        expect(onMentionsChange).not.toHaveBeenCalled()
      }
    )
    it('replaces hidden breaks inside a visible capture and keeps trailing ones', async () => {
      const onMentionsChange = vi.fn()
      render(<ControlledInline initialValue={'@\na\n\n'} onMentionsChange={onMentionsChange} />)
      const control = screen.getByRole<HTMLInputElement>('combobox')
      selectIn(control, 2)
      await screen.findByText('da')
      fireEvent.keyDown(control, { key: 'Enter' })
      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n\n')
    })

    it('reads no query across a mention whose hidden display is as long as its markup', async () => {
      const provider = vi.fn(() => [{ id: 'ada', display: 'Ada' }])
      render(
        <MentionsInput value={'@a#[x](y)'} singleLine onMentionsChange={() => {}}>
          <Mention
            definition={{
              kind: '#',
              serializer: mentionSerializer3,
              displayTransform: () => '\n'.repeat('#[x](y)'.length),
            }}
            trigger="#"
            data={[]}
          />
          <Mention
            definition={{ kind: 'mention', serializer: mentionSerializer5 }}
            trigger={upToLineBreaks}
            data={provider}
          />
        </MentionsInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')
      expect(control.value).toBe('@a')

      // The mention's display is all the line breaks the input hides after `@a`.
      selectIn(control, 2)
      await act(async () => {
        await Promise.resolve()
      })
      expect(provider).not.toHaveBeenCalled()
    })

    // Reads one letter past the range it replaces.
    const pastRange = /(@([a-z]+))[a-z]$/

    it('reads a query whose range ends before the caret when the caret moves inside a mention stored as shown, where the list opens', async () => {
      const provider = vi.fn(() => [{ id: 'alice', display: 'alice' }])
      render(
        <MentionsInput value="hi @alice" suggestionsDisplay="inline" onMentionsChange={() => {}}>
          <Mention
            definition={{ kind: 'mention', serializer: defaultHandles }}
            trigger={pastRange}
            data={provider}
          />
        </MentionsInput>
      )

      selectIn(screen.getByRole<HTMLTextAreaElement>('combobox'), 'hi @al'.length)
      await waitFor(() => {
        expect(provider).toHaveBeenCalledWith('a', expect.anything())
      })
    })

    it('reads no inline query whose range ends before the caret when the caret leaves a mention stored as shown', async () => {
      const provider = vi.fn(() => [{ id: 'alice', display: 'alice' }])
      render(
        <MentionsInput
          value="hi @alice @bo"
          suggestionsDisplay="inline"
          onMentionsChange={() => {}}
        >
          <Mention
            definition={{ kind: 'mention', serializer: defaultHandles }}
            trigger={pastRange}
            data={provider}
          />
        </MentionsInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 'hi @al'.length)
      await waitFor(() => {
        expect(provider).toHaveBeenCalledWith('a', expect.anything())
      })
      provider.mockClear()
      selectIn(control, 'hi @alice @bo'.length)
      await act(async () => {
        await Promise.resolve()
      })
      expect(provider).not.toHaveBeenCalled()
    })

    it('moves the inline hint with Escape from the one it shows after the display changes', async () => {
      const data = [
        { id: 'a', display: 'a' },
        { id: 'ada', display: 'Ada' },
        { id: 'amy', display: 'Amy' },
        { id: 'a2', display: 'A' },
      ]
      const Fixture = ({ inline }: { inline: boolean }) => (
        <MentionsInput
          value="@a"
          suggestionsDisplay={inline ? 'inline' : 'overlay'}
          onMentionsChange={() => {}}
        >
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      const { rerender } = render(<Fixture inline={false} />)
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      // The list's focus on its last suggestion is past the two hints.
      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getAllByRole('option')).toHaveLength(4)
      })
      for (let step = 0; step < 3; step += 1) {
        fireEvent.keyDown(control, { key: 'ArrowDown' })
      }
      rerender(<Fixture inline />)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Escape' })

      await waitFor(() => {
        expect(screen.getByText('my')).toBeInTheDocument()
      })
    })

    it('uses only triggers matching the visible prefix where an input hides line breaks', async () => {
      const onMentionsChange = vi.fn()
      render(
        <ControlledInline initialValue={'@a\n'} onMentionsChange={onMentionsChange}>
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer4 }}
            trigger="@"
            data={inlineData}
          />
          <Mention
            definition={{ kind: 'mention', serializer: mentionSerializer3 }}
            trigger={beforeLineBreak}
            data={[{ id: 'ada', display: 'Ada' }]}
          />
        </ControlledInline>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')

      selectIn(control, 2)
      await waitFor(() => {
        expect(screen.getByText('da')).toBeInTheDocument()
      })
      fireEvent.keyDown(control, { key: 'Enter', keyCode: 13 })

      expect(getLastMentionsChange(onMentionsChange).value).toBe('@[Ada](ada)\n')
    })

    it('draws a mention stored as shown as text while the selection is inside it', async () => {
      // Stores `\n@alice` as shown: the input drops the line break, and the caret before
      // `@alice` reads after it, inside the mention.
      const withLineBreak: MentionSerializer = {
        insert: ({ id }) => insertion(`\n@${String(id)}`, id),
        findAll: (value) =>
          [...value.matchAll(/\n@(\w+)/g)].map((match) => ({
            markup: match[0],
            index: match.index,
            id: match[1],
            display: null,
          })),
      }
      const onMentionSelectionChange = vi.fn()
      const { container } = render(
        <MentionsInput
          value={'\n@alice'}
          singleLine
          onMentionSelectionChange={onMentionSelectionChange}
        >
          <Mention
            definition={{
              kind: '@',
              serializer: withLineBreak,
              displayTransform: (id) => `\n@${id}`,
            }}
            trigger="@"
            data={[]}
          />
        </MentionsInput>
      )
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')
      expect(control.value).toBe('@alice')

      selectIn(control, 0)

      await waitFor(() => {
        expect(onMentionSelectionChange.mock.lastCall?.[0]).toMatchObject([
          { id: 'alice', selection: 'inside' },
        ])
      })
      const highlighter = container.querySelector('[data-slot="highlighter"]')
      expect(highlighter?.querySelector('[data-slot="mention"]')).toBeNull()
      expect(
        highlighter?.querySelector('[data-mentions-caret]')?.nextElementSibling?.textContent
      ).toBe('@alice')
    })

    it('parses the inserted text alone only when the new value reads another id', async () => {
      const base = createMarkupSerializer('@[__display__](__id__)')
      const findAll = vi.fn(base.findAll)
      render(
        <PickInput initialValue="hi @" onMentionsChange={vi.fn()}>
          <Mention
            definition={{ kind: '@', serializer: { ...base, findAll } }}
            trigger="@"
            data={[{ id: 'ada', display: 'Ada' }]}
          />
        </PickInput>
      )

      await pickFirstAt(4)
      await waitFor(() => {
        expect(findAll).toHaveBeenCalledWith('hi @[Ada](ada)')
      })
      expect(findAll).not.toHaveBeenCalledWith('@[Ada](ada)')
    })

    it('puts the caret after what a custom insert adds after the mention', async () => {
      const onMentionsChange = vi.fn()
      const base = createMarkupSerializer('@[__display__](__id__)')
      render(
        <PickInput initialValue="hi @" onMentionsChange={onMentionsChange}>
          <Mention
            definition={{
              kind: '@',
              serializer: {
                ...base,
                insert: (mention) => insertion(base.insert(mention).markup, mention.id, '', '!!'),
              },
            }}
            trigger="@"
            data={[{ id: 'ada', display: 'Ada' }]}

            appendSpaceOnAdd
          />
        </PickInput>
      )

      const textarea = await pickFirstAt(4)
      await waitFor(() => {
        expect(getLastMentionsChange(onMentionsChange).value).toBe('hi @[Ada](ada)!! ')
      })
      expect(textarea.selectionStart).toBe('hi Ada!! '.length)
    })

    it.each([
      [
        'a space that makes the next word a mention',
        '@a#bob',
        2,
        '@[Ada](ada) #bob',
        'Ada '.length,
      ],
      ['a pick that ends the next mention', '#t @alice', 3, '#[Topic](topic)@alice', 5],
    ])(
      'puts the caret after the inserted mention, with %s',
      async (_name, initialValue, caret, expectedValue, expectedCaret) => {
        const onMentionsChange = vi.fn()
        render(
          <PickInput initialValue={initialValue} onMentionsChange={onMentionsChange}>
            <Mention
              definition={{ kind: '@-1', serializer: mentionSerializer4 }}
              trigger="@"
              data={[{ id: 'ada', display: 'Ada' }]}
              appendSpaceOnAdd={initialValue.startsWith('@')}
            />
            <Mention
              definition={{ kind: 'mention', serializer: mentionSerializer3 }}
              trigger={/(#([^#]*))$/}
              data={() => [{ id: 'topic', display: 'Topic' }]}
            />
            <Mention
              definition={{
                kind: '@-3',
                serializer: createPlainTextSerializer(initialValue.startsWith('@') ? '#' : '@'),
                displayTransform: (id) => (id === 'bob' ? 'B' : String(id)),
              }}
              trigger="@"
              data={[]}
            />
          </PickInput>
        )

        const textarea = await pickFirstAt(caret)
        await waitFor(() => {
          expect(getLastMentionsChange(onMentionsChange).value).toBe(expectedValue)
        })
        expect(textarea.selectionStart).toBe(expectedCaret)
      }
    )

    it('reports a plain-text mention as selected while the caret is inside it', async () => {
      const onMentionSelectionChange = vi.fn()
      render(
        <MentionsInput value="hi @alice" onMentionSelectionChange={onMentionSelectionChange}>
          <Mention
            definition={{ kind: '@', serializer: defaultHandles }}
            trigger="@"
            data={plainTextData}
          />
        </MentionsInput>
      )

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(6, 6)
      fireEvent.select(textarea)

      await waitFor(() => {
        expect(onMentionSelectionChange).toHaveBeenLastCalledWith(
          [expect.objectContaining({ id: 'alice', selection: 'inside' })],
          expect.anything()
        )
      })
    })

    it.each([
      ['as generated', (serializer: MentionSerializer) => serializer],
      [
        'wrapped by the app',
        (serializer: MentionSerializer): MentionSerializer => ({
          ...serializer,
          insert: (mention) => serializer.insert(mention),
        }),
      ],
    ])('reads the value again when idPattern changes, %s', (_name, wrap) => {
      const Switcher = ({ idPattern }: { idPattern: RegExp }) => {
        const [value, setValue] = React.useState('hi @[Ada](user42)')

        return (
          <MentionsInput value={value} onMentionsChange={(change) => setValue(change.value)}>
            <Mention
              definition={{
                kind: '@',
                serializer: wrap(createMarkupSerializer('@[__display__](__id__)', { idPattern })),
              }}
              trigger="@"
              data={plainTextData}
            />
          </MentionsInput>
        )
      }
      const { container, rerender } = render(<Switcher idPattern={/[a-z]+[0-9]*/} />)
      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      const mention = () =>
        container.querySelector('[data-slot="highlighter"] [data-slot="mention"]')

      // An edit caches the parsed value for the current serializers.
      fireEvent.focus(textarea)
      textarea.setSelectionRange(6, 6)
      fireEvent.change(textarea, {
        target: { value: 'hi Ada!', selectionStart: 7, selectionEnd: 7 },
      })
      expect(textarea.value).toBe('hi Ada!')
      expect(mention()).not.toBeNull()

      // Letters only: `user42` is no longer an id, so the value is shown as it is stored.
      rerender(<Switcher idPattern={/[a-z]+/} />)
      expect(textarea.value).toBe('hi @[Ada](user42)!')
      expect(mention()).toBeNull()
    })
  })

  it('should append a trailing space when the mention config requests it.', async () => {
    const onMentionsChange = vi.fn()

    render(
      <MentionsInput value="@" onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={data} appendSpaceOnAdd />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })

    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

    await waitFor(() => {
      expect(onMentionsChange).toHaveBeenCalled()
      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.cause.type).toBe('pick')
      expect(payload.cause).toMatchObject({ type: 'pick', choice: { id: data[0].id } })
      expect(payload.value.endsWith(' ')).toBe(true)
      expect(payload.plainTextValue.endsWith(' ')).toBe(true)
      expect(payload.idValue.endsWith(' ')).toBe(true)
      expect(payload.idValue.trim()).toBe(data[0].id)
    })
  })

  it('should be possible to close the suggestions with esc.', async () => {
    render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    // Wait for suggestions to appear
    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })

    // Press escape
    fireEvent.keyDown(textarea, { key: 'Escape', keyCode: 27 })

    // Verify suggestions are closed
    await waitFor(() => {
      const suggestions = screen.queryAllByRole('option', { hidden: true })
      expect(suggestions.length).toBe(0)
    })
  })

  it('should be able to handle sync responses from multiple mentions sources', async () => {
    const extraData = [
      { id: 'a', value: 'A' },
      { id: 'b', value: 'B' },
    ]

    const { rerender } = render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
        <Mention trigger=":" data={extraData} />
      </MentionsInput>
    )

    const focusAndSelect = () => {
      const activeTextarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(activeTextarea)
      activeTextarea.setSelectionRange(1, 1)
      fireEvent.select(activeTextarea)
      return activeTextarea
    }

    focusAndSelect()

    // Wait for @ suggestions to appear and check count
    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions).toHaveLength(data.length)
      const texts = suggestions.map((item) => item.textContent?.trim() ?? '')
      for (const [index, { id }] of data.entries()) {
        expect(texts[index]).toContain(id)
      }
      for (const { id } of extraData) {
        expect(texts.some((text) => text.includes(id))).toBe(false)
      }
    })

    rerender(
      <MentionsInput value=":">
        <Mention trigger="@" data={data} />
        <Mention trigger=":" data={extraData} />
      </MentionsInput>
    )

    focusAndSelect()

    // Wait for : suggestions to appear and check count
    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions).toHaveLength(extraData.length)
      const texts = suggestions.map((item) => item.textContent?.trim() ?? '')
      for (const [index, { id }] of extraData.entries()) {
        expect(texts[index]).toContain(id)
      }
      for (const { id } of data) {
        expect(texts.some((text) => text.includes(id))).toBe(false)
      }
    })
  })

  it('should load suggestions from async data providers.', async () => {
    const asyncData = vi.fn(async (_query: string) => {
      await Promise.resolve()
      return [
        { id: 'async-one', display: 'Async One' },
        { id: 'async-two', display: 'Async Two' },
      ]
    })

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions).toHaveLength(2)
    })
  })

  it('ignores stale async suggestions when a newer query resolves first.', async () => {
    interface DeferredResult {
      resolve: (value: Array<{ id: string; display: string }>) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          requests.set(query, { resolve })
        })
    )

    const { rerender } = render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    rerender(
      <MentionsInput value="@ab">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    textarea.setSelectionRange(3, 3)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'ab',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('ab')?.resolve([{ id: 'fresh', display: 'Fresh Result' }])

    await waitFor(() => {
      expect(screen.getByText('Fresh Result')).toBeInTheDocument()
    })

    requests.get('a')?.resolve([{ id: 'stale', display: 'Stale Result' }])

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.queryByText('Stale Result')).not.toBeInTheDocument()
    expect(screen.getByText('Fresh Result')).toBeInTheDocument()
  })

  it('keeps the previous overlay suggestions visible while the next async query loads.', async () => {
    interface DeferredResult {
      resolve: (value: Array<{ id: string; display: string }>) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          requests.set(query, { resolve })
        })
    )

    render(
      <MentionsInput defaultValue="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('a')?.resolve([{ id: 'alpha', display: 'Alpha' }])

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    const initialOverlay = document.querySelector('[data-slot="suggestions"]')
    expect(initialOverlay).not.toBeNull()
    expect(initialOverlay).toHaveAttribute('aria-busy', 'false')

    fireEvent.change(textarea, { target: { value: '@ab', selectionStart: 3, selectionEnd: 3 } })
    textarea.setSelectionRange(3, 3)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'ab',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    const loadingOverlay = document.querySelector('[data-slot="suggestions"]')
    expect(loadingOverlay).not.toBeNull()
    expect(loadingOverlay).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(1)

    requests.get('ab')?.resolve([{ id: 'albert', display: 'Albert' }])

    await waitFor(() => {
      expect(screen.getByText('Albert')).toBeInTheDocument()
    })

    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="suggestions"]')).not.toBeNull()
  })

  it('loads and appends the next async suggestion page when scrolling near the bottom.', async () => {
    const asyncData = vi.fn(async (_query: string, context: MentionSearchContext) =>
      context.reason === 'page'
        ? {
            items: [{ id: 'albert', display: 'Albert' }],
            nextCursor: null,
          }
        : {
            items: [{ id: 'alpha', display: 'Alpha' }],
            nextCursor: 'cursor-2',
          }
    )

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    scrollSuggestionsNearBottom()

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({
          cursor: 'cursor-2',
          reason: 'page',
        })
      )
    })
    await waitFor(() => {
      expect(screen.getByText('Albert')).toBeInTheDocument()
    })

    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(2)

    const callCountAfterLastPage = asyncData.mock.calls.length
    scrollSuggestionsNearBottom()
    await act(async () => {
      await Promise.resolve()
    })
    expect(asyncData).toHaveBeenCalledTimes(callCountAfterLastPage)
  })

  it('does not start duplicate page loads while a page request is already loading.', async () => {
    interface DeferredResult {
      resolve: (value: {
        items: Array<{ id: string; display: string }>
        nextCursor: string | null
      }) => void
    }

    const pageRequests: DeferredResult[] = []
    const asyncData = vi.fn((query: string, context: MentionSearchContext) => {
      if (context.reason === 'page') {
        return new Promise<{
          items: Array<{ id: string; display: string }>
          nextCursor: string | null
        }>((resolve) => {
          pageRequests.push({ resolve })
        })
      }

      return Promise.resolve({
        items: [{ id: `${query}-first`, display: 'Alpha' }],
        nextCursor: 'cursor-2',
      })
    })

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    scrollSuggestionsNearBottom()
    scrollSuggestionsNearBottom()

    await waitFor(() => {
      expect(pageRequests).toHaveLength(1)
    })

    pageRequests[0]?.resolve({
      items: [{ id: 'albert', display: 'Albert' }],
      nextCursor: null,
    })

    await waitFor(() => {
      expect(screen.getByText('Albert')).toBeInTheDocument()
    })
    expect(asyncData.mock.calls.filter(([, context]) => context.reason === 'page')).toHaveLength(1)
  })

  it('ignores stale page results when the active query changes.', async () => {
    interface DeferredPage {
      resolve: (value: {
        items: Array<{ id: string; display: string }>
        nextCursor: string | null
      }) => void
      signal: AbortSignal
    }

    const pageRequests = new Map<string, DeferredPage>()
    const asyncData = vi.fn((query: string, context: MentionSearchContext) => {
      if (context.reason === 'page') {
        return new Promise<{
          items: Array<{ id: string; display: string }>
          nextCursor: string | null
        }>((resolve) => {
          pageRequests.set(query, { resolve, signal: context.signal })
        })
      }

      return Promise.resolve({
        items: [{ id: `${query}-first`, display: query === 'ab' ? 'Beta' : 'Alpha' }],
        nextCursor: 'cursor-2',
      })
    })

    const { rerender } = render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    scrollSuggestionsNearBottom()
    await waitFor(() => {
      expect(pageRequests.get('a')).toBeDefined()
    })

    rerender(
      <MentionsInput value="@ab">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )
    textarea.setSelectionRange(3, 3)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Beta')).toBeInTheDocument()
    })

    expect(pageRequests.get('a')?.signal.aborted).toBe(true)
    pageRequests.get('a')?.resolve({
      items: [{ id: 'stale', display: 'Stale Result' }],
      nextCursor: null,
    })

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.queryByText('Stale Result')).not.toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
  })

  it('keeps suggestions cleared when a late page result resolves after escape.', async () => {
    interface DeferredPage {
      resolve: (value: {
        items: Array<{ id: string; display: string }>
        nextCursor: string | null
      }) => void
      signal: AbortSignal
    }

    const pageRequests: DeferredPage[] = []
    const asyncData = vi.fn((query: string, context: MentionSearchContext) => {
      if (context.reason === 'page') {
        return new Promise<{
          items: Array<{ id: string; display: string }>
          nextCursor: string | null
        }>((resolve) => {
          pageRequests.push({ resolve, signal: context.signal })
        })
      }

      return Promise.resolve({
        items: [{ id: `${query}-first`, display: 'Alpha' }],
        nextCursor: 'cursor-2',
      })
    })

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    scrollSuggestionsNearBottom()

    await waitFor(() => {
      expect(pageRequests).toHaveLength(1)
    })

    fireEvent.keyDown(textarea, { key: 'Escape' })

    await waitFor(() => {
      expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
    })
    expect(pageRequests[0]?.signal.aborted).toBe(true)

    pageRequests[0]?.resolve({
      items: [{ id: 'stale-page', display: 'Stale Page' }],
      nextCursor: null,
    })

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.queryByText('Stale Page')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
  })

  it('keeps current suggestions visible when loading the next page fails.', async () => {
    const asyncData = vi.fn((query: string, context: MentionSearchContext) => {
      if (context.reason === 'page') {
        return Promise.reject(new Error('boom'))
      }

      return Promise.resolve({
        items: [{ id: `${query}-first`, display: 'Alpha' }],
        nextCursor: 'cursor-2',
      })
    })

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    scrollSuggestionsNearBottom()

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ cursor: 'cursor-2', reason: 'page' })
      )
      const overlay = document.querySelector('[data-slot="suggestions"]')
      expect(overlay).toHaveAttribute('aria-busy', 'false')
    })

    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByText('Unable to load suggestions')).not.toBeInTheDocument()
  })

  it('loads additional pages for every matching mention child.', async () => {
    const firstAsyncData = vi.fn(async (_query: string, context: MentionSearchContext) =>
      context.reason === 'page'
        ? {
            items: [{ id: 'first-page-2', display: 'First Page 2' }],
            nextCursor: null,
          }
        : {
            items: [{ id: 'first-page-1', display: 'First Page 1' }],
            nextCursor: 'first-cursor-2',
          }
    )
    const secondAsyncData = vi.fn(async (_query: string, context: MentionSearchContext) =>
      context.reason === 'page'
        ? {
            items: [{ id: 'second-page-2', display: 'Second Page 2' }],
            nextCursor: null,
          }
        : {
            items: [{ id: 'second-page-1', display: 'Second Page 1' }],
            nextCursor: 'second-cursor-2',
          }
    )

    render(
      <MentionsInput value="@a">
        <Mention
          definition={{ kind: 'mention-1', serializer: mentionSerializer1 }}
          trigger={/(@([a-z]*))$/}
          data={firstAsyncData}
        />
        <Mention
          definition={{ kind: 'mention-2', serializer: mentionSerializer2 }}
          trigger={/(@([a-z]*))$/}
          data={secondAsyncData}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('First Page 1')).toBeInTheDocument()
      expect(screen.getByText('Second Page 1')).toBeInTheDocument()
    })

    scrollSuggestionsNearBottom()

    await waitFor(() => {
      expect(firstAsyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ cursor: 'first-cursor-2', reason: 'page' })
      )
      expect(secondAsyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ cursor: 'second-cursor-2', reason: 'page' })
      )
    })
    await waitFor(() => {
      expect(screen.getByText('First Page 2')).toBeInTheDocument()
      expect(screen.getByText('Second Page 2')).toBeInTheDocument()
    })
  })

  it('replays a near-bottom scroll made while matching mention children are still loading.', async () => {
    interface SuggestionPage {
      items: Array<{ id: string; display: string }>
      nextCursor: string | null
    }

    let resolveSecondInitial: (value: SuggestionPage) => void = () => undefined

    const firstAsyncData = vi.fn(async (_query: string, context: MentionSearchContext) =>
      context.reason === 'page'
        ? {
            items: [{ id: 'first-page-2', display: 'First Page 2' }],
            nextCursor: null,
          }
        : {
            items: [{ id: 'first-page-1', display: 'First Page 1' }],
            nextCursor: 'first-cursor-2',
          }
    )
    const secondAsyncData = vi.fn((_query: string, context: MentionSearchContext) => {
      if (context.reason === 'page') {
        return Promise.resolve({
          items: [{ id: 'second-page-2', display: 'Second Page 2' }],
          nextCursor: null,
        })
      }

      return new Promise<SuggestionPage>((resolve) => {
        resolveSecondInitial = resolve
      })
    })

    render(
      <MentionsInput value="@a">
        <Mention
          definition={{ kind: 'mention-1', serializer: mentionSerializer1 }}
          trigger={/(@([a-z]*))$/}
          data={firstAsyncData}
        />
        <Mention
          definition={{ kind: 'mention-2', serializer: mentionSerializer2 }}
          trigger={/(@([a-z]*))$/}
          data={secondAsyncData}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('First Page 1')).toBeInTheDocument()
      expect(document.querySelector('[data-slot="suggestions"]')).toHaveAttribute(
        'aria-busy',
        'true'
      )
    })

    scrollSuggestionsNearBottom()

    expect(
      firstAsyncData.mock.calls.filter(([, context]) => context.reason === 'page')
    ).toHaveLength(0)

    await act(async () => {
      resolveSecondInitial({
        items: [{ id: 'second-page-1', display: 'Second Page 1' }],
        nextCursor: 'second-cursor-2',
      })
    })

    await waitFor(() => {
      expect(firstAsyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ cursor: 'first-cursor-2', reason: 'page' })
      )
      expect(secondAsyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ cursor: 'second-cursor-2', reason: 'page' })
      )
    })

    await waitFor(() => {
      expect(screen.getByText('First Page 2')).toBeInTheDocument()
      expect(screen.getByText('Second Page 2')).toBeInTheDocument()
    })
  })

  it('replaces the latest query range when selecting a preserved async suggestion.', async () => {
    interface DeferredResult {
      resolve: (value: Array<{ id: string; display: string }>) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          requests.set(query, { resolve })
        })
    )
    const onMentionsChange = vi.fn()

    render(
      <MentionsInput defaultValue="@a" onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('a')?.resolve([{ id: 'alpha', display: 'Alpha' }])

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })

    fireEvent.change(textarea, { target: { value: '@ab', selectionStart: 3, selectionEnd: 3 } })
    textarea.setSelectionRange(3, 3)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'ab',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    expect(screen.getByText('Alpha')).toBeInTheDocument()

    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 })

    await waitFor(() => {
      expect(onMentionsChange).toHaveBeenCalled()
    })

    const payload = getLastMentionsChange(onMentionsChange)
    expect(payload.value).toBe('@[Alpha](alpha)')
    expect(payload.plainTextValue).toBe('Alpha')
    expect(payload.idValue).toBe('alpha')
    expect(payload.cause).toMatchObject({ type: 'pick', choice: { id: 'alpha' } })
    expect(payload.cause.type).toBe('pick')
  })

  it('renders an error state when an async provider rejects.', async () => {
    const asyncData = vi.fn(async () => {
      throw new Error('boom')
    })

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(screen.getByText('Unable to load suggestions')).toBeInTheDocument()
    })
  })

  it('allows renderEmpty to suppress the built-in empty state.', async () => {
    interface DeferredResult {
      resolve: (value: Array<{ id: string; display: string }>) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          requests.set(query, { resolve })
        })
    )

    const { container } = render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} renderEmpty={() => null} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('a')?.resolve([])

    await waitFor(() => {
      expect(container.querySelector('[data-slot="suggestions"]')).toBeNull()
    })

    expect(screen.queryByText('No suggestions found')).not.toBeInTheDocument()
  })

  it('falls back to the built-in empty state when renderEmpty returns undefined.', async () => {
    interface DeferredResult {
      resolve: (value: Array<{ id: string; display: string }>) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          requests.set(query, { resolve })
        })
    )

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} renderEmpty={() => undefined} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('a')?.resolve([])

    await waitFor(() => {
      expect(screen.getByText('No suggestions found')).toBeInTheDocument()
    })

    const status = document.querySelector('[data-slot="suggestions-status"]')
    expect(status).not.toBeNull()
    expect(status).toHaveAttribute('role', 'status')
    expect(status).toHaveAttribute('data-status-type', 'empty')
  })

  it('allows renderError to suppress the built-in error state.', async () => {
    interface DeferredResult {
      reject: (reason?: unknown) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((_resolve, reject) => {
          requests.set(query, { reject })
        })
    )

    const { container } = render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} renderError={() => false} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('a')?.reject(new Error('boom'))

    await waitFor(() => {
      expect(container.querySelector('[data-slot="suggestions"]')).toBeNull()
    })

    expect(screen.queryByText('Unable to load suggestions')).not.toBeInTheDocument()
  })

  it('falls back to the built-in error state when renderError returns undefined.', async () => {
    interface DeferredResult {
      reject: (reason?: unknown) => void
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string) =>
        new Promise<Array<{ id: string; display: string }>>((_resolve, reject) => {
          requests.set(query, { reject })
        })
    )

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} renderError={() => undefined} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    requests.get('a')?.reject(new Error('boom'))

    await waitFor(() => {
      expect(screen.getByText('Unable to load suggestions')).toBeInTheDocument()
    })
  })

  it('keeps the active request abortable after an older request rejects.', async () => {
    interface DeferredResult {
      resolve: (value: Array<{ id: string; display: string }>) => void
      reject: (reason?: unknown) => void
      signal: AbortSignal
    }

    const requests = new Map<string, DeferredResult>()
    const asyncData = vi.fn(
      (query: string, { signal }: { signal: AbortSignal }) =>
        new Promise<Array<{ id: string; display: string }>>((resolve, reject) => {
          requests.set(query, { resolve, reject, signal })
        })
    )

    const { rerender } = render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    rerender(
      <MentionsInput value="@ab">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    textarea.setSelectionRange(3, 3)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'ab',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    const firstRequest = requests.get('a')
    const secondRequest = requests.get('ab')
    expect(firstRequest?.signal.aborted).toBe(true)
    expect(secondRequest?.signal.aborted).toBe(false)

    firstRequest?.reject(new Error('stale request aborted'))

    await act(async () => {
      await Promise.resolve()
    })

    rerender(
      <MentionsInput value="@abc">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    textarea.setSelectionRange(4, 4)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'abc',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    expect(secondRequest?.signal.aborted).toBe(true)

    requests.get('abc')?.resolve([])

    await act(async () => {
      await Promise.resolve()
    })
  })

  it('supports debounced async providers and maxSuggestions.', async () => {
    vi.useFakeTimers()

    try {
      const asyncData = vi.fn(async () => [
        { id: 'one', display: 'One' },
        { id: 'two', display: 'Two' },
        { id: 'three', display: 'Three' },
      ])

      render(
        <MentionsInput value="@a">
          <Mention trigger="@" data={asyncData} debounceMs={200} maxSuggestions={2} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      expect(asyncData).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(200)
      })

      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )

      restoreRealTimers()

      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(2)
      })
    } finally {
      restoreRealTimers()
    }
  })

  it('should scroll the highlighter in sync with the textarea', () => {
    const { container } = render(
      <MentionsInput
        value={'multiple lines causing \n1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n the textarea to scroll'}
      >
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    const highlighter = container.querySelector('[data-slot="highlighter"]')
    expect(highlighter).not.toBeNull()

    // Set scroll position and trigger scroll event
    textarea.scrollTop = 23
    fireEvent.scroll(textarea, { target: { scrollTop: 23 } })

    expect(highlighter!.scrollTop).toBe(23)
  })

  it('skips a second highlighter layout when the scroll offsets still match after typing', async () => {
    render(
      <MentionsInput defaultValue="a">
        <Mention data={data} />
      </MentionsInput>
    )
    const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
    const patch = vi.spyOn(mentionsInputLayout, 'getHighlighterViewPatch')
    try {
      fireEvent.change(textarea, { target: { value: 'ab' } })
      expect(patch).toHaveBeenCalled()
      patch.mockClear()
      await act(async () => {
        await new Promise(requestAnimationFrame)
      })
      expect(patch).not.toHaveBeenCalled()
    } finally {
      patch.mockRestore()
    }
  })

  it('copies the typography again when an effect of the app restyles the input after the commit', async () => {
    function Composer({ value }: Readonly<{ value: string }>) {
      const wrapperRef = React.useRef<HTMLDivElement>(null)
      React.useLayoutEffect(() => {
        wrapperRef.current?.classList.toggle('dense', value !== '')
      }, [value])
      return (
        <div ref={wrapperRef}>
          <style>{'.dense textarea { letter-spacing: 3px; }'}</style>
          <MentionsInput value={value}>
            <Mention data={data} />
          </MentionsInput>
        </div>
      )
    }

    const { rerender } = render(<Composer value="" />)
    rerender(<Composer value="hello" />)
    await act(async () => {
      await new Promise(requestAnimationFrame)
    })

    const highlighter = document.querySelector<HTMLElement>('[data-slot="highlighter"]')
    expect(highlighter?.style.letterSpacing).toBe('3px')
  })

  // Chrome moves the input up a line while Delete empties the last one, and back once the event
  // is over. It fires no scroll event, and no selection change as the caret stays (PBT-023).
  it('reads the scroll position again after an edit that leaves the caret where it was', async () => {
    render(
      <MentionsInput defaultValue="ab">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
    const highlighter = document.querySelector('[data-slot="highlighter"]')!
    textarea.focus()
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)
    textarea.scrollTop = 23
    fireEvent.scroll(textarea)
    expect(highlighter.scrollTop).toBe(23)

    textarea.scrollTop = 0
    fireEvent.change(textarea, { target: { value: 'a' } })
    expect(textarea.selectionStart).toBe(1)
    expect(highlighter.scrollTop).toBe(0)
    textarea.scrollTop = 23

    await waitFor(() => {
      expect(highlighter.scrollTop).toBe(23)
    })
  })

  const withScrollDriftPositionSpy = async (
    suggestionsDisplay: 'overlay' | 'inline',
    run: (context: {
      readonly measureSpy: MockInstance
      readonly measuredScrollTops: Array<number | undefined>
      readonly measuredScrollLefts: Array<number | undefined>
    }) => Promise<void>
  ) => {
    const measuredScrollTops: Array<number | undefined> = []
    const measuredScrollLefts: Array<number | undefined> = []
    let measureSpy: MockInstance | undefined
    try {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
      if (suggestionsDisplay === 'overlay') {
        const originalCalculate = mentionsInputLayout.calculateSuggestionsPosition
        measureSpy = vi
          .spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
          .mockImplementation((args) => {
            measuredScrollTops.push(args.highlighter?.scrollTop)
            measuredScrollLefts.push(args.highlighter?.scrollLeft)
            return originalCalculate(args)
          })
      } else {
        const originalCalculate = mentionsInputLayout.calculateInlineSuggestionPosition
        measureSpy = vi
          .spyOn(mentionsInputLayout, 'calculateInlineSuggestionPosition')
          .mockImplementation((args) => {
            measuredScrollTops.push(args.highlighter?.scrollTop)
            measuredScrollLefts.push(args.highlighter?.scrollLeft)
            return originalCalculate(args)
          })
      }

      await run({ measureSpy, measuredScrollTops, measuredScrollLefts })
    } finally {
      cleanup()
      measureSpy?.mockRestore()
      vi.useRealTimers()
    }
  }

  const withRecheckSpies = async (
    run: (spies: {
      readonly rafSpy: MockInstance
      readonly cancelSpy: MockInstance
      readonly readStylesSpy: MockInstance
    }) => Promise<void>
  ) => {
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame')
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame')
    const readStylesSpy = vi.spyOn(mentionsInputLayout, 'readInputStyles')
    try {
      await run({ rafSpy, cancelSpy, readStylesSpy })
    } finally {
      rafSpy.mockRestore()
      cancelSpy.mockRestore()
      readStylesSpy.mockRestore()
    }
  }

  const setupScrolledOpenSuggestions = async (
    suggestionsDisplay: 'overlay' | 'inline',
    options: {
      readonly defaultValue?: string
      readonly suggestionsPlacement?: 'above' | 'below' | 'auto'
      readonly suggestionsPortalHost?: Element | null
      readonly singleLine?: boolean
      readonly mentionData?: React.ComponentProps<typeof Mention>['data']
    } = {}
  ) => {
    const nextFrame = () => {
      act(() => {
        vi.advanceTimersToNextFrame()
      })
    }

    render(
      <MentionsInput
        defaultValue={options.defaultValue ?? '@fb'}
        singleLine={options.singleLine}
        suggestionsDisplay={suggestionsDisplay}
        suggestionsPlacement={options.suggestionsPlacement}
        suggestionsPortalHost={options.suggestionsPortalHost}
      >
        <Mention trigger="@" data={options.mentionData ?? data} />
      </MentionsInput>
    )
    const textarea = screen.getByRole<InputElement>('combobox')
    const highlighter = document.querySelector('[data-slot="highlighter"]')!
    textarea.focus()
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await (suggestionsDisplay === 'inline'
      ? waitFor(() => {
          expect(
            document.querySelector('[data-slot="inline-suggestion-suffix"]')?.textContent
          ).toBe('irst')
        })
      : screen.findByRole('option', { name: 'first' }))

    if (options.singleLine === true) {
      textarea.scrollLeft = 45
      fireEvent.scroll(textarea)
      expect(highlighter.scrollLeft).toBe(45)
    } else {
      textarea.scrollTop = 23
      fireEvent.scroll(textarea)
      expect(highlighter.scrollTop).toBe(23)
    }
    // Drain HighlighterCaret's scheduled frame from the scroll sync before editing.
    nextFrame()

    const overlay = document.querySelector<HTMLElement>('[data-slot="suggestions"]')
    return { highlighter, nextFrame, overlay, textarea }
  }

  const setupSettledScrollDriftEdit = async (suggestionsDisplay: 'overlay' | 'inline') => {
    const context = await setupScrolledOpenSuggestions(suggestionsDisplay, {
      defaultValue: '@fb',
      suggestionsPlacement: suggestionsDisplay === 'overlay' ? 'below' : undefined,
    })

    // Deleting after the caret keeps the settled "@f" query unchanged, so no async resolution
    // runs after commit; with frames held back, only the next-frame recheck can measure again.
    context.textarea.scrollTop = 0
    fireEvent.change(context.textarea, {
      target: { value: '@f', selectionStart: 2, selectionEnd: 2 },
    })
    expect(context.highlighter.scrollTop).toBe(0)

    return context
  }

  const createDeferredFollowUpMentionData = () => {
    let pending: { query: string; resolve: (items: typeof data) => void } | null = null
    const mentionData = vi.fn((query: string) => {
      if (query === 'f') {
        return [data[0]]
      }
      return new Promise<typeof data>((resolve) => {
        pending = { query, resolve }
      })
    })
    const resolvePending = async (expectedQuery: string, overlay: HTMLElement) => {
      expect(pending?.query).toBe(expectedQuery)
      const current = pending!
      pending = null
      current.resolve([data[0]])
      await waitFor(() => {
        expect(overlay).toHaveAttribute('aria-busy', 'false')
      })
    }
    return { mentionData, resolvePending }
  }

  it('re-measures open suggestions when scroll drifts after commit', async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { highlighter, nextFrame, overlay, textarea } =
        await setupSettledScrollDriftEdit('overlay')

      expect(overlay).toHaveStyle({ top: '0px' })
      measureSpy.mockClear()
      measuredScrollTops.length = 0
      textarea.scrollTop = 23

      // No microtask or post-commit query resolution should trigger measurement before rAF.
      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(measureSpy).not.toHaveBeenCalled()

      nextFrame()

      expect(highlighter.scrollTop).toBe(23)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([23])
      expect(overlay).toHaveStyle({ top: '-23px' })

      // Draining HighlighterCaret's recompute frame must not measure again.
      nextFrame()
      expect(measureSpy).toHaveBeenCalledTimes(1)
    })
  })

  it("re-measures below-placement suggestions at the result's commit when scroll drifts before a query resolves", async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          suggestionsPlacement: 'below',
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      // A real edit dips scroll 23 -> 0 while starting a new query that keeps the same overlay mounted.
      textarea.scrollTop = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollTop).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')
      expect(overlay).toHaveStyle({ top: '0px' })

      measureSpy.mockClear()
      measuredScrollTops.length = 0
      await withRecheckSpies(async ({ cancelSpy, readStylesSpy }) => {
        textarea.scrollTop = 23

        await resolvePending('fi', overlay!)
        expect(document.querySelector('[data-slot="suggestions"]')).toBe(overlay)

        // With the drift already there, the result's commit consumes the queued check itself
        // before any frame runs (canceling both the queued recheck frame and HighlighterCaret's
        // pending recompute frame), so the corrected position commits before paint.
        expect(cancelSpy).toHaveBeenCalledTimes(2)
        expect(readStylesSpy).toHaveBeenCalledTimes(1)
        expect(highlighter.scrollTop).toBe(23)
        expect(measureSpy).toHaveBeenCalledTimes(1)
        expect(measuredScrollTops).toEqual([23])
        expect(overlay).toHaveStyle({ top: '-23px' })

        // Draining the re-queued check and HighlighterCaret's recompute frame must not measure again.
        nextFrame()
        expect(measureSpy).toHaveBeenCalledTimes(1)
      })
    })
  })

  it('re-queues the scroll check after an early below-placement drift flush', async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          suggestionsPlacement: 'below',
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      textarea.scrollTop = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollTop).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')

      measureSpy.mockClear()
      measuredScrollTops.length = 0
      textarea.scrollTop = 23

      await resolvePending('fi', overlay!)
      expect(highlighter.scrollTop).toBe(23)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([23])
      expect(overlay).toHaveStyle({ top: '-23px' })

      // A further scroll adjustment before the next frame is still caught by the re-queued check.
      measureSpy.mockClear()
      measuredScrollTops.length = 0
      textarea.scrollTop = 37

      nextFrame()
      expect(highlighter.scrollTop).toBe(37)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([37])
      expect(overlay).toHaveStyle({ top: '-37px' })
    })
  })

  it('keeps the queued scroll check without rAF churn when a below-placement query resolves before scroll drifts', async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          suggestionsPlacement: 'below',
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      textarea.scrollTop = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollTop).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')
      expect(overlay).toHaveStyle({ top: '0px' })

      measureSpy.mockClear()
      measuredScrollTops.length = 0
      await withRecheckSpies(async ({ cancelSpy, rafSpy, readStylesSpy }) => {
        await resolvePending('fi', overlay!)
        expect(document.querySelector('[data-slot="suggestions"]')).toBe(overlay)

        // Below-placement query resolution leaves placementContent unchanged (empty decision flags),
        // so with no drift yet it must not cancel/re-queue the pending scroll check or re-read
        // computed styles early.
        expect(cancelSpy).not.toHaveBeenCalled()
        expect(rafSpy).not.toHaveBeenCalled()
        expect(readStylesSpy).not.toHaveBeenCalled()
        expect(measureSpy).not.toHaveBeenCalled()

        textarea.scrollTop = 23
        nextFrame()

        expect(highlighter.scrollTop).toBe(23)
        expect(measureSpy).toHaveBeenCalledTimes(1)
        expect(measuredScrollTops).toEqual([23])
        expect(overlay).toHaveStyle({ top: '-23px' })

        // Draining HighlighterCaret's recompute frame must not measure again.
        nextFrame()
        expect(measureSpy).toHaveBeenCalledTimes(1)
      })
    })
  })

  it("re-measures below-placement suggestions at the result's commit when horizontal scroll drifts before a query resolves", async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollLefts }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          singleLine: true,
          suggestionsPlacement: 'below',
          suggestionsPortalHost: null,
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      textarea.scrollLeft = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollLeft).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')
      expect(overlay).toHaveStyle({ left: '0px' })

      measureSpy.mockClear()
      measuredScrollLefts.length = 0
      // Keep scrollTop matched at 0 so only scrollLeft drift triggers the commit-time check.
      textarea.scrollLeft = 45

      await resolvePending('fi', overlay!)
      expect(document.querySelector('[data-slot="suggestions"]')).toBe(overlay)
      expect(highlighter.scrollLeft).toBe(45)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollLefts).toEqual([45])
      expect(overlay).toHaveStyle({ left: '-45px' })

      nextFrame()
      expect(measureSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('skips re-measuring below-placement suggestions when a query resolves and scroll does not drift', async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          suggestionsPlacement: 'below',
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      textarea.scrollTop = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollTop).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')

      measureSpy.mockClear()
      measuredScrollTops.length = 0

      await resolvePending('fi', overlay!)
      expect(measureSpy).not.toHaveBeenCalled()

      nextFrame()

      expect(highlighter.scrollTop).toBe(0)
      expect(measureSpy).not.toHaveBeenCalled()
      expect(measuredScrollTops).toEqual([])
    })
  })

  it('syncs drifted scroll before measuring when an above-placement query takes the scroll check', async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          suggestionsPlacement: 'above',
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      textarea.scrollTop = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollTop).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')

      measureSpy.mockClear()
      measuredScrollTops.length = 0
      textarea.scrollTop = 23

      await resolvePending('fi', overlay!)

      expect(highlighter.scrollTop).toBe(23)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([23])

      // The re-queued recheck frame and HighlighterCaret recompute must not re-measure.
      nextFrame()
      expect(measureSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('re-queues the scroll check when an above-placement query resolves before scroll drifts', async () => {
    await withScrollDriftPositionSpy('overlay', async ({ measureSpy, measuredScrollTops }) => {
      const { mentionData, resolvePending } = createDeferredFollowUpMentionData()
      const { highlighter, nextFrame, overlay, textarea } = await setupScrolledOpenSuggestions(
        'overlay',
        {
          defaultValue: '@f',
          suggestionsPlacement: 'above',
          mentionData,
        }
      )
      expect(overlay).not.toBeNull()

      textarea.scrollTop = 0
      fireEvent.change(textarea, { target: { value: '@fi', selectionStart: 3, selectionEnd: 3 } })
      expect(highlighter.scrollTop).toBe(0)
      expect(overlay).toHaveAttribute('aria-busy', 'true')

      measureSpy.mockClear()
      measuredScrollTops.length = 0

      // Above-placement query resolution consumes the queued scroll check before drift happens,
      // so the commit must re-queue it for the next frame.
      await resolvePending('fi', overlay!)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([0])

      measureSpy.mockClear()
      measuredScrollTops.length = 0
      textarea.scrollTop = 23

      nextFrame()

      expect(highlighter.scrollTop).toBe(23)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([23])
    })
  })

  it('re-measures an inline suggestion when scroll drifts after commit', async () => {
    await withScrollDriftPositionSpy('inline', async ({ measureSpy, measuredScrollTops }) => {
      const { highlighter, nextFrame, textarea } = await setupSettledScrollDriftEdit('inline')

      measureSpy.mockClear()
      measuredScrollTops.length = 0
      textarea.scrollTop = 23

      // No microtask or post-commit query resolution should trigger measurement before rAF.
      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(measureSpy).not.toHaveBeenCalled()

      nextFrame()

      expect(highlighter.scrollTop).toBe(23)
      expect(measureSpy).toHaveBeenCalledTimes(1)
      expect(measuredScrollTops).toEqual([23])

      nextFrame()
      expect(measureSpy).toHaveBeenCalledTimes(1)
    })
  })

  it.each(['overlay', 'inline'] as const)(
    'skips re-measuring %s suggestions on the next-frame check when scroll does not drift',
    async (suggestionsDisplay) => {
      await withScrollDriftPositionSpy(suggestionsDisplay, async ({ measureSpy }) => {
        const { highlighter, nextFrame } = await setupSettledScrollDriftEdit(suggestionsDisplay)

        measureSpy.mockClear()
        nextFrame()

        expect(highlighter.scrollTop).toBe(0)
        expect(measureSpy).not.toHaveBeenCalled()
      })
    }
  )

  it('flushes commit layout sync without scheduling and canceling an animation frame', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame')
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame')
    try {
      const { rerender } = render(
        <MentionsInput value="hello" suggestionsPlacement="below">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      textarea.focus()
      textarea.setSelectionRange(5, 5)
      fireEvent.select(textarea)
      act(() => {
        vi.advanceTimersToNextFrame()
      })
      act(() => {
        vi.advanceTimersToNextFrame()
      })
      raf.mockClear()
      cancel.mockClear()

      rerender(
        <MentionsInput value="hello" suggestionsPlacement="above">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      expect(raf).not.toHaveBeenCalled()
      expect(cancel).not.toHaveBeenCalled()

      act(() => {
        textarea.blur()
      })
      act(() => {
        vi.advanceTimersToNextFrame()
      })
      raf.mockClear()
      cancel.mockClear()

      rerender(
        <MentionsInput value="hello!" suggestionsPlacement="above">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      expect(cancel).not.toHaveBeenCalled()
      expect(raf).toHaveBeenCalledTimes(1)
    } finally {
      raf.mockRestore()
      cancel.mockRestore()
      vi.useRealTimers()
    }
  })

  it('keeps a pending next-frame scroll check when a synchronous follow-up commit flushes layout', async () => {
    const { rerender } = render(
      <MentionsInput value="ab" suggestionsPlacement="below">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
    const highlighter = document.querySelector('[data-slot="highlighter"]')!
    textarea.focus()
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)
    textarea.scrollTop = 23
    fireEvent.scroll(textarea)
    expect(highlighter.scrollTop).toBe(23)

    textarea.scrollTop = 0
    rerender(
      <MentionsInput value="a" suggestionsPlacement="below">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    expect(highlighter.scrollTop).toBe(0)

    // A synchronous layout-only commit before the next frame must not drop the scroll check.
    rerender(
      <MentionsInput value="a" suggestionsPlacement="above">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    textarea.scrollTop = 23

    await waitFor(() => {
      expect(highlighter.scrollTop).toBe(23)
    })
  })

  it('mirrors horizontal scroll offsets in single-line mode', () => {
    const { container } = render(
      <MentionsInput singleLine value={'@'.repeat(200)}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const input = screen.getByRole<InputElement>('combobox')
    const highlighter = container.querySelector('[data-slot="highlighter"]') as HTMLElement
    expect(highlighter).not.toBeNull()

    input.scrollLeft = 45
    fireEvent.scroll(input, { target: { scrollLeft: 45 } })

    expect(highlighter.scrollLeft).toBe(45)
  })

  it('should place suggestions in suggestionsPortalHost', async () => {
    // Create a portal container
    const portalContainer = document.createElement('div')
    portalContainer.id = 'portalDiv'
    document.body.append(portalContainer)

    render(
      <MentionsInput className="testClass" value="@" suggestionsPortalHost={portalContainer}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)

    // Set selection to position 1 (after @)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    // Check that suggestions are rendered in the portal
    await waitFor(() => {
      const suggestionsNode = portalContainer.querySelector('[data-slot="suggestions"]')
      expect(suggestionsNode).toBeTruthy()
    })

    // Cleanup
    portalContainer.remove()
  })

  it('should render suggestions inline when suggestionsPortalHost is null.', async () => {
    const { container } = render(
      <MentionsInput value="@" suggestionsPortalHost={null}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const suggestionsNode = container.querySelector('[data-slot="suggestions"]')
      expect(suggestionsNode).toBeTruthy()
      expect(container.contains(suggestionsNode)).toBe(true)
    })
  })

  describe('suggestionsPortalHost as a function', () => {
    const open = async (): Promise<HTMLElement> => {
      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(1, 1)
      fireEvent.select(textarea)
      return await waitFor(() => {
        const suggestions = document.querySelector<HTMLElement>('[data-slot="suggestions"]')
        expect(suggestions).toBeTruthy()
        return suggestions!
      })
    }

    it('reads the host when the list opens, so it can mount after the input', async () => {
      const dialog: { current: HTMLElement | null } = { current: null }
      render(
        <MentionsInput value="@" suggestionsPortalHost={() => dialog.current}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      dialog.current = document.createElement('div')
      document.body.append(dialog.current)

      expect((await open()).parentElement).toBe(dialog.current)
      dialog.current.remove()
    })

    // Outside a modal, an unresolved ref falls back to the body to avoid clipping.
    it.each([
      ['undefined', undefined],
      ['null, as a ref with no element does', null],
    ])('opens in the document body when the function returns %s', async (_, host) => {
      const { container } = render(
        <MentionsInput value="@" suggestionsPortalHost={() => host}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const suggestions = await open()
      expect(suggestions.parentElement).toBe(document.body)
      expect(container.contains(suggestions)).toBe(false)
    })

    it('uses the input document’s body when no host resolves inside an iframe', async () => {
      const iframe = document.createElement('iframe')
      document.body.append(iframe)
      const body = iframe.contentDocument!.body
      const container = body.appendChild(iframe.contentDocument!.createElement('div'))
      const { unmount } = render(
        <MentionsInput value="@" suggestionsPortalHost={() => null}>
          <Mention trigger="@" data={data} />
        </MentionsInput>,
        { container }
      )
      try {
        const input = within(body).getByRole<InputElement>('combobox')
        input.focus()
        input.setSelectionRange(1, 1)
        fireEvent.select(input)
        const list = await within(body).findByRole('listbox')
        expect(list.parentElement?.parentElement).toBe(body)
      } finally {
        unmount()
        iframe.remove()
      }
    })

    // The selector engine of jsdom 26 and older can throw on `:modal`, and an app's tests run
    // on it. A dialog that cannot be asked is read as not modal.
    it('opens in the document body inside a dialog when the selector engine rejects :modal', async () => {
      const matches = Element.prototype.matches
      const asked = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
        this: Element,
        selectors: string
      ) {
        if (selectors === ':modal') {
          throw new SyntaxError("unknown pseudo-class selector ':modal'")
        }
        return matches.call(this, selectors)
      })
      try {
        render(
          <dialog open>
            <MentionsInput value="@">
              <Mention trigger="@" data={data} />
            </MentionsInput>
          </dialog>
        )

        expect((await open()).parentElement).toBe(document.body)
        expect(asked).toHaveBeenCalledWith(':modal')
      } finally {
        asked.mockRestore()
      }
    })

    // An app that does not check its types can pass the false of `isOpen && element`.
    it.each([
      ['false', false],
      ['an empty string', ''],
      ['zero', 0],
      ['a function that returns false', () => false],
    ])('opens in the document body for %s, which names no host', async (_, host) => {
      render(
        <MentionsInput value="@" suggestionsPortalHost={host as never}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      // Placing the list threw when the value was kept as the host.
      expect((await open()).parentElement).toBe(document.body)
    })

    it('does not place the list again when only the function is new', async () => {
      const host = document.createElement('div')
      document.body.append(host)
      const Editor = ({ label }: { label: string }) => (
        <MentionsInput aria-label={label} value="@" suggestionsPortalHost={() => host}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      const { rerender } = render(<Editor label="one" />)
      await open()
      const place = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')

      rerender(<Editor label="two" />)
      await act(async () => {
        await Promise.resolve()
      })

      expect(screen.getByRole('combobox')).toHaveAccessibleName('two')
      expect(place).not.toHaveBeenCalled()
      host.remove()
    })

    it('moves the open list on the same render when suggestionsPortalHost switches hosts', async () => {
      const hostA = document.createElement('div')
      const hostB = document.createElement('div')
      document.body.append(hostA, hostB)
      try {
        const { rerender } = render(
          <MentionsInput value="@" suggestionsPortalHost={hostA}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        expect((await open()).parentElement).toBe(hostA)

        // Even when both hosts yield identical viewport coordinates, the portal moves immediately.
        rerender(
          <MentionsInput value="@" suggestionsPortalHost={hostB}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        expect(document.querySelector('[data-slot="suggestions"]')?.parentElement).toBe(hostB)

        rerender(
          <MentionsInput value="@" suggestionsPortalHost={() => hostA}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        expect(document.querySelector('[data-slot="suggestions"]')?.parentElement).toBe(hostA)
      } finally {
        hostA.remove()
        hostB.remove()
      }
    })

    it('re-measures when a stable getter returns a new host on re-render', async () => {
      const host = document.createElement('div')
      document.body.append(host)
      const target: { current: HTMLElement | null } = { current: null }
      const getHost = () => target.current
      try {
        const { container, rerender } = render(
          <MentionsInput aria-label="one" value="@" suggestionsPortalHost={getHost}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        const initial = await open()
        expect(initial.parentElement).toBe(document.body)
        expect(container.contains(initial)).toBe(false)

        const place = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
        target.current = host
        rerender(
          <MentionsInput aria-label="two" value="@" suggestionsPortalHost={getHost}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )

        expect(document.querySelector('[data-slot="suggestions"]')?.parentElement).toBe(host)
        expect(place).toHaveBeenCalledWith(expect.objectContaining({ resolvedPortalHost: host }))
      } finally {
        host.remove()
      }
    })
  })

  it('wires aria-controls to the active suggestions listbox when open.', async () => {
    render(
      <MentionsInput id="people" value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const listbox = screen.getByRole('listbox', { hidden: true })
      expect(textarea).toHaveAttribute('aria-controls', listbox.id)
    })
  })

  it('falls back to counter-based generated ids when crypto.randomUUID is unavailable', async () => {
    const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')

    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
    })

    try {
      render(
        <MentionsInput value="@f" suggestionsDisplay="inline">
          <Mention
            trigger="@"
            data={[
              { id: 'first', display: 'First' },
              { id: 'second', display: 'Second' },
            ]}
          />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      await waitFor(() => {
        const status = screen.getByRole('status')
        expect(status.id).toMatch(/^mentions-\d+-inline-live$/)
        expect(textarea).toHaveAttribute('aria-describedby', status.id)
      })
    } finally {
      if (cryptoDescriptor) {
        Object.defineProperty(globalThis, 'crypto', cryptoDescriptor)
      } else {
        delete (globalThis as { crypto?: unknown }).crypto
      }
    }
  })

  it('merges an existing aria-describedby with the inline live region id', async () => {
    render(
      <MentionsInput value="@f" suggestionsDisplay="inline" aria-describedby="existing-hint">
        <Mention
          trigger="@"
          data={[
            { id: 'first', display: 'First' },
            { id: 'second', display: 'Second' },
          ]}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(2, 2)
    fireEvent.select(textarea)

    await waitFor(() => {
      const status = screen.getByRole('status')
      expect(textarea).toHaveAttribute('aria-describedby', `existing-hint ${status.id}`)
    })
  })

  it('should accept a Document instance as the suggestionsPortalHost.', async () => {
    render(
      <MentionsInput value="@" suggestionsPortalHost={document}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const suggestionsNode = document.body.querySelector('[data-slot="suggestions"]')
      expect(suggestionsNode).toBeTruthy()
      expect(suggestionsNode?.parentElement).toBe(document.body)
    })
  })

  it("defaults the suggestions portal to the input element's owner document.", async () => {
    const iframe = document.createElement('iframe')
    document.body.append(iframe)
    const iframeDocument = iframe.contentDocument
    expect(iframeDocument).not.toBeNull()
    const root = iframeDocument!.createElement('div')
    iframeDocument!.body.append(root)
    const renderResult = render(
      <MentionsInput value="@">
        <Mention trigger="@" data={data} />
      </MentionsInput>,
      { container: root }
    )

    try {
      const textarea = root.querySelector('[data-slot="input"]') as HTMLTextAreaElement | null
      expect(textarea).not.toBeNull()
      fireEvent.focus(textarea!)
      textarea!.setSelectionRange(1, 1)
      fireEvent.select(textarea!)

      await waitFor(() => {
        const suggestionsNode = iframeDocument!.body.querySelector('[data-slot="suggestions"]')
        expect(suggestionsNode).toBeTruthy()
        expect(suggestionsNode?.ownerDocument).toBe(iframeDocument)
      })
    } finally {
      renderResult.unmount()
      iframe.remove()
    }
  })

  it('should accept a custom markup string', () => {
    const data = [
      { id: 'aaaa', display: '@A' },
      { id: 'bbbb', display: '@B' },
    ]

    render(
      <MentionsInput value="[aaaa] and [bbbb] and [invalidId]">
        <Mention
          definition={{
            kind: '@',
            serializer: mentionSerializer6,
            displayTransform: (id) => {
              const mention = data.find((item) => item.id === id)
              return mention ? mention.display : `[${id}]`
            },
          }}
          trigger="@"
          data={data}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)

    expect(textarea.value).toEqual('@A and @B and [invalidId]')
  })

  it('should accept a MentionSerializer as markup', () => {
    const data = [
      { id: 'aaaa', display: '@A' },
      { id: 'bbbb', display: '@B' },
    ]

    render(
      <MentionsInput value=":aaaa and :bbbb and :invalidId">
        <Mention
          definition={{
            kind: '@',
            serializer: createColonSerializer(),
            displayTransform: (id) => {
              const mention = data.find((item) => item.id === id)
              return mention ? mention.display : `:${id}`
            },
          }}
          trigger="@"
          data={data}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)

    expect(textarea.value).toEqual('@A and @B and :invalidId')
  })

  it('updates the rendered plain text when displayTransform changes', () => {
    const mentionData = [{ id: 'user', display: 'User' }]
    const atDisplayTransform = (id: string | number, display?: string | null) =>
      `@${display ?? String(id)}`
    const hashDisplayTransform = (id: string | number) => `#${String(id)}`
    const value = '@[User](user)'

    const { rerender } = render(
      <MentionsInput value={value}>
        <Mention
          definition={{
            kind: '@',
            serializer: mentionSerializer4,
            displayTransform: atDisplayTransform,
          }}
          trigger="@"
          data={mentionData}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    expect(textarea).toHaveValue('@User')

    rerender(
      <MentionsInput value={value}>
        <Mention
          definition={{
            kind: '@',
            serializer: mentionSerializer4,
            displayTransform: hashDisplayTransform,
          }}
          trigger="@"
          data={mentionData}
        />
      </MentionsInput>
    )

    expect(textarea).toHaveValue('#user')
  })

  it('should forward the `inputRef` prop to become the `ref` of the input', () => {
    const inputRef = React.createRef<InputElement>()

    render(
      <MentionsInput value="test" inputRef={inputRef}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    expect(inputRef.current).toBeTruthy()
    expect(inputRef.current).toEqual(textarea)
  })

  it('should forward the `inputRef` prop to become the `ref` of the input (callback ref)', () => {
    const inputRef = vi.fn()

    render(
      <MentionsInput value="test" inputRef={inputRef}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    expect(inputRef).toHaveBeenCalledWith(textarea)
  })

  it('should ignore a null inputRef object without throwing', () => {
    render(
      <MentionsInput value="test" inputRef={null}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(screen.getByRole<InputElement>('combobox')).toBeInTheDocument()
  })

  it('should render a custom input when supplied.', () => {
    const CustomInput = React.forwardRef<HTMLInputElement, InputComponentProps>((props, ref) => {
      return <input data-testid="testInput" ref={ref} {...props} />
    })

    const { container } = render(
      <MentionsInput value="test" inputComponent={CustomInput}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    // Should find the custom input by test id
    expect(screen.getByTestId('testInput')).toBeInTheDocument()
    expect(screen.getByDisplayValue('test')).toBeInTheDocument()

    // Should not find a textarea element
    expect(container.querySelector('textarea')).not.toBeInTheDocument()
    expect(container.querySelector('input')).toBeInTheDocument()
  })

  describe('makeTriggerRegex', () => {
    it('should return regular expressions', () => {
      const trigger = /abc/
      expect(makeTriggerRegex(trigger)).toEqual(trigger)
    })

    it('should escape and capture a string trigger', () => {
      const result = makeTriggerRegex('trigger').toString()
      expect(result).toEqual(String.raw`/(?:^|\s)(trigger([^\strigger]*))$/`)
    })

    it('should allow spaces in search', () => {
      const result = makeTriggerRegex('trigger', {
        allowSpaceInQuery: true,
      }).toString()
      expect(result).toEqual(String.raw`/(?:^|\s)(trigger([^trigger]*))$/`)
    })

    it('should capture characters with diacritics when ignoreAccents is true', () => {
      const regex = makeTriggerRegex('@', { ignoreAccents: true })
      const composed = '@José'
      const decomposed = '@Jose' + '\u0301'
      expect(composed.match(regex)?.[2]).toBe('José')
      expect(decomposed.match(regex)?.[2]).toBe('Jose' + '\u0301')
    })
  })

  it('supports custom regular expression triggers passed to Mention', async () => {
    render(
      <MentionsInput value="#">
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer4 }}
          trigger={/(#(\S*))/g}
          data={data}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })
  })

  it('ignores custom regular expression matches without a replacement range capture', async () => {
    const mentionData = vi.fn(() => [{ id: 'first', display: 'First' }])
    const triggerWithoutReplacementRangeCapture = /(#)?([a-z]{0,32})$/i

    render(
      <MentionsInput value="hello">
        <Mention
          definition={{ kind: 'mention', serializer: mentionSerializer4 }}
          trigger={triggerWithoutReplacementRangeCapture}
          data={mentionData}
        />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(5, 5)
    fireEvent.select(textarea)

    await waitFor(() => {
      expect(textarea.selectionStart).toBe(5)
    })

    expect(mentionData).not.toHaveBeenCalled()
    expect(screen.queryByRole('option', { hidden: true })).toBeNull()
  })

  describe('autoResize', () => {
    it('resizes the textarea to the scroll height after a controlled value update', () => {
      const onMentionsChange = vi.fn()
      const { rerender } = render(
        <MentionsInput autoResize value="short" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const combobox = screen.getByRole<InputElement>('combobox')
      const scrollHeight = 64
      Object.defineProperty(combobox, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })

      expect(combobox.style.height).not.toBe('64px')

      rerender(
        <MentionsInput
          autoResize
          value="a slightly longer value"
          onMentionsChange={onMentionsChange}
        >
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const computed = globalThis.getComputedStyle(combobox)
      const borderTop = parseBorderWidth(computed.borderTopWidth)
      const borderBottom = parseBorderWidth(computed.borderBottomWidth)
      expect(Number.parseFloat(combobox.style.height)).toBe(scrollHeight + borderTop + borderBottom)
      expect(combobox.style.overflowY).toBe('hidden')
    })

    it('updates the textarea height when autoResize toggles from false to true', () => {
      const onMentionsChange = vi.fn()
      const { rerender } = render(
        <MentionsInput autoResize={false} value="initial" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const combobox = screen.getByRole<InputElement>('combobox')
      const scrollHeight = 88
      Object.defineProperty(combobox, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })

      expect(combobox.style.height).toBe('')

      rerender(
        <MentionsInput autoResize value="initial" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const computed = globalThis.getComputedStyle(combobox)
      const borderTop = parseBorderWidth(computed.borderTopWidth)
      const borderBottom = parseBorderWidth(computed.borderBottomWidth)
      expect(Number.parseFloat(combobox.style.height)).toBe(scrollHeight + borderTop + borderBottom)
      expect(combobox.style.overflowY).toBe('hidden')
    })

    it('leaves a height and overflow the app set alone while autoResize is off', () => {
      const { rerender } = render(
        <MentionsInput value="short">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      const combobox = screen.getByRole<InputElement>('combobox')
      // An app's own way to grow the box, as from its input handler.
      combobox.style.height = '45px'
      combobox.style.overflowY = 'auto'

      rerender(
        <MentionsInput value="a longer value">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      expect(combobox.style.height).toBe('45px')
      expect(combobox.style.overflowY).toBe('auto')
    })

    it('takes its own height back when autoResize is turned off, and leaves a later one alone', () => {
      const { rerender } = render(
        <MentionsInput autoResize value="initial">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      const combobox = screen.getByRole<InputElement>('combobox')
      Object.defineProperty(combobox, 'scrollHeight', { configurable: true, get: () => 88 })
      rerender(
        <MentionsInput autoResize value="initial text">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      expect(combobox.style.height).toBe('88px')
      expect(combobox.style.overflowY).toBe('hidden')

      rerender(
        <MentionsInput value="initial text">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      expect(combobox.style.height).toBe('')
      expect(combobox.style.overflowY).toBe('')

      combobox.style.height = '120px'
      rerender(
        <MentionsInput value="initial text and more">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
      expect(combobox.style.height).toBe('120px')
    })

    it('takes its height back from a textarea that replaced the one it was resizing', async () => {
      // An input of the app's own that swaps its textarea, as a `key` change does.
      let swap = (): void => undefined
      const Swapping = React.forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) => {
        const [generation, setGeneration] = React.useState(0)
        swap = () => setGeneration(1)
        return (
          <textarea key={generation} ref={ref} {...(props as React.ComponentProps<'textarea'>)} />
        )
      })
      Swapping.displayName = 'Swapping'
      const scrollHeight = vi
        .spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get')
        .mockReturnValue(88)

      try {
        const { rerender } = render(
          <MentionsInput autoResize value="draft" inputComponent={Swapping}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        const first = screen.getByRole<InputElement>('combobox')
        // The frame that corrects the height is still to come.
        act(() => swap())
        const replaced = screen.getByRole<InputElement>('combobox')
        expect(replaced).not.toBe(first)
        await act(async () => {
          await new Promise(requestAnimationFrame)
        })
        expect(replaced.style.height).toBe('88px')

        rerender(
          <MentionsInput value="draft" inputComponent={Swapping}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        expect(replaced.style.height).toBe('')
        expect(replaced.style.overflowY).toBe('')
      } finally {
        scrollHeight.mockRestore()
      }
    })

    it('takes its height back when a replacement textarea with matching inline style is resized in rAF', async () => {
      let swap = (): void => undefined
      const Swapping = React.forwardRef<HTMLTextAreaElement, InputComponentProps>((props, ref) => {
        const [generation, setGeneration] = React.useState(0)
        swap = () => setGeneration(1)
        const style: React.CSSProperties | undefined =
          generation === 1 ? { ...props.style, height: '88px', overflowY: 'hidden' } : props.style
        return (
          <textarea
            key={generation}
            ref={ref}
            {...(props as React.ComponentProps<'textarea'>)}
            style={style}
          />
        )
      })
      Swapping.displayName = 'SwappingMatchingStyle'
      let measured = 88
      const scrollHeight = vi
        .spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get')
        .mockImplementation(() => measured)

      try {
        const { rerender } = render(
          <MentionsInput autoResize value="draft" inputComponent={Swapping}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        const first = screen.getByRole<InputElement>('combobox')
        expect(first.style.height).toBe('88px')

        // Swap before the pending rAF runs, keeping identical class/style attributes so only the
        // queued rAF resizes the replacement textarea.
        act(() => swap())
        const replaced = screen.getByRole<InputElement>('combobox')
        expect(replaced).not.toBe(first)
        measured = 112
        await act(async () => {
          await new Promise(requestAnimationFrame)
        })
        expect(replaced.style.height).toBe('112px')

        rerender(
          <MentionsInput value="draft" inputComponent={Swapping}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
        expect(replaced.style.height).toBe('')
        expect(replaced.style.overflowY).toBe('')
      } finally {
        scrollHeight.mockRestore()
      }
    })

    it('applies the latest scroll height after user input changes while autoResize is enabled', async () => {
      const ControlledInput = () => {
        const [value, setValue] = React.useState('short text')
        return (
          <MentionsInput
            autoResize
            value={value}
            onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }

      render(<ControlledInput />)

      const combobox = screen.getByRole<InputElement>('combobox')
      const scrollHeight = 150
      Object.defineProperty(combobox, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })

      const updatedValue = `${combobox.value} that is now longer`
      combobox.focus()
      combobox.setSelectionRange(combobox.value.length, combobox.value.length)

      await act(async () => {
        fireEvent.change(combobox, {
          target: {
            value: updatedValue,
            selectionStart: updatedValue.length,
            selectionEnd: updatedValue.length,
          },
        })
      })

      await waitFor(() => {
        const computed = globalThis.getComputedStyle(combobox)
        const borderTop = parseBorderWidth(computed.borderTopWidth)
        const borderBottom = parseBorderWidth(computed.borderBottomWidth)
        expect(Number.parseFloat(combobox.style.height)).toBe(
          scrollHeight + borderTop + borderBottom
        )
        expect(combobox.style.overflowY).toBe('hidden')
      })
    })

    it('syncs the highlighter in the frame that corrects the height', async () => {
      const { rerender } = render(
        <MentionsInput autoResize value="short">
          <Mention data={data} />
        </MentionsInput>
      )
      const combobox = screen.getByRole<InputElement>('combobox')
      let scrollHeight = 64
      Object.defineProperty(combobox, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })
      rerender(
        <MentionsInput autoResize value="a longer value">
          <Mention data={data} />
        </MentionsInput>
      )
      const syncedHeights: string[] = []
      const { getHighlighterViewPatch } = mentionsInputLayout
      const patch = vi
        .spyOn(mentionsInputLayout, 'getHighlighterViewPatch')
        .mockImplementation((input, highlighter) => {
          syncedHeights.push(input?.style.height ?? '')
          return getHighlighterViewPatch(input, highlighter)
        })

      try {
        // Content that wraps differently once the page around the input has settled.
        scrollHeight = 96
        await act(async () => {
          await new Promise(requestAnimationFrame)
        })
        expect(syncedHeights).toEqual([combobox.style.height])
        expect(Number.parseFloat(combobox.style.height)).toBeGreaterThanOrEqual(96)
      } finally {
        patch.mockRestore()
      }
    })

    it('skips resizing when rendering a single-line input', () => {
      render(
        <MentionsInput autoResize singleLine value="single line">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const input = screen.getByRole<InputElement>('combobox')
      expect(input.tagName).toBe('INPUT')
      expect(input.style.height).toBe('')
      expect(input.style.overflowY).toBe('')
    })

    it('adds border widths to the measured height', () => {
      const onMentionsChange = vi.fn()
      const getComputedStyleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
        borderTopWidth: '4px',
        borderBottomWidth: '6px',
      } as unknown as CSSStyleDeclaration)

      const { rerender } = render(
        <MentionsInput autoResize value="initial" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      const scrollHeight = 90
      Object.defineProperty(textarea, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })

      rerender(
        <MentionsInput
          autoResize
          value="initial content extended"
          onMentionsChange={onMentionsChange}
        >
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      expect(textarea.style.height).toBe('100px')
      expect(textarea.style.overflowY).toBe('hidden')

      getComputedStyleSpy.mockRestore()
    })

    it('clears inline sizing when autoResize is disabled', () => {
      const onMentionsChange = vi.fn()
      const { rerender } = render(
        <MentionsInput autoResize value="draft" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      const scrollHeight = 72
      Object.defineProperty(textarea, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })

      rerender(
        <MentionsInput autoResize value="draft updated" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const computed = globalThis.getComputedStyle(textarea)
      const borderTop = parseBorderWidth(computed.borderTopWidth)
      const borderBottom = parseBorderWidth(computed.borderBottomWidth)
      expect(Number.parseFloat(textarea.style.height)).toBe(scrollHeight + borderTop + borderBottom)
      expect(textarea.style.overflowY).toBe('hidden')

      rerender(
        <MentionsInput autoResize={false} value="draft updated" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      expect(textarea.style.height).toBe('')
      expect(textarea.style.overflowY).toBe('')
    })

    it('applies mobile Safari offsets in multiline mode', () => {
      const originalUA = globalThis.navigator.userAgent
      Object.defineProperty(globalThis.navigator, 'userAgent', {
        configurable: true,
        value: 'iPhone',
      })

      try {
        const { container } = render(
          <MentionsInput autoResize value="draft" onMentionsChange={() => undefined}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )

        const textarea = container.querySelector('[data-slot="input"]') as HTMLTextAreaElement
        expect(textarea.style.marginTop).toBe('1px')
        expect(textarea.style.marginLeft).toBe('-3px')
      } finally {
        Object.defineProperty(globalThis.navigator, 'userAgent', {
          configurable: true,
          value: originalUA,
        })
      }
    })
  })

  describe('custom cut/copy/paste', () => {
    const plainTextValue = "Hi First, \n\nlet's add Second to the conversation."
    const value = "Hi @[First](first), \n\nlet's add @[Second](second) to the conversation."

    it.each(['cut', 'copy'])(
      'should include the whole mention for a "%s" event when the selection starts in one.',
      (eventType) => {
        render(
          <MentionsInput value={value}>
            <Mention trigger="@[__display__](__id__)" data={data} />
          </MentionsInput>
        )

        const textarea = screen.getByRole<InputElement>('combobox')

        const selectionStart = plainTextValue.indexOf('First') + 2
        const selectionEnd = plainTextValue.length

        textarea.setSelectionRange(selectionStart, selectionEnd)
        fireEvent.select(textarea, {
          target: { selectionStart, selectionEnd },
        })

        const setData = vi.fn()

        const event = new Event(eventType, { bubbles: true })
        Object.assign(event, { clipboardData: { setData } })

        fireEvent(textarea, event)

        expect(setData).toHaveBeenCalledTimes(3)

        expect(setData).toHaveBeenNthCalledWith(
          1,
          'text/plain',
          plainTextValue.slice(selectionStart, selectionEnd)
        )
        expect(setData).toHaveBeenNthCalledWith(
          2,
          'text/react-mentions',
          "@[First](first), \n\nlet's add @[Second](second) to the conversation."
        )
        expect(setData).toHaveBeenNthCalledWith(
          3,
          'text/html',
          expect.stringContaining('data-react-mentions')
        )
      }
    )

    it.each(['cut', 'copy'])(
      'should include the whole mention for a "%s" event when the selection ends in one.',
      (eventType) => {
        render(
          <MentionsInput value={value}>
            <Mention trigger="@[__display__](__id__)" data={data} />
          </MentionsInput>
        )

        const textarea = screen.getByRole<InputElement>('combobox')

        const selectionStart = 0
        const selectionEnd = plainTextValue.indexOf('Second') + 2

        textarea.setSelectionRange(selectionStart, selectionEnd)
        fireEvent.select(textarea, {
          target: { selectionStart, selectionEnd },
        })

        const setData = vi.fn()

        const event = new Event(eventType, { bubbles: true })
        Object.assign(event, { clipboardData: { setData } })

        fireEvent(textarea, event)

        expect(setData).toHaveBeenCalledTimes(3)

        expect(setData).toHaveBeenNthCalledWith(
          1,
          'text/plain',
          plainTextValue.slice(selectionStart, selectionEnd)
        )
        expect(setData).toHaveBeenNthCalledWith(
          2,
          'text/react-mentions',
          "Hi @[First](first), \n\nlet's add @[Second](second)"
        )
        expect(setData).toHaveBeenNthCalledWith(
          3,
          'text/html',
          expect.stringContaining('data-react-mentions')
        )
      }
    )

    it.each(['cut', 'copy'])(
      'should fallback to the browsers behavior if the "%s" event does not support clipboardData',
      (eventType) => {
        // IE 11 has no clipboardData attached to the event and only supports mime type "text"
        // therefore, the new mechanism should ignore those events and let the browser handle them
        render(
          <MentionsInput value={value}>
            <Mention trigger="@[__display__](__id__)" data={data} />
          </MentionsInput>
        )

        const textarea = screen.getByRole<InputElement>('combobox')

        const selectionStart = plainTextValue.indexOf('First') + 2
        const selectionEnd = plainTextValue.length

        textarea.setSelectionRange(selectionStart, selectionEnd)
        fireEvent.select(textarea, {
          target: { selectionStart, selectionEnd },
        })

        const preventDefault = vi.fn()
        const event = new Event(eventType, { bubbles: true })
        event.preventDefault = preventDefault

        fireEvent(textarea, event)

        expect(preventDefault).not.toHaveBeenCalled()
      }
    )

    it('should remove a leading mention from the value when the text is cut.', () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value={value} onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')

      const selectionStart = plainTextValue.indexOf('First') + 2
      const selectionEnd = plainTextValue.indexOf('First') + 'First'.length + 5

      textarea.setSelectionRange(selectionStart, selectionEnd)
      fireEvent.select(textarea, {
        target: { selectionStart, selectionEnd },
      })

      const event = new Event('cut', { bubbles: true })
      Object.assign(event, { clipboardData: { setData: vi.fn() } })

      expect(onMentionsChange).not.toHaveBeenCalled()

      fireEvent(textarea, event)

      expect(onMentionsChange).toHaveBeenCalledTimes(1)

      const {
        value: newValue,
        plainTextValue: newPlainTextValue,
        cause,
        previousValue,
        removedAtomic,
      } = getLastMentionsChange(onMentionsChange)
      expect(cause.type).toBe('cut')
      expect(previousValue).toBe(value)
      expect(removedAtomic[0].id).toBe('first')
      expect(newValue).toMatchSnapshot()
      expect(newPlainTextValue).toMatchSnapshot()
    })

    it('should remove a trailing mention from the value when the text is cut.', () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value={value} onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')

      const selectionStart = plainTextValue.indexOf('First') + 'First'.length
      const selectionEnd = plainTextValue.indexOf('Second') + 2

      textarea.setSelectionRange(selectionStart, selectionEnd)
      fireEvent.select(textarea, {
        target: { selectionStart, selectionEnd },
      })

      const event = new Event('cut', { bubbles: true })
      Object.assign(event, { clipboardData: { setData: vi.fn() } })

      expect(onMentionsChange).not.toHaveBeenCalled()

      fireEvent(textarea, event)

      expect(onMentionsChange).toHaveBeenCalledTimes(1)

      const {
        value: newValue,
        plainTextValue: newPlainTextValue,
        cause,
        previousValue,
        removedAtomic,
      } = getLastMentionsChange(onMentionsChange)
      expect(cause.type).toBe('cut')
      expect(previousValue).toBe(value)
      expect(removedAtomic[0].id).toBe('second')
      expect(newValue).toMatchSnapshot()
      expect(newPlainTextValue).toMatchSnapshot()
    })

    it('should restore the caret to the start of the cut selection.', async () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput defaultValue={value} onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')

      const selectionStart = plainTextValue.indexOf('First') + 2
      const selectionEnd = plainTextValue.indexOf('First') + 'First'.length + 5

      textarea.setSelectionRange(selectionStart, selectionEnd)
      expect(textarea.selectionStart).toBe(selectionStart)
      expect(textarea.selectionEnd).toBe(selectionEnd)

      fireEvent.select(textarea, {
        target: { selectionStart, selectionEnd },
      })

      const event = new Event('cut', { bubbles: true })
      Object.assign(event, { clipboardData: { setData: vi.fn() } })

      fireEvent(textarea, event)

      await waitFor(() => {
        expect(onMentionsChange).toHaveBeenCalledTimes(1)
      })

      await waitFor(() => {
        expect(textarea.selectionStart).toBe(plainTextValue.indexOf('First'))
        expect(textarea.selectionEnd).toBe(plainTextValue.indexOf('First'))
      })
    })

    it('should read mentions markup from a paste event.', () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value={value} onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')

      const pastedText = 'Not forget about @[Third](third)!'

      const event = new Event('paste', { bubbles: true })
      Object.assign(event, {
        clipboardData: {
          getData: vi.fn((type) => (type === 'text/react-mentions' ? pastedText : '')),
        },
      })

      expect(onMentionsChange).not.toHaveBeenCalled()

      fireEvent(textarea, event)

      expect(onMentionsChange).toHaveBeenCalledTimes(1)

      const {
        value: newValue,
        plainTextValue: newPlainTextValue,
        cause,
        previousValue,
      } = getLastMentionsChange(onMentionsChange)

      expect(cause.type).toBe('paste')
      expect(previousValue).toBe(value)
      expect(newValue).toMatchSnapshot()
      expect(newPlainTextValue).toMatchSnapshot()
    })

    it('should default to the standard pasted text.', () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value={value} onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')

      const pastedText = 'Not forget about @[Third](third)!'

      const event = new Event('paste', { bubbles: true })
      Object.assign(event, {
        clipboardData: {
          getData: vi.fn((type) => (type === 'text/plain' ? pastedText : '')),
        },
      })

      expect(onMentionsChange).not.toHaveBeenCalled()

      fireEvent(textarea, event)

      expect(onMentionsChange).toHaveBeenCalledTimes(1)

      const {
        value: newValue,
        plainTextValue: newPlainTextValue,
        cause,
        previousValue,
      } = getLastMentionsChange(onMentionsChange)

      expect(cause.type).toBe('paste')
      expect(previousValue).toBe(value)
      expect(newValue).toMatchSnapshot()
      expect(newPlainTextValue).toMatchSnapshot()
    })

    it('reports atomic removals when paste replaces an existing mention.', () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value={value} onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      const selectionStart = plainTextValue.indexOf('First')
      const selectionEnd = selectionStart + 'First'.length

      textarea.setSelectionRange(selectionStart, selectionEnd)
      fireEvent.select(textarea, {
        target: { selectionStart, selectionEnd },
      })

      const event = new Event('paste', { bubbles: true })
      Object.assign(event, {
        clipboardData: {
          getData: vi.fn((type) => (type === 'text/plain' ? 'Replacement' : '')),
        },
      })

      fireEvent(textarea, event)

      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.cause.type).toBe('paste')
      expect(payload.removedAtomic[0].id).toBe('first')
    })

    it('reports atomic removals when replacement mentions would collide under colon-joined keys.', () => {
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value="@[c](a:b)" onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      textarea.setSelectionRange(0, 1)
      fireEvent.select(textarea, {
        target: { selectionStart: 0, selectionEnd: 1 },
      })

      const event = new Event('paste', { bubbles: true })
      Object.assign(event, {
        clipboardData: {
          getData: vi.fn((type) => {
            if (type === 'text/react-mentions') {
              return '@[b:c](a)'
            }

            if (type === 'text/plain') {
              return 'b:c'
            }

            return ''
          }),
        },
      })

      fireEvent(textarea, event)

      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.cause.type).toBe('paste')
      expect(payload.removedAtomic[0].id).toBe('a:b')
      expect(payload.value).toBe('@[b:c](a)')
    })

    it('should remove carriage returns from pasted values', () => {
      const pastedText = "Hi First, \r\n\r\nlet's add Second to the conversation."

      const event = new Event('paste', { bubbles: true })

      Object.assign(event, {
        clipboardData: {
          getData: vi.fn((type) => (type === 'text/plain' ? pastedText : '')),
        },
      })

      const onMentionsChange = vi.fn()

      render(
        <MentionsInput value="" onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      expect(onMentionsChange).not.toHaveBeenCalled()

      const textarea = screen.getByRole<InputElement>('combobox')

      fireEvent(textarea, event)

      const {
        value: newValue,
        plainTextValue: newPlainTextValue,
        cause,
        previousValue,
      } = getLastMentionsChange(onMentionsChange)

      expect(cause.type).toBe('paste')
      expect(previousValue).toBe('')
      expect(newValue).toEqual("Hi First, \n\nlet's add Second to the conversation.")

      expect(newPlainTextValue).toEqual("Hi First, \n\nlet's add Second to the conversation.")
    })

    it('should fallback to the browsers behaviour if the "paste" event does not support clipboardData', () => {
      // IE 11 has no clipboardData attached to the event and only supports mime type "text"
      // therefore, the new mechanism should ignore those events and let the browser handle them
      render(
        <MentionsInput value={value}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')

      const selectionStart = plainTextValue.indexOf('First') + 2
      const selectionEnd = plainTextValue.length

      textarea.setSelectionRange(selectionStart, selectionEnd)
      fireEvent.select(textarea, {
        target: { selectionStart, selectionEnd },
      })

      const preventDefault = vi.fn()
      const event = new Event('paste', { bubbles: true })
      event.preventDefault = preventDefault

      fireEvent(textarea, event)

      expect(preventDefault).not.toHaveBeenCalled()
    })
  })

  describe('insertText', () => {
    it('inserts plain text at the current caret position', async () => {
      const ref = React.createRef<MentionsInputHandle>()

      function ControlledMentionsInput() {
        const [value, setValue] = React.useState('Hello world')

        return (
          <MentionsInput
            ref={ref}
            value={value}
            onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }

      render(<ControlledMentionsInput />)

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      textarea.setSelectionRange('Hello'.length, 'Hello'.length)

      act(() => {
        ref.current?.insertText(', typed')
      })

      await waitFor(() => {
        expect(textarea).toHaveValue('Hello, typed world')
        expect(textarea.selectionStart).toBe('Hello, typed'.length)
        expect(textarea.selectionEnd).toBe('Hello, typed'.length)
      })
    })

    it('replaces the current selection', async () => {
      const ref = React.createRef<MentionsInputHandle>()

      function ControlledMentionsInput() {
        const [value, setValue] = React.useState('Hello world')

        return (
          <MentionsInput
            ref={ref}
            value={value}
            onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }

      render(<ControlledMentionsInput />)

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      const selectionStart = 'Hello '.length
      const selectionEnd = 'Hello world'.length
      textarea.setSelectionRange(selectionStart, selectionEnd)

      act(() => {
        ref.current?.insertText('there')
      })

      await waitFor(() => {
        expect(textarea).toHaveValue('Hello there')
        expect(textarea.selectionStart).toBe('Hello there'.length)
        expect(textarea.selectionEnd).toBe('Hello there'.length)
      })
    })

    it('reports atomic removals when inserted text replaces a mention', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const onMentionsChange = vi.fn()

      render(
        <MentionsInput ref={ref} value="Hello @[First](first)" onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      const selectionStart = 'Hello '.length
      const selectionEnd = 'Hello First'.length
      textarea.setSelectionRange(selectionStart, selectionEnd)

      act(() => {
        ref.current?.insertText('replacement')
      })

      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.cause.type).toBe('insert-text')
      expect(payload.removedAtomic[0].id).toBe('first')
      expect(payload.value).toBe('Hello replacement')
    })

    it('emits insert-text changes, refreshes suggestions, and supports typed refs', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const onMentionsChange = vi.fn()

      function ControlledMentionsInput() {
        const [value, setValue] = React.useState('Hello')

        return (
          <MentionsInput
            ref={ref}
            value={value}
            onMentionsChange={(change) => {
              onMentionsChange(change)
              setValue(change.value)
            }}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }

      render(<ControlledMentionsInput />)

      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      textarea.setSelectionRange('Hello'.length, 'Hello'.length)

      await act(async () => {
        ref.current?.insertText(' @')
      })

      await waitFor(() => {
        expect(onMentionsChange).toHaveBeenCalled()
      })

      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.cause.type).toBe('insert-text')
      expect(payload.value).toBe('Hello @')
      expect(payload.plainTextValue).toBe('Hello @')

      await waitFor(() => {
        expect(textarea).toHaveValue('Hello @')
      })

      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(data.length)
      })
    })
  })

  describe('mention selection change', () => {
    const mentionMarkup = '@[First](first)'
    const mentionDisplay = 'First'
    const defaultValue = `${mentionMarkup} remainder`

    const renderMentionsInput = (
      props: Partial<React.ComponentProps<typeof MentionsInput>> = {},
      value: string = defaultValue
    ) => {
      const utils = render(
        <MentionsInput value={value} {...props}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      return { textarea, ...utils }
    }

    it('reports inside and boundary for caret placements within a mention', async () => {
      const onMentionSelectionChange = vi.fn()
      const { textarea } = renderMentionsInput({ onMentionSelectionChange })

      const expectedPlainTextValue = `${mentionDisplay} remainder`
      const expectedIdValue = `${data[0].id} remainder`

      onMentionSelectionChange.mockClear()
      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      let selections = onMentionSelectionChange.mock.calls[0][0] as Array<Record<string, unknown>>
      const firstContext = onMentionSelectionChange.mock.calls[0][1] as Record<string, unknown>
      expect(selections).toHaveLength(1)
      expect(selections[0]).toMatchObject({
        id: 'first',
        selection: 'inside',
        plain: { start: 0, end: mentionDisplay.length },
      })
      expect(firstContext).toMatchObject({
        value: defaultValue,
        plainTextValue: expectedPlainTextValue,
        idValue: expectedIdValue,
      })

      onMentionSelectionChange.mockClear()
      textarea.setSelectionRange(0, 0)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      selections = onMentionSelectionChange.mock.calls[0][0] as Array<Record<string, unknown>>
      const secondContext = onMentionSelectionChange.mock.calls[0][1] as Record<string, unknown>
      expect(selections).toHaveLength(1)
      expect(selections[0]).toMatchObject({
        selection: 'boundary',
      })
      expect(secondContext).toMatchObject({
        value: defaultValue,
        plainTextValue: expectedPlainTextValue,
        idValue: expectedIdValue,
      })

      onMentionSelectionChange.mockClear()
      const mentionEnd = mentionDisplay.length
      textarea.setSelectionRange(mentionEnd, mentionEnd)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      selections = onMentionSelectionChange.mock.calls[0][0] as Array<Record<string, unknown>>
      const thirdContext = onMentionSelectionChange.mock.calls[0][1] as Record<string, unknown>
      expect(selections).toHaveLength(1)
      expect(selections[0]).toMatchObject({
        selection: 'boundary',
        plain: { end: mentionEnd },
      })
      expect(thirdContext).toMatchObject({
        value: defaultValue,
        plainTextValue: expectedPlainTextValue,
        idValue: expectedIdValue,
      })
    })

    it('classifies range selections as partial and full', async () => {
      const onMentionSelectionChange = vi.fn()
      const { textarea } = renderMentionsInput({ onMentionSelectionChange })
      const expectedIdValue = `${data[0].id} remainder`

      onMentionSelectionChange.mockClear()
      textarea.setSelectionRange(1, mentionDisplay.length - 1)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      let selections = onMentionSelectionChange.mock.calls[0][0] as Array<Record<string, unknown>>
      const partialContext = onMentionSelectionChange.mock.calls[0][1] as Record<string, unknown>
      expect(selections).toHaveLength(1)
      expect(selections[0]).toMatchObject({
        selection: 'partial',
      })
      expect(partialContext).toMatchObject({
        idValue: expectedIdValue,
      })

      onMentionSelectionChange.mockClear()
      textarea.setSelectionRange(0, mentionDisplay.length)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      selections = onMentionSelectionChange.mock.calls[0][0] as Array<Record<string, unknown>>
      const fullContext = onMentionSelectionChange.mock.calls[0][1] as Record<string, unknown>
      expect(selections).toHaveLength(1)
      expect(selections[0]).toMatchObject({
        selection: 'full',
      })
      expect(fullContext).toMatchObject({
        idValue: expectedIdValue,
      })
    })

    it('updates highlighted mentions with selection attributes', async () => {
      const { textarea, container } = renderMentionsInput()
      const mentionEnd = mentionDisplay.length

      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      await waitFor(() => {
        const highlighted = container.querySelector(
          '[data-slot="highlighter"] [data-mention-selection]'
        )
        expect(highlighted).not.toBeNull()
        expect(highlighted).toHaveAttribute('data-mention-selection', 'inside')
      })

      textarea.setSelectionRange(mentionEnd + 1, mentionEnd + 1)
      fireEvent.select(textarea)

      await waitFor(() => {
        const highlighted = container.querySelector(
          '[data-slot="highlighter"] [data-mention-selection]'
        )
        expect(highlighted).toBeNull()
      })

      textarea.setSelectionRange(mentionEnd, mentionEnd)
      fireEvent.select(textarea)

      await waitFor(() => {
        const highlighted = container.querySelector(
          '[data-slot="highlighter"] [data-mention-selection]'
        )
        expect(highlighted).not.toBeNull()
        expect(highlighted).toHaveAttribute('data-mention-selection', 'boundary')
      })
    })

    it('keeps the highlighter selection map in sync with the latest value', async () => {
      const initialValue = '@[First](first) @[Second](second)'
      const updatedValue =
        '@[First](first) akjsakshkadjkahsdkahsdkhajakhsdkhajhsdkahand @[Second](second)'

      const { container, rerender } = render(
        <MentionsInput value={initialValue}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)

      const moveCaretInside = async (label: string) => {
        const displayIndex = textarea.value.indexOf(label)
        expect(displayIndex).toBeGreaterThanOrEqual(0)
        const caretIndex = displayIndex + Math.min(2, label.length - 1)
        textarea.setSelectionRange(caretIndex, caretIndex)
        fireEvent.select(textarea)
        await waitFor(() => {
          const highlighted = container.querySelector(
            '[data-slot="highlighter"] [data-mention-selection]'
          )
          expect(highlighted).not.toBeNull()
          expect(highlighted).toHaveTextContent(label)
        })
      }

      await moveCaretInside('Second')

      rerender(
        <MentionsInput value={updatedValue}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      await moveCaretInside('Second')
    })

    it('refreshes cached mentions when the value prop changes', async () => {
      const onMentionSelectionChange = vi.fn()
      const initialValue = '@[First](first) remainder'
      const updatedValue = '@[Second](second) remainder'

      const { rerender } = render(
        <MentionsInput value={initialValue} onMentionSelectionChange={onMentionSelectionChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)

      const initialIndex = textarea.value.indexOf('First') + 1
      expect(initialIndex).toBeGreaterThan(0)
      textarea.setSelectionRange(initialIndex, initialIndex)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalled())
      const firstSelection = onMentionSelectionChange.mock.calls.at(-1)?.[0]
      expect(firstSelection?.[0]?.display).toBe('First')

      onMentionSelectionChange.mockClear()
      rerender(
        <MentionsInput value={updatedValue} onMentionSelectionChange={onMentionSelectionChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const updatedIndex = textarea.value.indexOf('Second') + 1
      expect(updatedIndex).toBeGreaterThan(0)
      textarea.setSelectionRange(updatedIndex, updatedIndex)
      // React deduplicates select at the same offset across controlled writes.
      fireEvent(document, new Event('selectionchange'))

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalled())
      const secondSelection = onMentionSelectionChange.mock.calls.at(-1)?.[0]
      expect(secondSelection?.[0]?.display).toBe('Second')
    })

    it('reuses cached mentions for caret-only updates', async () => {
      const getMentionsAndPlainTextSpy = vi.spyOn(documentEngine, 'parse')
      try {
        const onMentionSelectionChange = vi.fn()
        const { textarea } = renderMentionsInput({
          onMentionSelectionChange,
        })

        await waitFor(() => expect(getMentionsAndPlainTextSpy).toHaveBeenCalled())
        getMentionsAndPlainTextSpy.mockClear()
        onMentionSelectionChange.mockClear()

        textarea.setSelectionRange(2, 2)
        fireEvent.select(textarea)

        await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
        expect(getMentionsAndPlainTextSpy).not.toHaveBeenCalled()
      } finally {
        getMentionsAndPlainTextSpy.mockRestore()
      }
    })

    it('does not reparse stable mention children on selection-only updates', async () => {
      const collectMentionElementsSpy = vi.spyOn(
        readConfigFromChildrenModule,
        'collectMentionElements'
      )

      try {
        const stableChildren = [<Mention key="mention" trigger="@" data={data} />]

        render(<MentionsInput value="@a">{stableChildren}</MentionsInput>)

        const textarea = screen.getByRole<InputElement>('combobox')
        fireEvent.focus(textarea)

        await waitFor(() => {
          expect(collectMentionElementsSpy).toHaveBeenCalled()
        })

        collectMentionElementsSpy.mockClear()

        act(() => {
          textarea.setSelectionRange(1, 1)
          fireEvent.select(textarea)
        })

        expect(collectMentionElementsSpy).not.toHaveBeenCalled()
      } finally {
        collectMentionElementsSpy.mockRestore()
      }
    })

    it('recomputes mention selection state when the mention config changes without moving the caret', async () => {
      const onMentionSelectionChange = vi.fn()
      const initialValue = '@[First](first) and more text'
      const { rerender } = render(
        <MentionsInput value={initialValue} onMentionSelectionChange={onMentionSelectionChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalled())
      expect(onMentionSelectionChange.mock.calls.at(-1)?.[0]).toHaveLength(1)

      onMentionSelectionChange.mockClear()

      rerender(
        <MentionsInput value={initialValue} onMentionSelectionChange={onMentionSelectionChange}>
          <Mention trigger="#" data={data} />
        </MentionsInput>
      )

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      expect(onMentionSelectionChange.mock.calls[0][0]).toHaveLength(0)
    })

    it('clears cached mentions when the mention config changes', async () => {
      const getMentionsAndPlainTextSpy = vi.spyOn(documentEngine, 'parse')
      try {
        const onMentionSelectionChange = vi.fn()
        const initialValue = '@[First](first) and more text'
        const { rerender } = render(
          <MentionsInput value={initialValue} onMentionSelectionChange={onMentionSelectionChange}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )

        const textarea = screen.getByRole<InputElement>('combobox')
        fireEvent.focus(textarea)
        textarea.setSelectionRange(2, 2)
        fireEvent.select(textarea)

        await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalled())

        getMentionsAndPlainTextSpy.mockClear()
        onMentionSelectionChange.mockClear()

        rerender(
          <MentionsInput value={initialValue} onMentionSelectionChange={onMentionSelectionChange}>
            <Mention trigger="#" data={data} />
          </MentionsInput>
        )

        textarea.setSelectionRange(2, 2)
        fireEvent.select(textarea)

        await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
        expect(onMentionSelectionChange.mock.calls[0][0]).toHaveLength(0)
        expect(getMentionsAndPlainTextSpy).toHaveBeenCalled()
      } finally {
        getMentionsAndPlainTextSpy.mockRestore()
      }
    })

    it('merges async suggestion results from multiple matching children', async () => {
      interface DeferredResult {
        resolve: (value: Array<{ id: string; display: string }>) => void
      }

      const requests = new Map<string, DeferredResult>()
      const firstAsyncData = vi.fn(
        () =>
          new Promise<Array<{ id: string; display: string }>>((resolve) => {
            requests.set('first', { resolve })
          })
      )
      const secondAsyncData = vi.fn(
        () =>
          new Promise<Array<{ id: string; display: string }>>((resolve) => {
            requests.set('second', { resolve })
          })
      )

      render(
        <MentionsInput value="@a">
          <Mention
            definition={{ kind: 'mention-1', serializer: mentionSerializer1 }}
            trigger={/(@([a-z]*))$/}
            data={firstAsyncData}
          />
          <Mention
            definition={{ kind: 'mention-2', serializer: mentionSerializer2 }}
            trigger={/(@([\da-z]*))$/}
            data={secondAsyncData}
          />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      await waitFor(() => {
        expect(firstAsyncData).toHaveBeenCalledWith(
          'a',
          expect.objectContaining({ signal: expect.any(Object) })
        )
        expect(secondAsyncData).toHaveBeenCalledWith(
          'a',
          expect.objectContaining({ signal: expect.any(Object) })
        )
      })

      await act(async () => {
        requests.get('first')?.resolve([{ id: 'alpha', display: 'Alpha' }])
        requests.get('second')?.resolve([{ id: 'beta', display: 'Beta' }])
        await Promise.resolve()
        await Promise.resolve()
      })

      await waitFor(() => {
        expect(screen.getByText('Alpha')).toBeInTheDocument()
        expect(screen.getByText('Beta')).toBeInTheDocument()
      })
    })

    it('preserves successful async suggestions when a sibling query rejects', async () => {
      interface DeferredResult {
        resolve: (value: Array<{ id: string; display: string }>) => void
        reject: (reason?: unknown) => void
      }

      const requests = new Map<string, DeferredResult>()
      const firstAsyncData = vi.fn(
        () =>
          new Promise<Array<{ id: string; display: string }>>((resolve, reject) => {
            requests.set('first', { resolve, reject })
          })
      )
      const secondAsyncData = vi.fn(
        () =>
          new Promise<Array<{ id: string; display: string }>>((resolve, reject) => {
            requests.set('second', { resolve, reject })
          })
      )

      render(
        <MentionsInput value="@a">
          <Mention
            definition={{ kind: 'mention-1', serializer: mentionSerializer1 }}
            trigger={/(@([a-z]*))$/}
            data={firstAsyncData}
          />
          <Mention
            definition={{ kind: 'mention-2', serializer: mentionSerializer2 }}
            trigger={/(@([\da-z]*))$/}
            data={secondAsyncData}
          />
        </MentionsInput>
      )

      const textarea = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textarea)
      textarea.setSelectionRange(2, 2)
      fireEvent.select(textarea)

      await waitFor(() => {
        expect(firstAsyncData).toHaveBeenCalledWith(
          'a',
          expect.objectContaining({ signal: expect.any(Object) })
        )
        expect(secondAsyncData).toHaveBeenCalledWith(
          'a',
          expect.objectContaining({ signal: expect.any(Object) })
        )
      })

      await act(async () => {
        requests.get('first')?.resolve([{ id: 'alpha', display: 'Alpha' }])
        requests.get('second')?.reject(new Error('load failed'))
        await Promise.resolve()
        await Promise.resolve()
      })

      await waitFor(() => {
        expect(screen.getByText('Alpha')).toBeInTheDocument()
      })
      expect(screen.queryByText('Unable to load suggestions')).not.toBeInTheDocument()
    })

    it('returns multiple selections when a range overlaps several mentions', async () => {
      const onMentionSelectionChange = vi.fn()
      const valueWithTwoMentions = '@[First](first) and @[Second](second) together'
      const { textarea } = renderMentionsInput({ onMentionSelectionChange }, valueWithTwoMentions)

      textarea.setSelectionRange(0, valueWithTwoMentions.indexOf('Second') + 2)
      fireEvent.select(textarea)

      await waitFor(() => expect(onMentionSelectionChange).toHaveBeenCalledTimes(1))
      const selections = onMentionSelectionChange.mock.calls[0][0] as Array<Record<string, unknown>>
      const context = onMentionSelectionChange.mock.calls[0][1] as Record<string, unknown>
      expect(selections).toHaveLength(2)
      expect(selections[0]).toMatchObject({ id: 'first' })
      expect(selections[1]).toMatchObject({ id: 'second' })
      expect(context).toMatchObject({
        idValue: 'first and second together',
      })
    })
  })

  describe('inline autocomplete', () => {
    const inlineData = [
      { id: 'alice', display: 'Alice' },
      { id: 'alistair', display: 'Alistair' },
    ]
    const inlineValue = '@ali'

    const renderInlineMentionsInput = (
      props: Partial<React.ComponentProps<typeof MentionsInput>> = {},
      valueOverride?: string
    ) => {
      const initialValue = valueOverride ?? inlineValue

      function Wrapper() {
        const [value, setValue] = React.useState(initialValue)

        return (
          <MentionsInput
            value={value}
            onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
            suggestionsDisplay="inline"
            {...props}
          >
            <Mention trigger="@" data={inlineData} />
          </MentionsInput>
        )
      }

      render(<Wrapper />)
      const textbox = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(textbox)
      textbox.setSelectionRange(initialValue.length, initialValue.length)
      fireEvent.select(textbox)
      return textbox
    }

    it('shows a hint with remaining characters and no overlay', async () => {
      const combobox = renderInlineMentionsInput()

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      expect(combobox).toHaveAttribute('role', 'combobox')
      expect(combobox).toHaveAttribute('aria-autocomplete', 'inline')
      expect(combobox).toHaveAttribute('aria-expanded', 'false')

      const liveRegion = screen.getByRole('status')
      expect(liveRegion).toHaveAttribute('aria-live', 'polite')
      expect(liveRegion).toHaveTextContent('Alice')

      const describedBy = combobox.getAttribute('aria-describedby')
      expect(describedBy).toBeTruthy()
      expect(describedBy).toContain(liveRegion.id)

      expect(screen.queryByRole('listbox')).toBeNull()
    })

    it('cycles to the next suggestion when pressing escape', async () => {
      const textbox = renderInlineMentionsInput()

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      fireEvent.keyDown(textbox, { key: 'Escape', keyCode: 27 })

      await waitFor(() => {
        expect(screen.getByText('stair')).toBeInTheDocument()
      })
    })

    it('announces when no inline suggestions are available', async () => {
      const combobox = renderInlineMentionsInput({}, '@zz')

      // Once the search has answered. Until then the region says that it is loading.
      await waitFor(() => {
        const liveRegion = screen.getByRole('status')
        expect(liveRegion).toHaveTextContent('No suggestions found')
      })

      expect(combobox).not.toHaveAttribute('aria-describedby')
    })

    it.each([
      ['a match', inlineData, 'Alice'],
      ['no match', [], 'No suggestions found'],
    ])(
      'says that suggestions are loading until a request answers with %s',
      async (_, answer, announced) => {
        let resolve: (items: typeof inlineData) => void = () => undefined
        const provider = () =>
          new Promise<typeof inlineData>((done) => {
            resolve = done
          })
        render(
          <MentionsInput defaultValue="@ali" suggestionsDisplay="inline">
            <Mention trigger="@" data={provider} />
          </MentionsInput>
        )
        const combobox = screen.getByRole<InputElement>('combobox')
        fireEvent.focus(combobox)
        combobox.setSelectionRange(4, 4)
        fireEvent.select(combobox)

        await waitFor(() => {
          expect(screen.getByRole('status')).toHaveTextContent('Loading suggestions')
        })
        expect(screen.queryByRole('listbox')).toBeNull()

        await act(async () => {
          resolve(answer)
        })
        await waitFor(() => {
          expect(screen.getByRole('status')).toHaveTextContent(announced)
        })
      }
    )

    it('passes inline keydown through when no inline suggestion is available', async () => {
      const onKeyDown = vi.fn()
      const combobox = renderInlineMentionsInput({ onKeyDown }, '@zz')

      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('No suggestions found')
      })

      fireEvent.keyDown(combobox, { key: 'ArrowRight', keyCode: 39 })

      expect(onKeyDown).toHaveBeenCalledTimes(1)
    })

    it('keeps inline completion visible while the next async query loads.', async () => {
      interface DeferredResult {
        resolve: (value: Array<{ id: string; display: string }>) => void
      }

      const requests = new Map<string, DeferredResult>()
      const asyncData = vi.fn(
        (query: string) =>
          new Promise<Array<{ id: string; display: string }>>((resolve) => {
            requests.set(query, { resolve })
          })
      )

      render(
        <MentionsInput defaultValue="@a" suggestionsDisplay="inline">
          <Mention trigger="@" data={asyncData} />
        </MentionsInput>
      )

      const combobox = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(combobox)
      combobox.setSelectionRange(2, 2)
      fireEvent.select(combobox)

      await waitFor(() => {
        expect(asyncData).toHaveBeenCalledWith(
          'a',
          expect.objectContaining({ signal: expect.any(Object) })
        )
      })

      requests.get('a')?.resolve([{ id: 'alpha', display: 'Alpha' }])

      await waitFor(() => {
        expect(screen.getByText('lpha')).toBeInTheDocument()
      })

      fireEvent.change(combobox, { target: { value: '@al', selectionStart: 3, selectionEnd: 3 } })
      combobox.setSelectionRange(3, 3)
      fireEvent.select(combobox)

      await waitFor(() => {
        expect(asyncData).toHaveBeenCalledWith(
          'al',
          expect.objectContaining({ signal: expect.any(Object) })
        )
      })

      expect(screen.getByText('pha')).toBeInTheDocument()
      expect(screen.queryByText('lpha')).not.toBeInTheDocument()

      requests.get('al')?.resolve([{ id: 'alfred', display: 'Alfred' }])

      await waitFor(() => {
        expect(screen.getByText('fred')).toBeInTheDocument()
      })

      expect(screen.queryByText('pha')).not.toBeInTheDocument()
    })

    it('can accept the inline suggestion with Tab', async () => {
      const onMentionsChange = vi.fn()
      const textbox = renderInlineMentionsInput({ onMentionsChange })

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      fireEvent.keyDown(textbox, { key: 'Tab', keyCode: 9 })

      await waitFor(() => {
        expect(onMentionsChange).toHaveBeenCalled()
      })

      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.value).toBe('@[Alice](alice)')
      expect(payload.plainTextValue).toBe('Alice')
      expect(payload.idValue).toBe('alice')
      expect(payload.mentions).toHaveLength(1)
      expect(payload.mentions[0]).toMatchObject({ id: 'alice' })
      expect(payload.cause).toMatchObject({ type: 'pick', choice: { id: 'alice' } })
      expect(payload.cause.type).toBe('pick')
    })

    it('passes Shift+Tab through instead of accepting the inline suggestion', async () => {
      const onKeyDown = vi.fn()
      const onMentionsChange = vi.fn()
      const textbox = renderInlineMentionsInput({ onKeyDown, onMentionsChange })

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      fireEvent.keyDown(textbox, { key: 'Tab', keyCode: 9, shiftKey: true })

      expect(onKeyDown).toHaveBeenCalledTimes(1)
      expect(onMentionsChange).not.toHaveBeenCalled()
      expect(textbox).toHaveValue('@ali')
    })

    it('passes default inline keys through while an inline suggestion is available', async () => {
      const onKeyDown = vi.fn()
      const textbox = renderInlineMentionsInput({ onKeyDown })

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      fireEvent.keyDown(textbox, { key: 'a', keyCode: 65 })

      expect(onKeyDown).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['Enter', 13],
      ['ArrowRight', 39],
    ])('can accept the inline suggestion with %s', async (key, keyCode) => {
      const onMentionsChange = vi.fn()
      const textbox = renderInlineMentionsInput({ onMentionsChange })

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      fireEvent.keyDown(textbox, { key, keyCode })

      await waitFor(() => {
        expect(onMentionsChange).toHaveBeenCalled()
      })

      const payload = getLastMentionsChange(onMentionsChange)
      expect(payload.value).toBe('@[Alice](alice)')
      expect(payload.cause.type).toBe('pick')
    })

    it('renders stable SSR markup for inline autocomplete without generated ids.', () => {
      const firstRender = renderToString(
        <MentionsInput value="@ali" suggestionsDisplay="inline">
          <Mention trigger="@" data={inlineData} />
        </MentionsInput>
      )
      const secondRender = renderToString(
        <MentionsInput value="@ali" suggestionsDisplay="inline">
          <Mention trigger="@" data={inlineData} />
        </MentionsInput>
      )

      expect(firstRender).toBe(secondRender)
    })
  })

  describe('concurrent rendering', () => {
    const concurrentData = [
      { id: 'alpha', display: 'Alpha' },
      { id: 'beta', display: 'Beta' },
    ]

    function OverlayTransitionWrapper() {
      const [value, setValue] = React.useState('@')
      const [, startTransition] = React.useTransition()

      return (
        <MentionsInput
          value={value}
          onMentionsChange={({ value: nextValue }) => {
            startTransition(() => {
              setValue(nextValue)
            })
          }}
        >
          <Mention trigger="@" data={concurrentData} />
        </MentionsInput>
      )
    }

    it('keeps suggestions available while value updates inside startTransition', async () => {
      render(<OverlayTransitionWrapper />)

      const combobox = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(combobox)
      combobox.setSelectionRange(1, 1)
      fireEvent.select(combobox)

      await waitFor(() => {
        const options = screen.getAllByRole('option', { hidden: true })
        expect(options).toHaveLength(concurrentData.length)
      })

      fireEvent.keyDown(combobox, { key: 'Enter', keyCode: 13 })

      await waitFor(() => {
        expect(combobox).toHaveValue('Alpha')
      })
      expect(screen.queryByRole('listbox')).toBeNull()
    })

    const inlineConcurrentData = [
      { id: 'alice', display: 'Alice' },
      { id: 'alistair', display: 'Alistair' },
    ]

    function InlineTransitionWrapper() {
      const [value, setValue] = React.useState('@ali')
      const [, startTransition] = React.useTransition()

      return (
        <MentionsInput
          value={value}
          suggestionsDisplay="inline"
          onMentionsChange={({ value: nextValue }) => {
            startTransition(() => {
              setValue(nextValue)
            })
          }}
        >
          <Mention trigger="@" data={inlineConcurrentData} />
        </MentionsInput>
      )
    }

    it('updates inline completion through transitions', async () => {
      render(<InlineTransitionWrapper />)

      const combobox = screen.getByRole<InputElement>('combobox')
      fireEvent.focus(combobox)
      combobox.setSelectionRange(4, 4)
      fireEvent.select(combobox)

      await waitFor(() => {
        expect(screen.getByText('ce')).toBeInTheDocument()
      })

      fireEvent.keyDown(combobox, { key: 'Tab', keyCode: 9 })

      await waitFor(() => {
        expect(combobox).toHaveValue('Alice')
      })

      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('No inline suggestions available')
      })
    })
  })

  it('forwards native change events to the consumer.', () => {
    const onChange = vi.fn()

    render(
      <MentionsInput value="" onChange={onChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.change(textarea, { target: { value: 'hello world' } })

    expect(onChange).toHaveBeenCalled()
    const [event] = onChange.mock.calls[0]
    expect(event.target).toBe(textarea)
  })

  it('invokes both onMentionBlur and onBlur when focus leaves naturally.', () => {
    const onMentionBlur = vi.fn()
    const onBlur = vi.fn()

    render(
      <MentionsInput value="" onMentionBlur={onMentionBlur} onBlur={onBlur}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    fireEvent.blur(textarea)

    expect(onMentionBlur).toHaveBeenCalled()
    const [event, clickedSuggestion] = onMentionBlur.mock.calls[0]
    expect(clickedSuggestion).toBe(false)
    expect(onBlur).toHaveBeenCalledWith(event)
  })

  it('flags suggestion clicks via onMentionBlur.', async () => {
    const onMentionBlur = vi.fn()

    render(
      <MentionsInput value="@" onMentionBlur={onMentionBlur}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    const textarea = screen.getByRole<InputElement>('combobox')
    fireEvent.focus(textarea)
    textarea.setSelectionRange(1, 1)
    fireEvent.select(textarea)

    await waitFor(() => {
      const suggestions = screen.getAllByRole('option', { hidden: true })
      expect(suggestions.length).toBeGreaterThan(0)
    })

    const listbox = screen.getByRole('listbox', { hidden: true })
    fireEvent.mouseDown(listbox)
    fireEvent.blur(textarea)

    await waitFor(() => {
      expect(onMentionBlur).toHaveBeenCalled()
    })

    const [, clickedSuggestion] = onMentionBlur.mock.calls[0]
    expect(clickedSuggestion).toBe(true)
  })

  it('copies the input typography again when its class changes at the same size', () => {
    // jsdom has no ResizeObserver, so only the class check can notice this change.
    const style = document.createElement('style')
    style.textContent = '.tight { letter-spacing: 1px; } .loose { letter-spacing: 3px; }'
    document.head.append(style)
    const mention = <Mention trigger="@" data={data} />
    const Fixture = ({ inputClassName }: { inputClassName: string }) => (
      <MentionsInput value="hi" classNames={{ input: inputClassName }}>
        {mention}
      </MentionsInput>
    )

    try {
      const { container, rerender } = render(<Fixture inputClassName="tight" />)
      const highlighter = container.querySelector<HTMLElement>('[data-slot="highlighter"]')

      expect(highlighter?.style.letterSpacing).toBe('1px')

      rerender(<Fixture inputClassName="loose" />)

      expect(highlighter?.style.letterSpacing).toBe('3px')
    } finally {
      style.remove()
    }
  })

  describe('internal behaviors', () => {
    const MentionsInput = MentionsInputInternalsHarness

    it('keeps keydown and select handlers optional.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const event = {
        key: 'x',
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      }

      expect(() => {
        act(() => {
          instance.handleKeyDown(event)
          instance.selectFocused()
        })
      }).not.toThrow()

      unmount()
    })

    it('updates scroll flags when handling document scroll.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      instance.suggestionsElement = document.createElement('div')
      mountCaret(instance.highlighterElement)
      act(() => {
        instance.setState({
          selectionStart: 0,
          selectionEnd: 0,
        })
      })
      const updateSpy = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
      const raf = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          cb(0)
          return 1
        })

      act(() => {
        instance.handleDocumentScroll()
      })

      expect(updateSpy).toHaveBeenCalled()

      raf.mockRestore()
      updateSpy.mockRestore()
      unmount()
    })

    it('skips document scroll sync for inline autocomplete when there is no active selection.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="@a" suggestionsDisplay="inline">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const requestViewSyncSpy = vi
        .spyOn(instance, 'requestViewSync')
        .mockImplementation(() => undefined)

      act(() => {
        instance.handleDocumentScroll()
      })

      expect(requestViewSyncSpy).not.toHaveBeenCalled()

      requestViewSyncSpy.mockRestore()
      unmount()
    })

    it('falls back to immediate document scroll sync when requestAnimationFrame is unavailable.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      instance.suggestionsElement = document.createElement('div')
      mountCaret(instance.highlighterElement)
      act(() => {
        instance.setState({
          selectionStart: 0,
          selectionEnd: 0,
        })
      })
      const updateSpy = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
      const originalRAF = globalThis.requestAnimationFrame

      delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame

      try {
        act(() => {
          instance.handleDocumentScroll()
        })

        expect(updateSpy).toHaveBeenCalled()
      } finally {
        if (originalRAF === undefined) {
          delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame
        } else {
          ;(
            globalThis as typeof globalThis & {
              requestAnimationFrame?: typeof globalThis.requestAnimationFrame
            }
          ).requestAnimationFrame = originalRAF
        }

        updateSpy.mockRestore()
        unmount()
      }
    })

    it('tracks composition state transitions.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any

      act(() => {
        instance.handleCompositionStart()
      })
      expect(instance._isComposing).toBe(true)

      act(() => {
        instance.handleCompositionEnd()
      })
      expect(instance._isComposing).toBe(false)

      unmount()
    })

    it('ignores insertions without a mounted input.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const onMentionsChange = vi.fn()
      const { unmount } = render(
        <MentionsInput ref={ref} value="Hello" onMentionsChange={onMentionsChange}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any

      act(() => {
        instance.setState({ selectionStart: 5, selectionEnd: 5 })
      })

      act(() => {
        instance.inputElement = null
        instance.insertText('!')
      })
      expect(onMentionsChange).not.toHaveBeenCalled()
      unmount()
    })

    it('uses fallback clipboard selection bounds when DOM selection fields are null.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="Hello">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const setData = vi.fn()

      instance.inputElement = {
        value: 'Hello',
        selectionStart: null,
        selectionEnd: null,
      }

      act(() => {
        instance.saveSelectionToClipboard({
          clipboardData: { setData },
        })
      })

      expect(setData).not.toHaveBeenCalled()

      unmount()
    })

    it('preserves composing diacritics on controlled reconciliation', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const onMentionsChange = vi.fn()

      function ControlledInput() {
        const [value, setValue] = React.useState('Cafe')

        return (
          <MentionsInput
            ref={ref}
            value={value}
            onMentionsChange={(change) => {
              setValue(change.value)
              onMentionsChange(change)
            }}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }

      const { unmount } = render(<ControlledInput />)

      try {
        await waitFor(() => {
          expect(ref.current).not.toBeNull()
        })

        const instance = ref.current as unknown as any
        const combobox = screen.getByRole<InputElement>('combobox')
        if (!(combobox instanceof HTMLTextAreaElement)) {
          throw new TypeError('Expected MentionsInput combobox to render a textarea')
        }

        act(() => {
          instance.setState({ selectionStart: 4, selectionEnd: 4 })
        })

        combobox.value = 'Cafe\u0301'
        combobox.setSelectionRange('Cafe\u0301'.length, 'Cafe\u0301'.length)

        act(() => {
          instance.handleChange({
            target: combobox,
            currentTarget: combobox,
            nativeEvent: {
              isComposing: true,
              data: '\u0301',
            },
          })
        })

        await waitFor(() => {
          expect(onMentionsChange).toHaveBeenCalled()
          expect(combobox).toHaveValue('Cafe\u0301')
        })

        const payload = getLastMentionsChange(onMentionsChange)
        expect(payload.value).toBe('Cafe\u0301')
        expect(payload.plainTextValue).toBe('Cafe\u0301')
        expect(payload.cause.type).toBe('input')
      } finally {
        unmount()
      }
    })

    it('restores composing selections and clears suggestions for range change results.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const onMentionsChange = vi.fn()
      function ComposingOwner() {
        const [value, setValue] = React.useState('Hello')
        return (
          <MentionsInput
            ref={ref}
            value={value}
            onMentionsChange={(change) => {
              setValue(change.value)
              onMentionsChange(change)
            }}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
        )
      }
      const { unmount } = render(<ComposingOwner />)

      try {
        const instance = ref.current as unknown as any
        const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
        act(() => textarea.focus())
        const setSelectionRangeSpy = vi.spyOn(textarea, 'setSelectionRange')

        act(() => {
          instance.setState({ selectionStart: 1, selectionEnd: 1 })
        })

        textarea.value = 'Hxllo'
        textarea.setSelectionRange(1, 2)
        act(() => {
          instance.handleChange({
            target: textarea,
            currentTarget: textarea,
            nativeEvent: {
              isComposing: true,
              data: 'x',
            },
          })
        })

        expect(instance.state.selectionEnd).toBe(2)
        expect(instance.state.selectionStart).toBe(1)
        expect(getLastMentionsChange(onMentionsChange).value).toBe('Hxllo')

        setSelectionRangeSpy.mockRestore()
      } finally {
        unmount()
      }
    })

    it('processes queued highlighter recompute requests sequentially.', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      await waitFor(() => {
        expect(ref.current).not.toBeNull()
      })

      const instance = ref.current as unknown as any

      const initialVersion = instance.state.highlighterRecomputeVersion

      act(() => {
        instance.scheduleHighlighterRecompute()
        instance.scheduleHighlighterRecompute()
      })

      await waitFor(() =>
        expect(instance.state.highlighterRecomputeVersion).toBe(initialVersion + 2)
      )

      unmount()
    })

    it('positions suggestions using computed styles.', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      await waitFor(() => {
        expect(ref.current).not.toBeNull()
      })

      const instance = ref.current as unknown as any
      const highlighter = document.createElement('div')
      const suggestions = document.createElement('div')
      const container = document.createElement('div')
      highlighter.style.fontSize = '18px'
      suggestions.style.marginLeft = '0px'
      suggestions.style.marginTop = '7px'
      Object.defineProperty(highlighter, 'getBoundingClientRect', {
        value: () => ({
          left: 4,
          top: 6,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
        }),
      })
      Object.defineProperty(suggestions, 'offsetHeight', { value: 20, configurable: true })
      document.body.append(highlighter)
      document.body.append(suggestions)
      document.body.append(container)

      instance.highlighterElement = highlighter
      instance.suggestionsElement = suggestions
      instance.containerElement = container
      highlighter.scrollLeft = 5
      highlighter.scrollTop = 3
      Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
      Object.defineProperty(container, 'offsetWidth', { value: 320, configurable: true })

      mountCaret(highlighter, 10, 12)
      instance.state.suggestionsPosition = {}

      act(() => {
        instance.updateSuggestionsPosition()
      })

      expect(instance.state.suggestionsPosition.position).toBe('fixed')
      expect(instance.state.suggestionsPosition.left).toBe(9)
      expect(instance.state.suggestionsPosition.top).toBe(8)

      highlighter.remove()
      suggestions.remove()
      container.remove()
      unmount()
    })

    it('anchors suggestions to the control edge when using anchorMode="left" outside portals.', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="" anchorMode="left" suggestionsPortalHost={null}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      await waitFor(() => {
        expect(ref.current).not.toBeNull()
      })

      const instance = ref.current as unknown as any
      const highlighter = document.createElement('div')
      const suggestions = document.createElement('div')
      const container = document.createElement('div')
      highlighter.style.fontSize = '16px'
      Object.defineProperty(highlighter, 'getBoundingClientRect', {
        value: () => ({
          left: 2,
          top: 8,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
        }),
      })
      Object.defineProperty(highlighter, 'offsetWidth', { value: 180, configurable: true })
      Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })
      Object.defineProperty(suggestions, 'offsetHeight', { value: 40, configurable: true })
      document.body.append(highlighter)
      document.body.append(suggestions)
      document.body.append(container)

      highlighter.scrollLeft = 14
      highlighter.scrollTop = 5

      instance.highlighterElement = highlighter
      instance.suggestionsElement = suggestions
      instance.containerElement = container
      mountCaret(highlighter, 32, 18)
      instance.state.suggestionsPosition = {}

      act(() => {
        instance.updateSuggestionsPosition()
      })

      expect(instance.state.suggestionsPosition.position).toBeUndefined()
      expect(instance.state.suggestionsPosition.left).toBe(0)
      expect(instance.state.suggestionsPosition.right).toBeUndefined()

      highlighter.remove()
      suggestions.remove()
      container.remove()
      unmount()
    })

    it('flushes a queued scroll sync when the animation frame resolves', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const raf = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          cb(0)
          return 1
        })

      act(() => {
        instance.requestHighlighterScrollSync()
      })

      expect(raf).toHaveBeenCalledTimes(1)
      expect(instance._pendingViewSync.syncScroll).toBe(false)

      raf.mockRestore()
      unmount()
    })

    it('coalesces repeated queued view sync requests into one frame', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 9)
      act(() => {
        instance.setState({ selectionStart: 0, selectionEnd: 0 })
      })
      raf.mockClear()

      act(() => {
        instance.requestHighlighterScrollSync()
        instance.requestViewSync({ measureSuggestions: true })
      })

      expect(instance._scrollSyncFrame).toBe(9)
      expect(raf).toHaveBeenCalledTimes(1)
      expect(instance._pendingViewSync).toMatchObject({
        syncScroll: true,
        measureSuggestions: true,
        measureInline: false,
      })

      raf.mockRestore()
      unmount()
    })

    it('ignores highlighter sync when input elements are missing', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      instance.inputElement = null
      instance.highlighterElement = null

      let didSync = true
      act(() => {
        didSync = instance.updateHighlighterScroll()
      })

      expect(didSync).toBe(false)
      unmount()
    })

    it('mirrors typographic styles from the input onto the highlighter overlay', () => {
      const styleMap: Record<string, string> = {
        'line-height': '28px',
        'letter-spacing': '0.12em',
      }

      const getComputedStyleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
        getPropertyValue: (prop: string) => styleMap[prop] ?? '',
      } as unknown as CSSStyleDeclaration)

      const { container, unmount } = render(
        <PublicMentionsInput value="styled line height">
          <Mention trigger="@" data={data} />
        </PublicMentionsInput>
      )

      const input = screen.getByRole<InputElement>('combobox')
      const highlighter = container.querySelector('[data-slot="highlighter"]') as HTMLDivElement

      expect(getComputedStyleSpy).toHaveBeenCalledWith(input)
      expect(highlighter.style.lineHeight).toBe('28px')
      expect(highlighter.style.letterSpacing).toBe('0.12em')

      getComputedStyleSpy.mockRestore()
      unmount()
    })

    it('ensures generated ids and recompute-only view sync requests when needed', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      act(() => {
        instance.setState({ generatedId: null })
      })

      const initialRecomputeVersion = instance.state.highlighterRecomputeVersion

      act(() => {
        instance.ensureGeneratedIdIfNeeded()
        instance.requestViewSync({ recomputeHighlighter: true }, { flushNow: true })
      })

      await waitFor(() => {
        expect(instance.state.generatedId).toBeTruthy()
        expect(instance.state.highlighterRecomputeVersion).toBeGreaterThan(initialRecomputeVersion)
      })

      unmount()
    })

    it('clears stale inline suggestion positions when inline autocomplete is disabled', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { rerender, unmount } = render(
        <MentionsInput ref={ref} value="@a" suggestionsDisplay="inline">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      act(() => {
        instance.setState({ inlineSuggestionPosition: { left: 1, top: 2 } })
      })

      rerender(
        <MentionsInput ref={ref} value="@a">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      let didUpdate = false
      act(() => {
        didUpdate = instance.updateInlineSuggestionPosition()
      })

      expect(didUpdate).toBe(true)
      expect(instance.state.inlineSuggestionPosition).toBeNull()
      unmount()
    })

    it('preserves selection when blur follows a suggestions mouse down.', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const onMentionBlur = vi.fn()
      const onBlur = vi.fn()
      const { unmount } = render(
        <MentionsInput ref={ref} value="@a" onBlur={onBlur} onMentionBlur={onMentionBlur}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const input = screen.getByRole<InputElement>('combobox')

      act(() => {
        instance.setState({ selectionStart: 1, selectionEnd: 1 })
        instance.handleSuggestionsMouseDown({ currentTarget: document.body })
      })
      fireEvent.blur(input)

      expect(instance.state.selectionStart).toBe(1)
      expect(instance.state.selectionEnd).toBe(1)
      expect(onMentionBlur).toHaveBeenCalledWith(expect.anything(), true)
      expect(onBlur).toHaveBeenCalled()

      unmount()
    })

    it('measures inline suggestions from current state during a view-sync flush', async () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="@a" suggestionsDisplay="inline">
          <Mention trigger="@" data={[{ id: 'alice', display: 'Alice' }]} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const control = document.createElement('div')
      const highlighter = document.createElement('div')
      const caret = document.createElement('span')

      caret.dataset.mentionsCaret = 'true'
      highlighter.style.lineHeight = '20px'
      highlighter.append(caret)
      control.append(highlighter)
      document.body.append(control)

      Object.defineProperty(control, 'getBoundingClientRect', {
        value: () => ({ left: 2, top: 3, right: 0, bottom: 0, width: 0, height: 0 }),
      })
      Object.defineProperty(caret, 'getBoundingClientRect', {
        value: () => ({ left: 12, top: 18, right: 0, bottom: 0, width: 0, height: 4 }),
      })

      const input = screen.getByRole<HTMLTextAreaElement>('combobox')
      act(() => input.focus())
      input.setSelectionRange(2, 2)
      fireEvent(document, new Event('selectionchange'))
      await waitFor(() => expect(instance.canApplyInlineSuggestion()).toBe(true))
      instance.highlighterElement = highlighter

      act(() => {
        instance.requestViewSync({ measureInline: true }, { flushNow: true })
      })

      expect(instance.state.inlineSuggestionPosition).toMatchObject({
        left: 10,
        top: 15,
      })

      control.remove()
      unmount()
    })

    it('ignores clipboard events without an input or clipboard data', () => {
      const onMentionsChange = vi.fn()
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="@[First](first)" onMentionsChange={onMentionsChange}>
          <Mention trigger="@[__display__](__id__)" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const preventDefault = vi.fn()
      const setData = vi.fn()

      act(() => {
        for (const type of ['copy', 'cut', 'paste']) {
          instance.handleClipboard({ type, preventDefault })
        }
        instance.saveSelectionToClipboard({
          clipboardData: undefined,
        })
        instance.inputElement = null
        instance.saveSelectionToClipboard({
          clipboardData: { setData },
        })
        for (const type of ['copy', 'cut', 'paste']) {
          instance.handleClipboard({
            type,
            clipboardData: { getData: () => 'text', setData },
            preventDefault,
          })
        }
      })

      expect(preventDefault).not.toHaveBeenCalled()
      expect(setData).not.toHaveBeenCalled()
      expect(onMentionsChange).not.toHaveBeenCalled()
      unmount()
    })

    it('skips selection syncing when the input is missing, inactive, or composing', () => {
      const ref = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <MentionsInput ref={ref} value="@a">
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )

      const instance = ref.current as unknown as any
      const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
      const updateMentionsQueriesSpy = vi
        .spyOn(instance, 'updateMentionsQueries')
        .mockImplementation(() => undefined)

      instance.inputElement = null
      act(() => {
        instance.syncSelectionFromInput()
      })

      instance.inputElement = textarea
      const otherInput = document.createElement('input')
      document.body.append(otherInput)
      otherInput.focus()

      act(() => {
        instance.syncSelectionFromInput('selectionchange')
      })

      textarea.focus()
      textarea.setSelectionRange(1, 1)
      instance._isComposing = true
      act(() => {
        instance.syncSelectionFromInput('selectionchange')
      })

      expect(updateMentionsQueriesSpy).not.toHaveBeenCalled()

      updateMentionsQueriesSpy.mockRestore()
      otherInput.remove()
      unmount()
    })

    it('falls back through keydown no-op paths when suggestions are unavailable', () => {
      const inlineKeyDown = vi.fn()
      const overlayKeyDown = vi.fn()
      const inlineRef = React.createRef<MentionsInputHandle>()
      const overlayRef = React.createRef<MentionsInputHandle>()
      const { unmount } = render(
        <>
          <MentionsInput
            ref={inlineRef}
            value="@a"
            suggestionsDisplay="inline"
            onKeyDown={inlineKeyDown}
          >
            <Mention trigger="@" data={data} />
          </MentionsInput>
          <MentionsInput ref={overlayRef} value="@a" onKeyDown={overlayKeyDown}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        </>
      )

      const inlineInstance = inlineRef.current as unknown as any
      const overlayInstance = overlayRef.current as unknown as any
      const inlineEvent = {
        key: 'Tab',
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      }
      const overlayEvent = {
        key: 'Enter',
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      }

      act(() => {
        inlineInstance.handleKeyDown(inlineEvent)
        overlayInstance.handleKeyDown(overlayEvent)
        overlayInstance.shiftFocus(1)
        overlayInstance.selectFocused()
      })

      expect(inlineKeyDown).toHaveBeenCalled()
      expect(overlayKeyDown).toHaveBeenCalled()
      expect(inlineEvent.preventDefault).not.toHaveBeenCalled()
      expect(overlayEvent.preventDefault).not.toHaveBeenCalled()
      unmount()
    })

    it.each(['inputElement', 'highlighterElement'] as const)(
      'does not treat a missing %s as queued scroll drift on empty-flag commits',
      async (missingRef) => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
        const ref = React.createRef<MentionsInputHandle>()
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame')
        const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame')
        const readStylesSpy = vi.spyOn(mentionsInputLayout, 'readInputStyles')
        let resolveFollowUp: ((items: typeof data) => void) | null = null
        const mentionData = vi.fn((query: string) => {
          if (query === 'f') {
            return [data[0]]
          }
          return new Promise<typeof data>((resolve) => {
            resolveFollowUp = resolve
          })
        })

        try {
          const { rerender } = render(
            <MentionsInput ref={ref} value="@f" suggestionsPlacement="below">
              <Mention trigger="@" data={mentionData} />
            </MentionsInput>
          )

          const instance = ref.current as unknown as any
          const textarea = screen.getByRole<HTMLTextAreaElement>('combobox')
          textarea.focus()
          textarea.setSelectionRange(2, 2)
          fireEvent.select(textarea)
          await screen.findByRole('option')

          rerender(
            <MentionsInput ref={ref} value="@fi" suggestionsPlacement="below">
              <Mention trigger="@" data={mentionData} />
            </MentionsInput>
          )
          textarea.setSelectionRange(3, 3)
          fireEvent.select(textarea)

          await waitFor(() => {
            expect(resolveFollowUp).not.toBeNull()
          })
          expect(instance._pendingViewSync.recheckHighlighter).toBe(true)

          instance[missingRef] = null
          if (missingRef === 'inputElement') {
            // Keep synced input attributes/styles aligned with the missing input so only
            // the queued scroll-drift check could trigger a flush on the next commit.
            instance.updateHighlighterScroll(false)
          }
          rafSpy.mockClear()
          cancelSpy.mockClear()
          readStylesSpy.mockClear()

          await act(async () => {
            resolveFollowUp!([data[0], data[1]])
            await Promise.resolve()
          })

          expect(screen.getAllByRole('option')).toHaveLength(2)
          expect(cancelSpy).not.toHaveBeenCalled()
          expect(rafSpy).not.toHaveBeenCalled()
          expect(readStylesSpy).not.toHaveBeenCalled()
          expect(instance.updateHighlighterScroll(true)).toBe(false)
        } finally {
          cleanup()
          rafSpy.mockRestore()
          cancelSpy.mockRestore()
          readStylesSpy.mockRestore()
          vi.useRealTimers()
        }
      }
    )
  })
})

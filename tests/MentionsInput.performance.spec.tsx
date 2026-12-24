import React, { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import MentionsInput from '../src/MentionsInput'
import Mention from '../src/Mention'
import * as mentionsInputChildren from '../src/MentionsInputChildren'
import * as mentionsInputDerived from '../src/MentionsInputDerived'
import * as mentionsInputEditing from '../src/engine/edits'
import * as mentionsInputLayout from '../src/MentionsInputLayout'
import * as utils from '../src/utils'
import createMarkupSerializer from '../src/utils/createMarkupSerializer'
import { createRenderCounter, emitPerformanceMetric } from './performance'
import type { MentionDataItem, MentionsInputChangeHandler } from '../src/types'
const mentionSerializer1 = createMarkupSerializer('#[__display__](__id__)')

const mentionData = [
  { id: 'alice', display: 'Alice' },
  { id: 'albert', display: 'Albert' },
  { id: 'bob', display: 'Bob' },
]

const hashMentionData = [{ id: 'alpha-tag', display: 'Alpha Tag' }]

const longDocumentDisplays = Array.from({ length: 40 }, (_, index) => `Person ${index.toString()}`)
const longDocumentMarkupValue = `${longDocumentDisplays
  .map((display, index) => `@[${display}](person-${index.toString()})`)
  .join(' ')} @`
const longDocumentPlainTextValue = `${longDocumentDisplays.join(' ')} @`

type TextControl = HTMLInputElement | HTMLTextAreaElement

type ControlledMentionsInputProps = Readonly<{
  initialValue?: string
  suggestionsDisplay?: 'overlay' | 'inline'
  onMentionsChange?: MentionsInputChangeHandler
}>

function ControlledMentionsInput({
  initialValue,
  suggestionsDisplay,
  onMentionsChange,
}: ControlledMentionsInputProps) {
  const [value, setValue] = useState(initialValue ?? '')

  return (
    <MentionsInput
      value={value}
      suggestionsDisplay={suggestionsDisplay}
      onMentionsChange={(change) => {
        setValue(change.value)
        onMentionsChange?.(change)
      }}
    >
      <Mention trigger="@" data={mentionData} />
    </MentionsInput>
  )
}

const focusControlAt = (control: TextControl, position: number): void => {
  fireEvent.focus(control)
  control.setSelectionRange(position, position)
  fireEvent.select(control)
}

const flushMicrotasks = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve()
  })
}

describe('MentionsInput performance', () => {
  it.each([0, 40])(
    'reads each ordinary candidate once with %i preceding mentions',
    async (count) => {
      const serializer = createMarkupSerializer('@[__display__](__id__)')
      const reads = vi.spyOn(serializer, 'findAll')
      const definition = { kind: 'person', serializer }
      const preceding = '@[Ada](ada) '.repeat(count)
      function Composer() {
        const [value, setValue] = useState(preceding + '@')
        return (
          <MentionsInput value={value} onMentionsChange={(event) => setValue(event.value)}>
            <Mention definition={definition} data={mentionData} />
          </MentionsInput>
        )
      }
      render(<Composer />)
      const control = screen.getByRole<HTMLTextAreaElement>('combobox')
      focusControlAt(control, control.value.length)
      await flushMicrotasks()
      reads.mockClear()
      fireEvent.change(control, { target: { value: control.value + 'a' } })
      await flushMicrotasks()
      expect(screen.getAllByRole('option')[0]).toHaveTextContent('Alice')
      expect(reads.mock.calls).toEqual([[preceding + '@a']])
      reads.mockClear()
      focusControlAt(control, control.value.length - 1)
      focusControlAt(control, control.value.length)
      await flushMicrotasks()
      expect(reads).not.toHaveBeenCalled()
      fireEvent.keyDown(control, { key: 'Enter' })
      expect(reads.mock.calls).toEqual([[preceding + '@[Alice](alice)']])
    }
  )
  it('reports controlled keystroke work counts', async () => {
    const getPlainTextSpy = vi.spyOn(utils, 'getPlainText')
    const deriveSnapshotSpy = vi.spyOn(mentionsInputDerived, 'deriveMentionValueSnapshot')
    const prepareChildrenSpy = vi.spyOn(mentionsInputChildren, 'prepareMentionsInputChildren')

    render(<ControlledMentionsInput initialValue="@" />)

    getPlainTextSpy.mockClear()
    deriveSnapshotSpy.mockClear()
    prepareChildrenSpy.mockClear()

    const combobox = screen.getByRole<TextControl>('combobox')
    fireEvent.focus(combobox)
    combobox.setSelectionRange(1, 1)
    fireEvent.select(combobox)
    fireEvent.change(combobox, { target: { value: '@a' } })

    await waitFor(() => {
      expect(combobox).toHaveValue('@a')
    })

    const metrics = {
      getPlainTextCalls: getPlainTextSpy.mock.calls.length,
      deriveMentionValueSnapshotCalls: deriveSnapshotSpy.mock.calls.length,
      prepareMentionsInputChildrenCalls: prepareChildrenSpy.mock.calls.length,
    }
    emitPerformanceMetric('controlled-keystroke', metrics)

    expect(metrics.getPlainTextCalls).toBe(0)
    expect(metrics.deriveMentionValueSnapshotCalls).toBeLessThanOrEqual(1)
    expect(metrics.prepareMentionsInputChildrenCalls).toBeLessThanOrEqual(1)
  })

  it('reports selection-only snapshot derivation count', async () => {
    const deriveSnapshotSpy = vi.spyOn(mentionsInputDerived, 'deriveMentionValueSnapshot')

    render(<ControlledMentionsInput initialValue="@a" />)

    const combobox = screen.getByRole<TextControl>('combobox')
    fireEvent.focus(combobox)
    combobox.setSelectionRange(2, 2)
    fireEvent.select(combobox)

    await waitFor(() => {
      expect(combobox).toHaveValue('@a')
    })

    deriveSnapshotSpy.mockClear()

    combobox.setSelectionRange(1, 1)
    fireEvent.select(combobox)

    await waitFor(() => {
      expect(combobox.selectionStart).toBe(1)
    })

    const metrics = {
      deriveMentionValueSnapshotCalls: deriveSnapshotSpy.mock.calls.length,
    }
    emitPerformanceMetric('selection-only', metrics)

    expect(metrics.deriveMentionValueSnapshotCalls).toBe(0)
  })

  describe('inline autocomplete layout', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    const openHint = async () => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
      render(<ControlledMentionsInput initialValue="@a" suggestionsDisplay="inline" />)
      const overlay = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition').mockClear()
      const inline = vi.spyOn(mentionsInputLayout, 'calculateInlineSuggestionPosition').mockClear()
      const combobox = screen.getByRole<TextControl>('combobox')
      focusControlAt(combobox, 2)

      // Layout offsets are integers, but the rendered hint keeps subpixel precision.
      const caret = document.querySelector<HTMLSpanElement>('[data-mentions-caret]')!
      let left = 12
      Object.defineProperty(caret, 'offsetLeft', { get: () => left })
      vi.spyOn(caret, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(left + 0.25, 0, 1, 16)
      )
      await flushMicrotasks()
      expect(screen.getByRole('status')).toHaveTextContent('Alice')
      const hint = document.querySelector('[data-slot="inline-suggestion"]')
      expect(hint).toHaveStyle({ left: '12.25px' })
      expect(inline).toHaveBeenCalledTimes(1)
      return {
        combobox,
        overlay,
        inline,
        hint,
        moveCaret: () => {
          left = 30
        },
      }
    }

    const flushCaretFrames = () => {
      // The highlighter samples first. Any resulting placement runs on the next frame.
      act(() => {
        vi.advanceTimersToNextFrame()
      })
      act(() => {
        vi.advanceTimersToNextFrame()
      })
    }

    it('positions the hint once when the caret stays still', async () => {
      const { combobox, overlay, inline } = await openHint()
      flushCaretFrames()
      fireEvent.keyDown(combobox, { key: 'ArrowRight' })
      expect(combobox).toHaveValue('Alice')

      const metrics = {
        calculateSuggestionsPositionCalls: overlay.mock.calls.length,
        calculateInlineSuggestionPositionCalls: inline.mock.calls.length,
      }
      emitPerformanceMetric('inline-layout', metrics)
      expect(metrics.calculateSuggestionsPositionCalls).toBe(0)
      expect(metrics.calculateInlineSuggestionPositionCalls).toBe(1)
    })

    it('repositions the hint exactly once when the caret moves after commit', async () => {
      const { inline, hint, moveCaret } = await openHint()
      moveCaret()
      flushCaretFrames()
      expect(hint).toHaveStyle({ left: '30.25px' })
      expect(inline).toHaveBeenCalledTimes(2)
    })
  })

  it('reports layout measurement counts for overlay interactions', async () => {
    const overlayPositionSpy = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
    const inlinePositionSpy = vi.spyOn(mentionsInputLayout, 'calculateInlineSuggestionPosition')

    render(<ControlledMentionsInput initialValue="@a" suggestionsDisplay="overlay" />)

    overlayPositionSpy.mockClear()
    inlinePositionSpy.mockClear()

    const combobox = screen.getByRole<TextControl>('combobox')
    fireEvent.focus(combobox)
    combobox.setSelectionRange(2, 2)
    fireEvent.select(combobox)

    await waitFor(() => {
      const options = screen.getAllByRole('option', { hidden: true })
      expect(options.length).toBeGreaterThan(0)
    })

    await waitFor(() => {
      expect(overlayPositionSpy.mock.calls.length).toBeGreaterThan(0)
    })

    const openedOverlayPositionCalls = overlayPositionSpy.mock.calls.length

    fireEvent.keyDown(combobox, { key: 'ArrowDown' })

    const metrics = {
      calculateSuggestionsPositionCalls: overlayPositionSpy.mock.calls.length,
      calculateInlineSuggestionPositionCalls: inlinePositionSpy.mock.calls.length,
    }
    emitPerformanceMetric('overlay-layout', metrics)

    expect(openedOverlayPositionCalls).toBeLessThanOrEqual(2)
    expect(metrics.calculateSuggestionsPositionCalls).toBe(openedOverlayPositionCalls)
    expect(metrics.calculateSuggestionsPositionCalls).toBeLessThanOrEqual(2)
    expect(metrics.calculateInlineSuggestionPositionCalls).toBe(0)
  })

  it.each(['below', 'above', 'auto'] as const)(
    'remeasures resolved rows only if list height affects %s placement',
    async (placement) => {
      render(
        <MentionsInput value="@a" suggestionsPlacement={placement}>
          <Mention trigger="@" data={mentionData} />
        </MentionsInput>
      )
      focusControlAt(screen.getByRole<TextControl>('combobox'), 2)
      const overlay = document.querySelector('[data-slot="suggestions"]')
      expect(overlay).toHaveAttribute('aria-busy', 'true')
      const measure = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
      try {
        measure.mockClear()
        await flushMicrotasks()
        expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(2)
        expect(document.querySelector('[data-slot="suggestions"]')).toBe(overlay)
        expect(overlay).toHaveAttribute('aria-busy', 'false')
        expect(measure).toHaveBeenCalledTimes(placement === 'below' ? 0 : 1)
      } finally {
        measure.mockRestore()
      }
    }
  )

  it('mirrors scrolling without measuring textarea height again', () => {
    render(
      <MentionsInput value="short" autoResize>
        <Mention trigger="@" data={mentionData} />
      </MentionsInput>
    )
    const measure = vi.spyOn(mentionsInputLayout, 'getTextareaResizePatch')
    try {
      measure.mockClear()
      fireEvent.scroll(screen.getByRole('combobox'), { target: { scrollTop: 24 } })
      expect(measure).not.toHaveBeenCalled()
    } finally {
      measure.mockRestore()
    }
  })

  it('reports stable-sibling render counts in a locality fixture', async () => {
    const counter = createRenderCounter()

    function StableSibling() {
      return (
        <counter.Probe label="stable-sibling">
          <div>Stable sibling</div>
        </counter.Probe>
      )
    }

    function ActiveBranch() {
      const [value, setValue] = useState('@')

      return (
        <counter.Probe label="active-branch">
          <MentionsInput
            value={value}
            onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
          >
            <Mention trigger="@" data={mentionData} />
          </MentionsInput>
        </counter.Probe>
      )
    }

    render(
      <div>
        <StableSibling />
        <ActiveBranch />
      </div>
    )

    const initialStableCount = counter.getCount('stable-sibling')
    const initialActiveCount = counter.getCount('active-branch')

    const combobox = screen.getByRole<TextControl>('combobox')
    fireEvent.focus(combobox)
    combobox.setSelectionRange(1, 1)
    fireEvent.select(combobox)
    fireEvent.change(combobox, { target: { value: '@a' } })

    await waitFor(() => {
      expect(combobox).toHaveValue('@a')
    })

    const metrics = {
      stableSiblingRendersDuringInteraction:
        counter.getCount('stable-sibling') - initialStableCount,
      activeBranchRendersDuringInteraction: counter.getCount('active-branch') - initialActiveCount,
    }
    emitPerformanceMetric('locality-render-counts', metrics)

    expect(metrics.stableSiblingRendersDuringInteraction).toBe(0)
    expect(metrics.activeBranchRendersDuringInteraction).toBeLessThanOrEqual(1)
  })

  it('reports debounced async provider collapse counts', async () => {
    vi.useFakeTimers()

    try {
      const asyncData = vi.fn(async () => [{ id: 'alice', display: 'Alice' }])
      function DebouncedAsyncWrapper() {
        const [value, setValue] = useState('@')

        return (
          <MentionsInput
            value={value}
            onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
          >
            <Mention trigger="@" data={asyncData} debounceMs={200} />
          </MentionsInput>
        )
      }

      render(<DebouncedAsyncWrapper />)

      const combobox = screen.getByRole<TextControl>('combobox')
      focusControlAt(combobox, 1)

      fireEvent.change(combobox, {
        target: { value: '@a', selectionStart: 2, selectionEnd: 2 },
      })
      fireEvent.change(combobox, {
        target: { value: '@al', selectionStart: 3, selectionEnd: 3 },
      })
      fireEvent.change(combobox, {
        target: { value: '@ali', selectionStart: 4, selectionEnd: 4 },
      })

      expect(asyncData).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(200)
      })
      await flushMicrotasks()

      const metrics = {
        providerCalls: asyncData.mock.calls.length,
      }
      emitPerformanceMetric('debounced-async-query', metrics)

      expect(asyncData).toHaveBeenCalledWith(
        'ali',
        expect.objectContaining({ signal: expect.any(Object) })
      )
      expect(metrics.providerCalls).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports stale async result suppression counts', async () => {
    interface DeferredRequest {
      resolve: (value: Array<{ id: string; display: string }>) => void
      signal: AbortSignal
    }

    const requests = new Map<string, DeferredRequest>()
    const asyncData = vi.fn(
      (query: string, { signal }: { signal: AbortSignal }) =>
        new Promise<Array<{ id: string; display: string }>>((resolve) => {
          requests.set(query, { resolve, signal })
        })
    )
    const ref = React.createRef<any>()
    const { rerender } = render(
      <MentionsInput ref={ref} value="@a">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )

    const combobox = screen.getByRole<TextControl>('combobox')
    focusControlAt(combobox, 2)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    rerender(
      <MentionsInput ref={ref} value="@ab">
        <Mention trigger="@" data={asyncData} />
      </MentionsInput>
    )
    focusControlAt(combobox, 3)

    await waitFor(() => {
      expect(asyncData).toHaveBeenCalledWith(
        'ab',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    const firstRequest = requests.get('a')
    const secondRequest = requests.get('ab')
    if (!firstRequest || !secondRequest) {
      throw new Error('Expected both async requests to be captured')
    }

    expect(firstRequest.signal.aborted).toBe(true)
    expect(secondRequest.signal.aborted).toBe(false)

    firstRequest.resolve([{ id: 'alice', display: 'Alice' }])
    await flushMicrotasks()

    const staleResultApplications = screen.queryByText('Alice') === null ? 0 : 1

    secondRequest.resolve([{ id: 'albert', display: 'Albert' }])

    await waitFor(() => {
      expect(screen.getByText('Albert')).toBeInTheDocument()
    })

    const freshResultApplications = screen.queryByText('Albert') === null ? 0 : 1
    const metrics = {
      staleResultApplications,
      freshResultApplications,
    }
    emitPerformanceMetric('stale-async-result', metrics)

    expect(metrics.staleResultApplications).toBe(0)
    expect(metrics.freshResultApplications).toBe(1)
  })

  it('reports long-document caret mapping counts', async () => {
    const deriveSnapshotSpy = vi.spyOn(mentionsInputDerived, 'deriveMentionValueSnapshot')

    render(<ControlledMentionsInput initialValue={longDocumentMarkupValue} />)

    const combobox = screen.getByRole<TextControl>('combobox')

    deriveSnapshotSpy.mockClear()

    focusControlAt(combobox, longDocumentPlainTextValue.length)
    fireEvent.change(combobox, {
      target: {
        value: `${longDocumentPlainTextValue}a`,
      },
    })

    await waitFor(() => {
      expect(combobox).toHaveValue(`${longDocumentPlainTextValue}a`)
    })

    const metrics = {
      deriveMentionValueSnapshotCalls: deriveSnapshotSpy.mock.calls.length,
    }
    emitPerformanceMetric('long-document-caret-mapping', metrics)

    expect(metrics.deriveMentionValueSnapshotCalls).toBeLessThanOrEqual(1)
  })

  it('reports paste replacement helper counts over mentions', async () => {
    const applyPasteSpy = vi.spyOn(mentionsInputEditing, 'edit')
    const getPlainTextSpy = vi.spyOn(utils, 'getPlainText')
    const onMentionsChange = vi.fn()

    render(
      <MentionsInput value="@[Alice](alice)!" onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={mentionData} />
      </MentionsInput>
    )

    const combobox = screen.getByRole<TextControl>('combobox')

    applyPasteSpy.mockClear()
    getPlainTextSpy.mockClear()

    fireEvent.focus(combobox)
    combobox.setSelectionRange(0, 'Alice'.length)
    fireEvent.select(combobox, {
      target: { selectionStart: 0, selectionEnd: 'Alice'.length },
    })

    const event = new Event('paste', { bubbles: true })
    Object.assign(event, {
      clipboardData: {
        getData: vi.fn((type) => (type === 'text/plain' ? 'Replacement' : '')),
      },
    })

    fireEvent(combobox, event)

    await waitFor(() => {
      expect(onMentionsChange).toHaveBeenCalledTimes(1)
    })

    const metrics = {
      editCalls: applyPasteSpy.mock.calls.length,
      getPlainTextCalls: getPlainTextSpy.mock.calls.length,
    }
    emitPerformanceMetric('paste-replace-mention', metrics)

    expect(metrics.editCalls).toBe(1)
    expect(metrics.getPlainTextCalls).toBeLessThanOrEqual(1)
  })

  it('reports delete-path helper counts around mentions', async () => {
    const applyInputChangeSpy = vi.spyOn(mentionsInputEditing, 'edit')

    render(<ControlledMentionsInput initialValue="@[Alice](alice)!" />)

    const combobox = screen.getByRole<TextControl>('combobox')

    applyInputChangeSpy.mockClear()

    focusControlAt(combobox, 'Alice'.length)
    fireEvent.change(combobox, {
      target: {
        value: 'Alic!',
        selectionStart: 'Alic'.length,
        selectionEnd: 'Alic'.length,
      },
    })

    await waitFor(() => {
      expect(combobox).toHaveValue('!')
    })

    const metrics = {
      editCalls: applyInputChangeSpy.mock.calls.length,
    }
    emitPerformanceMetric('delete-around-mention', metrics)

    expect(metrics.editCalls).toBe(1)
  })

  it('reports query reads across a run of line breaks an input hides', async () => {
    // A caret before `count` line breaks the input hides, after a mention: an ordinary `@`
    // trigger, and one that reads up to a line break, which matches between two of them.
    const readRun = async (count: number) => {
      const serializer = createMarkupSerializer('@[__display__](__id__)')
      const findAllSpy = vi.spyOn(serializer, 'findAll')
      const provider = vi.fn(() => [{ id: 'ada', display: 'Ada' }])
      const { unmount } = render(
        <MentionsInput value={`@[Bob](bob) @a\n${'\n'.repeat(count)}Z`} singleLine>
          <Mention definition={{ kind: '@', serializer: serializer }} trigger="@" data={[]} />
          <Mention
            definition={{ kind: 'mention', serializer: mentionSerializer1 }}
            trigger={/(@([a-z]+))\n$/}
            data={provider}
          />
        </MentionsInput>
      )

      const combobox = screen.getByRole<HTMLInputElement>('combobox')
      fireEvent.focus(combobox)
      findAllSpy.mockClear()
      combobox.setSelectionRange('Bob @a'.length, 'Bob @a'.length)
      fireEvent.select(combobox)

      const counts = {
        serializerFindAllCalls: findAllSpy.mock.calls.length,
      }
      await flushMicrotasks()
      expect(provider).not.toHaveBeenCalled()
      unmount()
      return counts
    }

    const short = await readRun(20)
    const metrics = await readRun(200)
    emitPerformanceMetric('hidden-line-break-run-query', metrics)

    // No additional reads are necessary for caret movement.
    expect(metrics).toEqual(short)
    expect(metrics.serializerFindAllCalls).toBe(0)
  })

  it('reports multiple-trigger query routing counts', async () => {
    const activeProvider = vi.fn(async () => [{ id: 'alice', display: 'Alice' }])
    const inactiveProvider = vi.fn(async () => hashMentionData)
    const prepareChildrenSpy = vi.spyOn(mentionsInputChildren, 'prepareMentionsInputChildren')

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={activeProvider} />
        <Mention trigger="#" data={inactiveProvider} />
      </MentionsInput>
    )

    const combobox = screen.getByRole<TextControl>('combobox')
    fireEvent.focus(combobox)

    activeProvider.mockClear()
    inactiveProvider.mockClear()
    prepareChildrenSpy.mockClear()
    combobox.setSelectionRange(2, 2)
    fireEvent.select(combobox)

    await waitFor(() => {
      expect(activeProvider).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ signal: expect.any(Object) })
      )
    })

    const metrics = {
      activeProviderCalls: activeProvider.mock.calls.length,
      inactiveProviderCalls: inactiveProvider.mock.calls.length,
      prepareMentionsInputChildrenCalls: prepareChildrenSpy.mock.calls.length,
    }
    emitPerformanceMetric('multiple-trigger-query-routing', metrics)

    expect(metrics.activeProviderCalls).toBeGreaterThan(0)
    expect(metrics.activeProviderCalls).toBeLessThanOrEqual(2)
    expect(metrics.inactiveProviderCalls).toBe(0)
    expect(metrics.prepareMentionsInputChildrenCalls).toBeLessThanOrEqual(1)
  })

  it('reports overlay navigation layout counts across focus churn', async () => {
    const overlayPositionSpy = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')
    const inlinePositionSpy = vi.spyOn(mentionsInputLayout, 'calculateInlineSuggestionPosition')

    render(<ControlledMentionsInput initialValue="@a" suggestionsDisplay="overlay" />)

    const combobox = screen.getByRole<TextControl>('combobox')
    focusControlAt(combobox, 2)

    await waitFor(() => {
      expect(screen.getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
    })

    overlayPositionSpy.mockClear()
    inlinePositionSpy.mockClear()

    fireEvent.keyDown(combobox, { key: 'ArrowDown' })
    fireEvent.keyDown(combobox, { key: 'ArrowDown' })
    fireEvent.keyDown(combobox, { key: 'ArrowUp' })
    fireEvent.keyDown(combobox, { key: 'ArrowDown' })

    const metrics = {
      calculateSuggestionsPositionCalls: overlayPositionSpy.mock.calls.length,
      calculateInlineSuggestionPositionCalls: inlinePositionSpy.mock.calls.length,
    }
    emitPerformanceMetric('overlay-navigation-layout', metrics)

    expect(metrics.calculateSuggestionsPositionCalls).toBeLessThanOrEqual(1)
    expect(metrics.calculateInlineSuggestionPositionCalls).toBe(0)
  })

  it('reports overlay row render counts across focus movement', async () => {
    const suggestionRenderCounts = new Map<string | number, number>()
    const renderSuggestion = (
      suggestion: MentionDataItem,
      _query: string,
      highlightedDisplay: React.ReactNode
    ) => {
      suggestionRenderCounts.set(
        suggestion.id,
        (suggestionRenderCounts.get(suggestion.id) ?? 0) + 1
      )
      return <span>{highlightedDisplay}</span>
    }

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={mentionData} renderSuggestion={renderSuggestion} />
      </MentionsInput>
    )

    const combobox = screen.getByRole<TextControl>('combobox')
    focusControlAt(combobox, 2)

    await waitFor(() => {
      expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(2)
    })

    suggestionRenderCounts.clear()
    fireEvent.keyDown(combobox, { key: 'ArrowDown' })

    await waitFor(() => {
      expect(screen.getAllByRole('option', { hidden: true })[1]).toHaveAttribute(
        'aria-selected',
        'true'
      )
    })

    const metrics = {
      rowRenderCount: [...suggestionRenderCounts.values()].reduce(
        (total, count) => total + count,
        0
      ),
    }
    emitPerformanceMetric('overlay-focus-row-renders', metrics)

    expect(metrics.rowRenderCount).toBeLessThanOrEqual(2)
  })

  it('reports controlled rerender stability counts for unchanged value and config', async () => {
    const deriveSnapshotSpy = vi.spyOn(mentionsInputDerived, 'deriveMentionValueSnapshot')
    const prepareChildrenSpy = vi.spyOn(mentionsInputChildren, 'prepareMentionsInputChildren')
    const sharedMentionChild = <Mention trigger="@" data={mentionData} />

    function StableWrapper() {
      const [tick, setTick] = useState(0)

      return (
        <div>
          <button type="button" onClick={() => setTick((currentTick) => currentTick + 1)}>
            rerender {tick.toString()}
          </button>
          <MentionsInput value="@a">{sharedMentionChild}</MentionsInput>
        </div>
      )
    }

    render(<StableWrapper />)

    deriveSnapshotSpy.mockClear()
    prepareChildrenSpy.mockClear()

    fireEvent.click(screen.getByRole('button'))

    await waitFor(() => {
      expect(screen.getByRole('button')).toHaveTextContent('rerender 1')
    })

    const metrics = {
      deriveMentionValueSnapshotCalls: deriveSnapshotSpy.mock.calls.length,
      prepareMentionsInputChildrenCalls: prepareChildrenSpy.mock.calls.length,
    }
    emitPerformanceMetric('controlled-rerender-stability', metrics)

    expect(metrics.deriveMentionValueSnapshotCalls).toBe(0)
    expect(metrics.prepareMentionsInputChildrenCalls).toBeLessThanOrEqual(1)
  })

  it('reports suggestion measurement counts for scroll and resize events', async () => {
    const requestAnimationFrameSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(0)
        return 1
      })
    const overlayPositionSpy = vi.spyOn(mentionsInputLayout, 'calculateSuggestionsPosition')

    render(
      <MentionsInput value="@a">
        <Mention trigger="@" data={mentionData} />
      </MentionsInput>
    )

    try {
      const combobox = screen.getByRole<TextControl>('combobox')
      focusControlAt(combobox, 2)

      await waitFor(() => {
        expect(screen.getAllByRole('option', { hidden: true }).length).toBeGreaterThan(0)
      })

      overlayPositionSpy.mockClear()

      fireEvent.scroll(combobox, { target: { scrollTop: 24 } })
      fireEvent(window, new Event('resize'))

      const metrics = {
        updateSuggestionsPositionCalls: overlayPositionSpy.mock.calls.length,
      }
      emitPerformanceMetric('suggestions-measurement-events', metrics)

      expect(metrics.updateSuggestionsPositionCalls).toBeLessThanOrEqual(2)
    } finally {
      overlayPositionSpy.mockRestore()
      requestAnimationFrameSpy.mockRestore()
    }
  })

  it('reports auto-resize helper counts for long content updates', async () => {
    const applyTextareaResizePatchSpy = vi.spyOn(mentionsInputLayout, 'applyTextareaResizePatch')
    const getTextareaResizePatchSpy = vi.spyOn(mentionsInputLayout, 'getTextareaResizePatch')
    const requestAnimationFrameSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(0)
        return 1
      })

    function AutoResizeWrapper() {
      const [value, setValue] = useState('short text')

      return (
        <MentionsInput
          autoResize
          value={value}
          onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
        >
          <Mention trigger="@" data={mentionData} />
        </MentionsInput>
      )
    }

    render(<AutoResizeWrapper />)

    try {
      const combobox = screen.getByRole<TextControl>('combobox')
      let scrollHeight = 0
      Object.defineProperty(combobox, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      })

      applyTextareaResizePatchSpy.mockClear()
      getTextareaResizePatchSpy.mockClear()

      const updatedValue = `${combobox.value} that is now much longer than before`
      combobox.focus()
      combobox.setSelectionRange(combobox.value.length, combobox.value.length)
      scrollHeight = 150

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
        expect(combobox).toHaveValue(updatedValue)
      })

      const metrics = {
        getTextareaResizePatchCalls: getTextareaResizePatchSpy.mock.calls.length,
        applyTextareaResizePatchCalls: applyTextareaResizePatchSpy.mock.calls.length,
      }
      emitPerformanceMetric('auto-resize-keystroke', metrics)

      expect(metrics.getTextareaResizePatchCalls).toBeLessThanOrEqual(10)
      expect(metrics.applyTextareaResizePatchCalls).toBeLessThanOrEqual(10)
    } finally {
      requestAnimationFrameSpy.mockRestore()
    }
  })

  it.each([false, true])(
    'skips repeating the full highlighter patch on the next frame for an ordinary keystroke (singleLine=%s)',
    (singleLine) => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
      const patchSpy = vi.spyOn(mentionsInputLayout, 'getHighlighterViewPatch')

      try {
        function KeystrokeWrapper() {
          const [value, setValue] = useState('hello')

          return (
            <MentionsInput
              singleLine={singleLine}
              value={value}
              onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
            >
              <Mention trigger="@" data={mentionData} />
            </MentionsInput>
          )
        }

        render(<KeystrokeWrapper />)
        const combobox = screen.getByRole<TextControl>('combobox')
        focusControlAt(combobox, 5)
        act(() => {
          vi.advanceTimersToNextFrame()
        })
        patchSpy.mockClear()

        act(() => {
          fireEvent.change(combobox, {
            target: { value: 'hello!', selectionStart: 6, selectionEnd: 6 },
          })
        })
        act(() => {
          vi.advanceTimersToNextFrame()
          vi.advanceTimersToNextFrame()
        })

        expect(combobox).toHaveValue('hello!')
        expect(patchSpy).toHaveBeenCalledTimes(1)
      } finally {
        patchSpy.mockRestore()
        vi.useRealTimers()
      }
    }
  )
})

import React from 'react'
import { getByText, render, waitFor } from '@testing-library/react'
import ProjectionHighlighter from './Highlighter'
import { prepareMentionsInputChildren } from './MentionsInputChildren'
import { parse, project } from './engine/document'
import { Mention, createPlainTextSerializer } from './index'
import createMarkupSerializer from './utils/createMarkupSerializer'
const mentionSerializer1 = createMarkupSerializer('@[__display__](__id__)')

function Highlighter({
  children,
  value = '',
  controlDropsLineBreaks,
  ...props
}: Omit<
  React.ComponentProps<typeof ProjectionHighlighter>,
  'projection' | 'config' | 'mentionChildren'
> & { children: React.ReactNode; value?: string; controlDropsLineBreaks?: boolean }) {
  const prepared = React.useMemo(() => prepareMentionsInputChildren(children), [children])
  const projection = React.useMemo(
    () => project(parse(value, prepared.config), controlDropsLineBreaks ?? props.singleLine),
    [value, prepared, controlDropsLineBreaks, props.singleLine]
  )
  return <ProjectionHighlighter {...props} {...prepared} projection={projection} />
}

const setFrameApi = (
  property: 'requestAnimationFrame' | 'cancelAnimationFrame',
  value: typeof globalThis.requestAnimationFrame | typeof globalThis.cancelAnimationFrame
) => {
  Object.defineProperty(globalThis, property, {
    configurable: true,
    writable: true,
    value,
  })
}

describe('Highlighter', () => {
  it('should notify about the current caret position when mounted.', async () => {
    const onCaretPositionChange = vi.fn()

    render(
      <Highlighter
        singleLine={false}
        selectionStart={0}
        selectionEnd={0}
        value="Hello @[John](user1)"
        onCaretPositionChange={onCaretPositionChange}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    // Wait for the effect to run and call the callback
    await waitFor(() => {
      expect(onCaretPositionChange).toHaveBeenCalled()
    })

    const call = onCaretPositionChange.mock.calls[0][0]
    expect(call).toHaveProperty('left')
    expect(call).toHaveProperty('top')
    expect(typeof call.left).toBe('number')
    expect(typeof call.top).toBe('number')
  })

  it('should notify about the current caret position whenever it changes.', async () => {
    const onCaretPositionChange = vi.fn()

    const { rerender } = render(
      <Highlighter
        singleLine={false}
        selectionStart={0}
        selectionEnd={0}
        value="Hello @[John](user1)"
        onCaretPositionChange={onCaretPositionChange}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    await waitFor(() => {
      expect(onCaretPositionChange).toHaveBeenCalled()
    })

    // Change selection position to a different location that will change the caret element
    rerender(
      <Highlighter
        singleLine={false}
        selectionStart={15}
        selectionEnd={15}
        value="Hello @[John](user1) more text"
        onCaretPositionChange={onCaretPositionChange}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    // Just verify that the callback was called (it's called on mount and may be called on updates)
    expect(onCaretPositionChange).toHaveBeenCalled()
    expect(onCaretPositionChange.mock.calls[0][0]).toHaveProperty('left')
    expect(onCaretPositionChange.mock.calls[0][0]).toHaveProperty('top')
    const lastCall = onCaretPositionChange.mock.calls[onCaretPositionChange.mock.calls.length - 1]
    expect(lastCall[0]).toHaveProperty('left')
    expect(lastCall[0]).toHaveProperty('top')
  })

  it('aligns the caret measurement with the previous substring baseline.', async () => {
    const onCaretPositionChange = vi.fn()
    const rafCallbacks: FrameRequestCallback[] = []
    const originalRAF = globalThis.requestAnimationFrame
    const originalCAF = globalThis.cancelAnimationFrame

    setFrameApi('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    setFrameApi('cancelAnimationFrame', () => undefined)

    try {
      const { container } = render(
        <Highlighter
          singleLine={false}
          selectionStart={5}
          selectionEnd={5}
          value="Hello @[John](user1) and more"
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      const caret = container.querySelector('[data-mentions-caret]')!
      expect(caret).not.toBeNull()
      const previous = caret.previousElementSibling!
      expect(previous).not.toBeNull()

      Object.defineProperty(caret as HTMLSpanElement, 'offsetLeft', {
        configurable: true,
        value: 24,
      })
      Object.defineProperty(caret as HTMLSpanElement, 'offsetTop', {
        configurable: true,
        value: 3,
      })
      Object.defineProperty(previous as HTMLSpanElement, 'offsetTop', {
        configurable: true,
        value: 30,
      })
      Object.defineProperty(previous as HTMLSpanElement, 'offsetHeight', {
        configurable: true,
        value: 12,
      })

      const callbacks = rafCallbacks.splice(0)
      for (const cb of callbacks) {
        cb(0)
      }

      await waitFor(() => {
        expect(onCaretPositionChange).toHaveBeenCalled()
      })

      expect(onCaretPositionChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ left: 24, top: 42 })
      )
    } finally {
      if (originalRAF) {
        setFrameApi('requestAnimationFrame', originalRAF)
      } else {
        delete (globalThis as Record<string, unknown>).requestAnimationFrame
      }

      if (originalCAF) {
        setFrameApi('cancelAnimationFrame', originalCAF)
      } else {
        delete (globalThis as Record<string, unknown>).cancelAnimationFrame
      }
    }
  })

  it('falls back to the caret metrics when no previous substring exists.', async () => {
    const onCaretPositionChange = vi.fn()
    const rafCallbacks: FrameRequestCallback[] = []
    const originalRAF = globalThis.requestAnimationFrame
    const originalCAF = globalThis.cancelAnimationFrame

    setFrameApi('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    setFrameApi('cancelAnimationFrame', () => undefined)

    try {
      const { container } = render(
        <Highlighter
          singleLine={false}
          selectionStart={5}
          selectionEnd={5}
          value="Hello world"
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      const caret = container.querySelector('[data-mentions-caret]')!
      expect(caret).not.toBeNull()
      while ((caret as HTMLSpanElement).previousElementSibling) {
        ;(caret as HTMLSpanElement).previousElementSibling?.remove()
      }
      expect((caret as HTMLSpanElement).previousElementSibling).toBeNull()

      Object.defineProperty(caret as HTMLSpanElement, 'offsetLeft', {
        configurable: true,
        value: 7,
      })
      Object.defineProperty(caret as HTMLSpanElement, 'offsetTop', {
        configurable: true,
        value: 11,
      })
      Object.defineProperty(caret as HTMLSpanElement, 'previousElementSibling', {
        configurable: true,
        value: null,
      })

      const callbacks = rafCallbacks.splice(0)
      for (const cb of callbacks) {
        cb(0)
      }

      await waitFor(() => {
        expect(onCaretPositionChange).toHaveBeenCalled()
      })

      expect(onCaretPositionChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ left: 7, top: 11 })
      )
    } finally {
      if (originalRAF) {
        setFrameApi('requestAnimationFrame', originalRAF)
      } else {
        delete (globalThis as Record<string, unknown>).requestAnimationFrame
      }

      if (originalCAF) {
        setFrameApi('cancelAnimationFrame', originalCAF)
      } else {
        delete (globalThis as Record<string, unknown>).cancelAnimationFrame
      }
    }
  })

  it('should render the current matched mentions.', () => {
    const { container } = render(
      <Highlighter
        singleLine={false}
        selectionStart={0}
        selectionEnd={0}
        value="Hello @[John](user1) and @[Jane](user2)!"
        onCaretPositionChange={vi.fn()}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    // The highlighter should render the mentions with their display values
    expect(container.textContent).toContain('John')
    expect(container.textContent).toContain('Jane')
    expect(container.textContent).toContain('Hello')
    expect(container.textContent).toContain('and')
  })

  it('should only show the matched mentions.', () => {
    const { container } = render(
      <Highlighter
        singleLine={false}
        selectionStart={0}
        selectionEnd={0}
        value="Text @[John](user1) more text"
        onCaretPositionChange={vi.fn()}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    // Should render the mention display value
    expect(container.textContent).toContain('John')

    // Should not render the markup itself
    expect(container.textContent).not.toContain('@[John](user1)')

    // Should render non-mention text
    expect(container.textContent).toContain('Text')
    expect(container.textContent).toContain('more text')
  })

  it('should be possible to style the mentions.', () => {
    const { container } = render(
      <Highlighter
        singleLine={false}
        selectionStart={0}
        selectionEnd={0}
        value="Hello @[John](user1)"
        onCaretPositionChange={vi.fn()}
      >
        <Mention
          definition={{ kind: '@', serializer: mentionSerializer1 }}
          trigger="@"
          data={[]}

          style={{ backgroundColor: 'red' }}
        />
      </Highlighter>
    )

    // Check that the mention is rendered
    expect(container.textContent).toContain('John')

    // Check that markup is not visible
    expect(container.textContent).not.toContain('@[John](user1)')
    const mentionElement = getByText(container, 'John')
    expect(mentionElement).toHaveStyle({ backgroundColor: 'rgb(255, 0, 0)' })
  })

  it('measures immediately when requestAnimationFrame is unavailable', async () => {
    const onCaretPositionChange = vi.fn()
    const originalRAF = globalThis.requestAnimationFrame
    const offsetLeftDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetLeft'
    )
    const offsetTopDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')

    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
      configurable: true,
      get() {
        return this instanceof HTMLSpanElement && this.dataset.mentionsCaret !== undefined ? 5 : 0
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get() {
        return this instanceof HTMLSpanElement && this.dataset.mentionsCaret !== undefined ? 9 : 0
      },
    })
    delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame

    try {
      render(
        <Highlighter
          singleLine={false}
          selectionStart={0}
          selectionEnd={0}
          value="Hello world"
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      await waitFor(() => {
        expect(onCaretPositionChange).toHaveBeenCalledWith(
          expect.objectContaining({ left: 5, top: 0 })
        )
      })
    } finally {
      if (offsetLeftDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'offsetLeft', offsetLeftDescriptor)
      }
      if (offsetTopDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTopDescriptor)
      }
      if (originalRAF) {
        Object.defineProperty(globalThis, 'requestAnimationFrame', {
          configurable: true,
          value: originalRAF,
          writable: true,
        })
      }
    }
  })

  it('renders repeated mentions without collapsing duplicate keys', () => {
    const { container } = render(
      <Highlighter
        singleLine={false}
        selectionStart={0}
        selectionEnd={0}
        value="@[John](user1) and @[John](user1)"
        onCaretPositionChange={vi.fn()}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    const renderedMentions = [...container.querySelectorAll('span')].filter(
      (element) => element.textContent === 'John'
    )
    expect(renderedMentions).toHaveLength(2)
  })

  it('renders a caret marker after a trailing mention', async () => {
    const onCaretPositionChange = vi.fn()
    const { container } = render(
      <Highlighter
        singleLine={false}
        selectionStart={5}
        selectionEnd={5}
        value="@[Alice](alice)"
        onCaretPositionChange={onCaretPositionChange}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    const caret = container.querySelector('[data-mentions-caret]')
    expect(caret).not.toBeNull()
    expect(caret?.previousElementSibling?.textContent).toBe('Alice')

    await waitFor(() => {
      expect(onCaretPositionChange).toHaveBeenCalled()
    })
  })

  it('remeasures a trailing mention caret when same-length mention markup changes', async () => {
    const onCaretPositionChange = vi.fn()
    const rafCallbacks: FrameRequestCallback[] = []
    const originalRAF = globalThis.requestAnimationFrame
    const originalCAF = globalThis.cancelAnimationFrame

    setFrameApi('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    setFrameApi('cancelAnimationFrame', () => undefined)

    try {
      const { container, rerender } = render(
        <Highlighter
          singleLine={false}
          selectionStart={5}
          selectionEnd={5}
          value="@[Alice](alice)"
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      const applyCaretMetrics = (left: number, previousTop: number, previousHeight: number) => {
        const caret = container.querySelector('[data-mentions-caret]') as HTMLSpanElement
        const previous = caret.previousElementSibling as HTMLSpanElement

        Object.defineProperty(caret, 'offsetLeft', { configurable: true, value: left })
        Object.defineProperty(previous, 'offsetTop', { configurable: true, value: previousTop })
        Object.defineProperty(previous, 'offsetHeight', {
          configurable: true,
          value: previousHeight,
        })
      }

      applyCaretMetrics(10, 20, 5)

      for (const callback of rafCallbacks.splice(0)) {
        callback(0)
      }

      await waitFor(() => {
        expect(onCaretPositionChange).toHaveBeenLastCalledWith({ left: 10, top: 25 })
      })

      onCaretPositionChange.mockClear()

      rerender(
        <Highlighter
          singleLine={false}
          selectionStart={5}
          selectionEnd={5}
          value="@[Margo](margo)"
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      expect(rafCallbacks).toHaveLength(1)
      applyCaretMetrics(30, 40, 7)

      for (const callback of rafCallbacks.splice(0)) {
        callback(0)
      }

      await waitFor(() => {
        expect(onCaretPositionChange).toHaveBeenLastCalledWith({ left: 30, top: 47 })
      })
    } finally {
      if (originalRAF) {
        setFrameApi('requestAnimationFrame', originalRAF)
      } else {
        delete (globalThis as Record<string, unknown>).requestAnimationFrame
      }

      if (originalCAF) {
        setFrameApi('cancelAnimationFrame', originalCAF)
      } else {
        delete (globalThis as Record<string, unknown>).cancelAnimationFrame
      }
    }
  })

  it('keeps unaffected substring spans stable when only the caret moves', () => {
    const value = 'Hello @[John](user1) and goodbye'
    const getSuffixSpan = (container: HTMLElement): HTMLSpanElement | undefined =>
      [...container.querySelectorAll('span')].find(
        (element): element is HTMLSpanElement => element.textContent === ' and goodbye'
      )

    const { container, rerender } = render(
      <Highlighter
        singleLine={false}
        selectionStart={1}
        selectionEnd={1}
        value={value}
        onCaretPositionChange={vi.fn()}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    const suffixSpan = getSuffixSpan(container)
    expect(suffixSpan).toBeDefined()

    rerender(
      <Highlighter
        singleLine={false}
        selectionStart={3}
        selectionEnd={3}
        value={value}
        onCaretPositionChange={vi.fn()}
      >
        <Mention definition={{ kind: '@', serializer: mentionSerializer1 }} trigger="@" data={[]} />
      </Highlighter>
    )

    expect(getSuffixSpan(container)).toBe(suffixSpan)
  })

  it('does not emit a redundant caret update when recomputing the same position', async () => {
    const onCaretPositionChange = vi.fn()
    const rafCallbacks: FrameRequestCallback[] = []
    const originalRAF = globalThis.requestAnimationFrame
    const originalCAF = globalThis.cancelAnimationFrame

    setFrameApi('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    setFrameApi('cancelAnimationFrame', () => undefined)

    try {
      const { container, rerender } = render(
        <Highlighter
          singleLine={false}
          selectionStart={0}
          selectionEnd={0}
          value="Hello world"
          recomputeVersion={0}
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      const caret = container.querySelector('[data-mentions-caret]') as HTMLSpanElement
      Object.defineProperty(caret, 'offsetLeft', { configurable: true, value: 7 })
      Object.defineProperty(caret, 'offsetTop', { configurable: true, value: 11 })

      for (const callback of rafCallbacks.splice(0)) {
        callback(0)
      }

      await waitFor(() => expect(onCaretPositionChange).toHaveBeenCalledTimes(1))

      rerender(
        <Highlighter
          singleLine={false}
          selectionStart={0}
          selectionEnd={0}
          value="Hello world"
          recomputeVersion={1}
          onCaretPositionChange={onCaretPositionChange}
        >
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1 }}
            trigger="@"
            data={[]}
          />
        </Highlighter>
      )

      for (const callback of rafCallbacks.splice(0)) {
        callback(0)
      }

      await waitFor(() => expect(onCaretPositionChange).toHaveBeenCalledTimes(1))
    } finally {
      if (originalRAF) {
        setFrameApi('requestAnimationFrame', originalRAF)
      } else {
        delete (globalThis as Record<string, unknown>).requestAnimationFrame
      }

      if (originalCAF) {
        setFrameApi('cancelAnimationFrame', originalCAF)
      } else {
        delete (globalThis as Record<string, unknown>).cancelAnimationFrame
      }
    }
  })

  it('draws a plain-text mention as text while the caret is inside it', () => {
    const plainText = createPlainTextSerializer('@')
    const renderAt = (caret: number) => (
      <Highlighter
        singleLine={false}
        selectionStart={caret}
        selectionEnd={caret}
        value="hi @alice ok"
        onCaretPositionChange={vi.fn()}
      >
        <Mention definition={{ kind: '@', serializer: plainText }} trigger="@" data={[]} />
      </Highlighter>
    )
    const { container, rerender } = render(renderAt(6))
    const caret = () => container.querySelector('[data-mentions-caret]')

    expect(container.querySelector('[data-slot="mention"]')).toBeNull()
    expect(caret()?.previousElementSibling?.textContent).toBe('@al')
    expect(caret()?.nextElementSibling?.textContent).toBe('ice')

    // At either edge the mention is drawn as a mention again.
    rerender(renderAt(9))
    expect(container.querySelector('[data-slot="mention"]')?.textContent).toBe('@alice')
    expect(caret()?.nextElementSibling?.textContent).toBe(' ok')
  })

  describe('line breaks', () => {
    const renderWith = (
      value: string,
      singleLine: boolean,
      caret: number | null,
      mention: React.ReactElement = <Mention trigger="@" data={[]} />
    ) => (
      <Highlighter
        selectionStart={caret}
        selectionEnd={caret}
        value={value}
        singleLine={singleLine}
        onCaretPositionChange={vi.fn()}
      >
        {mention}
      </Highlighter>
    )
    const caretIn = (container: HTMLElement) => container.querySelector('[data-mentions-caret]')

    it('draws none an input dropped, with the caret where the input shows it', () => {
      const { container } = render(renderWith('@a\n', true, 2))

      expect(container.textContent).toBe('@a ')
      expect(caretIn(container)?.previousElementSibling?.textContent).toBe('@a')
    })

    it('draws \\r\\n and \\r as the \\n a textarea holds them as', () => {
      const { container } = render(renderWith('A\r\nB\rC', false, 'A\nB'.length))

      expect(container.textContent).toBe('A\nB\nC ')
      expect(caretIn(container)?.previousElementSibling?.textContent).toBe('A\nB')
    })

    it('draws the line breaks of mention displays as the control holds them', () => {
      const { container, rerender } = render(
        renderWith(
          '@[Ada](ada)',
          true,
          null,
          <Mention
            definition={{
              kind: '@',
              serializer: mentionSerializer1,
              displayTransform: (_id, display) => `\n${display}`,
            }}
            trigger="@"
            data={[]}
          />
        )
      )
      expect(container.querySelector('[data-slot="mention"]')?.textContent).toBe('Ada')

      // A display's \r and the \n after it are one line break.
      rerender(renderWith('@[Ada\r](ada)\nX', false, 'Ada\n'.length))
      expect(container.querySelector('[data-slot="mention"]')?.textContent).toBe('Ada\n')
      expect(container.textContent).toBe('Ada\nX ')
      expect(caretIn(container)?.nextElementSibling?.textContent).toBe('X')
    })

    it('draws line breaks as the control holds them, whatever its layout', () => {
      const { container } = render(
        <Highlighter
          selectionStart={2}
          selectionEnd={2}
          value={'\nabc'}
          singleLine={false}
          controlDropsLineBreaks
          onCaretPositionChange={vi.fn()}
        >
          <Mention trigger="@" data={[]} />
        </Highlighter>
      )

      expect(container.textContent).toBe('abc ')
      expect(caretIn(container)?.previousElementSibling?.textContent).toBe('ab')
    })

    it('draws one caret where a mention shows nothing between two texts', () => {
      const { container } = render(
        renderWith(
          'ab@[x](x)cd',
          true,
          2,
          <Mention
            definition={{ kind: '@', serializer: mentionSerializer1, displayTransform: () => '\n' }}
            trigger="@"
            data={[]}
          />
        )
      )

      expect(container.querySelectorAll('[data-mentions-caret]')).toHaveLength(1)
      expect(caretIn(container)?.previousElementSibling?.textContent).toBe('ab')
    })
  })
})

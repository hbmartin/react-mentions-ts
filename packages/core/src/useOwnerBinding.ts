import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { Document } from './engine/document'
import { selection } from './engine/edits'
import { reconcile, type BoundFrame, type Pending, type Proposal } from './engine/adapter'
import type { InputElement, MentionsInputState } from './types'
import type { SetMentionsInputState } from './MentionsInputState'
import { isFocused } from './utils/shadowRoot'
import { useEventCallback } from './utils/useEventCallback'

// Minimal ambient shape so browser-only tsconfigs checking source do not need `@types/node`,
// while keeping the literal `process.env.NODE_ENV` check that bundlers statically replace.
declare const process: { readonly env: { readonly NODE_ENV?: string } }

const DROPPED_CARET_WARNING =
  'MentionsInput: after onMentionsChange, `value` was set to something that keeps neither the ' +
  'text before the caret nor the text after it, so the caret was not restored and is where the ' +
  'browser left it. Store `change.value` as it is and transform it later, for example on blur ' +
  'or submit, or set the selection yourself after the update. Shown once per input, in ' +
  'development only. See https://github.com/hbmartin/react-mentions-ts#onmentionschange-payload'

export function useOwnerBinding(
  doc: Document,
  singleLine: boolean,
  inputRef: RefObject<InputElement | null>,
  state: Pick<MentionsInputState, 'selectionStart' | 'selectionEnd'>,
  setState: SetMentionsInputState
) {
  const committed = useRef<BoundFrame | null>(null)
  const pending = useRef<Pending | null>(null)
  const warned = useRef(false)
  const observed = pending.current
  const range =
    state.selectionStart === null || state.selectionEnd === null
      ? null
      : selection(state.selectionStart, state.selectionEnd)
  const { type, frame, restore, dropped, answered } = reconcile(
    committed.current,
    observed,
    doc,
    singleLine,
    range
  )
  // Commands in a single React batch advance the proposed frame. The owner
  // still gets one proposal per edit and may reject the entire chain.
  const nextCommand = useEventCallback((input: InputElement) => {
    const last = pending.current
    return last?.target === input && last.base === frame.view ? last.change : null
  })
  const propose = useEventCallback((change: Proposal, target: InputElement) => {
    pending.current = { base: frame.view, change, target }
    return () =>
      inputRef.current === target &&
      (pending.current?.change === change || committed.current?.view === change.view)
  })
  // A command that changes no text still moves the caret of the batch awaiting the
  // owner, so the next command reads it and the echo restores it. No proposal is made.
  // The caller checks that the command was computed from that batch's last view.
  const advanceSelection = useEventCallback(
    (moved: Proposal['selection'], target: InputElement): void => {
      const change = nextCommand(target)
      if (change) {
        pending.current = {
          base: frame.view,
          change: { ...change, selection: moved, restoreSelection: true },
          target,
        }
      }
    }
  )
  useLayoutEffect(function syncOwnerBinding() {
    committed.current = frame
    if (pending.current !== observed) {
      return
    }
    pending.current = null
    const input = inputRef.current
    if (!input || type === 'reuse') {
      return
    }
    const focused = isFocused(input)
    if (
      restore &&
      observed?.target === input &&
      focused &&
      input.value === frame.view.text &&
      (type === 'echo' ||
        input.selectionStart !== restore.start ||
        input.selectionEnd !== restore.end)
    ) {
      input.setSelectionRange(restore.start, restore.end)
      if (type === 'echo') {
        return
      }
    }
    if (
      type === 'echo' &&
      observed?.target === input &&
      frame.selection?.start === observed.change.selection.start &&
      frame.selection.end === observed.change.selection.end
    ) {
      return
    }
    // Observe the DOM after React has installed the owner's value. Later
    // layout effects can use this selection immediately, before a rerender.
    const actual = focused ? selection(input.selectionStart ?? 0, input.selectionEnd ?? 0) : null
    committed.current = { view: frame.view, selection: actual }
    try {
      // The owner answered an edit with a value of its own that keeps neither side of the
      // caret, which is not where the edit left it. An emptied field, as after a submit, has
      // one place for a caret. A bundler removes this block from a production build.
      if (
        process.env.NODE_ENV !== 'production' &&
        !warned.current &&
        dropped === true &&
        actual &&
        observed?.target === input &&
        doc.value !== '' &&
        (actual.start !== observed.change.selection.start ||
          actual.end !== observed.change.selection.end)
      ) {
        const { view } = frame
        // Defer past parent layout effects and synchronous calls after flushSync so owners
        // that restore the selection themselves do not trigger a false warning.
        queueMicrotask(() => {
          if (
            warned.current ||
            inputRef.current !== input ||
            committed.current?.view !== view ||
            !isFocused(input)
          ) {
            return
          }
          const after = selection(input.selectionStart ?? 0, input.selectionEnd ?? 0)
          if (after.start === actual.start && after.end === actual.end) {
            warned.current = true
            console.warn(DROPPED_CARET_WARNING)
          }
        })
      }
    } catch {
      // No bundler and no `process`: nothing says this is development.
    }
    if (
      actual?.start !== frame.selection?.start ||
      actual?.end !== frame.selection?.end ||
      type === 'reject' ||
      (!actual && range)
    ) {
      setState({ selectionStart: actual?.start ?? null, selectionEnd: actual?.end ?? null })
    }
  })
  return {
    frame,
    committed,
    propose,
    advanceSelection,
    nextCommand,
    rejected: type === 'reject',
    carriedRefresh:
      restore !== null && answered?.queries === 'refresh' && restore.start === restore.end,
    answered: answered ?? null,
  }
}

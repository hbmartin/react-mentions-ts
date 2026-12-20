import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { Document } from './engine/document'
import { selection } from './engine/edits'
import { reconcile, type BoundFrame, type Pending, type Proposal } from './engine/adapter'
import type { InputElement, MentionsInputState } from './types'
import type { SetMentionsInputState } from './MentionsInputState'
import { useEventCallback } from './utils/useEventCallback'

export function useOwnerBinding<Extra extends Record<string, unknown>>(
  doc: Document,
  singleLine: boolean,
  inputRef: RefObject<InputElement | null>,
  state: Pick<MentionsInputState<Extra>, 'selectionStart' | 'selectionEnd'>,
  setState: SetMentionsInputState<Extra>
) {
  const committed = useRef<BoundFrame | null>(null)
  const pending = useRef<Pending | null>(null)
  const observed = pending.current
  const range =
    state.selectionStart === null || state.selectionEnd === null
      ? null
      : selection(state.selectionStart, state.selectionEnd)
  const { type, frame, restore } = reconcile(committed.current, observed, doc, singleLine, range)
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
  // owner, so the next command reads it and the echo restores it. No proposal is
  // made. The check reports whether a later edit was made since.
  const advanceSelection = useEventCallback(
    (range: Proposal['selection'], target: InputElement) => {
      const last = pending.current
      if (last?.target === target && last.base === frame.view) {
        pending.current = {
          ...last,
          change: { ...last.change, selection: range, restoreSelection: true },
        }
      }
      const current = pending.current
      return () => pending.current === current
    }
  )
  useLayoutEffect(() => {
    committed.current = frame
    if (pending.current !== observed) {
      return
    }
    pending.current = null
    const input = inputRef.current
    if (!input || type === 'reuse') {
      return
    }
    const focused = input.ownerDocument.activeElement === input
    if (
      type === 'echo' &&
      observed?.target === input &&
      restore &&
      focused &&
      input.value === frame.view.text
    ) {
      input.setSelectionRange(restore.start, restore.end)
      return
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
    if (
      actual?.start !== frame.selection?.start ||
      actual?.end !== frame.selection?.end ||
      type === 'reject' ||
      (!actual && range)
    ) {
      setState({ selectionStart: actual?.start ?? null, selectionEnd: actual?.end ?? null })
    }
  })
  return { frame, committed, propose, advanceSelection, nextCommand, rejected: type === 'reject' }
}

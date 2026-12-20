import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { Projection } from './engine/document'
import { reconcile, type Pending, type Proposal } from './engine/adapter'
import type { InputElement, MentionsInputState } from './types'
import type { SetMentionsInputState } from './MentionsInputState'
import { useEventCallback } from './utils/useEventCallback'

export function useOwnerBinding<Extra extends Record<string, unknown>>(
  projection: Projection,
  inputRef: RefObject<InputElement | null>,
  state: Pick<MentionsInputState<Extra>, 'selectionStart' | 'selectionEnd'>,
  setState: SetMentionsInputState<Extra>
) {
  const previous = useRef<Projection | null>(null)
  const pending = useRef<Pending | null>(null)
  const observed = pending.current
  const decision = reconcile(previous.current, observed, projection)
  const propose = useEventCallback((change: Proposal, target: InputElement) => {
    pending.current = { base: projection, change, target }
  })
  useLayoutEffect(() => {
    previous.current = projection
    if (pending.current !== observed) {
      return
    }
    pending.current = null
    const input = inputRef.current
    if (!input || decision === 'reuse') {
      return
    }
    if (
      decision === 'echo' &&
      observed?.target === input &&
      observed.change.selection.start === state.selectionStart &&
      observed.change.selection.end === state.selectionEnd
    ) {
      const { selection, restoreSelection } = observed.change
      if (
        restoreSelection &&
        input.value === projection.text &&
        input.ownerDocument.activeElement === input
      ) {
        input.setSelectionRange(selection.start, selection.end)
      }
      return
    }
    if (input.ownerDocument.activeElement === input) {
      setState({ selectionStart: input.selectionStart, selectionEnd: input.selectionEnd })
    }
  })
  return { propose, rejected: decision === 'reject' }
}

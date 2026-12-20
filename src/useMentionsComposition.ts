import { useRef } from 'react'
import type React from 'react'
import type { CompositionEvent as ReactCompositionEvent } from 'react'
import type { InputElement, MentionsInputState } from './types'
import { useEventCallback } from './utils/useEventCallback'

interface SelectionRange {
  start: number
  end: number
}

export interface NativeInputEvent {
  data?: string | null
  inputType?: string
  isComposing?: boolean
}

interface MentionsCompositionChange {
  isCompositionInput: boolean
  selectionStartBefore: number
  selectionEndBefore: number
  selectionEndAfter: number
}

interface ResolveMentionsCompositionChangeArgs {
  nativeEvent: NativeInputEvent
  wasComposing: boolean
  compositionSelection: SelectionRange | null
  stateSelectionStart: number | null
  stateSelectionEnd: number | null
  targetSelectionStart: number | null
  targetSelectionEnd: number | null
}

interface UseMentionsCompositionArgs<Extra extends Record<string, unknown>> {
  stateRef: React.RefObject<MentionsInputState<Extra>>
  inputElementRef: React.RefObject<InputElement | null>
}

export const resolveMentionsCompositionChange = ({
  nativeEvent,
  wasComposing,
  compositionSelection,
  stateSelectionStart,
  stateSelectionEnd,
  targetSelectionStart,
  targetSelectionEnd,
}: ResolveMentionsCompositionChangeArgs): MentionsCompositionChange => {
  const isCompositionInput =
    wasComposing ||
    nativeEvent.isComposing === true ||
    nativeEvent.inputType === 'insertCompositionText'
  let selectionStartBefore =
    (isCompositionInput ? compositionSelection?.start : undefined) ?? stateSelectionStart
  if (selectionStartBefore === null) {
    selectionStartBefore = targetSelectionStart ?? 0
  }

  let selectionEndBefore =
    (isCompositionInput ? compositionSelection?.end : undefined) ?? stateSelectionEnd
  if (selectionEndBefore === null) {
    selectionEndBefore = targetSelectionEnd ?? selectionStartBefore
  }

  const selectionEndAfter = targetSelectionEnd ?? selectionEndBefore
  return {
    isCompositionInput,
    selectionStartBefore,
    selectionEndBefore,
    selectionEndAfter,
  }
}

export const useMentionsComposition = <Extra extends Record<string, unknown>>({
  stateRef,
  inputElementRef,
}: UseMentionsCompositionArgs<Extra>) => {
  const isComposingRef = useRef(false)
  const compositionSelectionRef = useRef<SelectionRange | null>(null)

  const resolveChange = useEventCallback(
    (nativeEvent: NativeInputEvent, target: InputElement): MentionsCompositionChange => {
      const wasComposing = isComposingRef.current
      if (typeof nativeEvent.isComposing === 'boolean') {
        isComposingRef.current = nativeEvent.isComposing
      }

      return resolveMentionsCompositionChange({
        nativeEvent,
        wasComposing,
        compositionSelection: compositionSelectionRef.current,
        stateSelectionStart: stateRef.current.selectionStart,
        stateSelectionEnd: stateRef.current.selectionEnd,
        targetSelectionStart: target.selectionStart,
        targetSelectionEnd: target.selectionEnd,
      })
    }
  )

  const updateSelection = useEventCallback((start: number, end: number): void => {
    compositionSelectionRef.current = { start, end }
  })

  const handleCompositionStart = useEventCallback(
    (event?: ReactCompositionEvent<InputElement>): void => {
      const input = event?.currentTarget ?? inputElementRef.current
      const selectionStart = input?.selectionStart ?? stateRef.current.selectionStart ?? 0
      const selectionEnd = input?.selectionEnd ?? stateRef.current.selectionEnd ?? selectionStart

      compositionSelectionRef.current = {
        start: selectionStart,
        end: selectionEnd,
      }
      isComposingRef.current = true
    }
  )

  const handleCompositionEnd = useEventCallback((): void => {
    isComposingRef.current = false
    compositionSelectionRef.current = null
  })

  return {
    isComposingRef,
    compositionSelectionRef,
    resolveChange,
    updateSelection,
    handleCompositionStart,
    handleCompositionEnd,
  }
}

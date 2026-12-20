import { useState } from 'react'
import type { MentionsInputState } from './types'
import { useCommittedRef, useEventCallback } from './utils/useEventCallback'

export type MentionsInputStatePatch<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> = Partial<MentionsInputState<Extra>>

export type MentionsInputStateUpdate<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> =
  | MentionsInputStatePatch<Extra>
  | ((prevState: MentionsInputState<Extra>) => MentionsInputStatePatch<Extra>)

export type SetMentionsInputState<Extra extends Record<string, unknown> = Record<string, unknown>> =
  (update: MentionsInputStateUpdate<Extra>) => void

const createInitialMentionsInputState = <
  Extra extends Record<string, unknown> = Record<string, unknown>,
>(): MentionsInputState<Extra> => ({
  selectionStart: null,
  selectionEnd: null,
  caretPosition: null,
  suggestionsPosition: {},
  inlineSuggestionPosition: null,
  highlighterRecomputeVersion: 0,
  generatedId: null,
})

export const useMentionsInputState = <
  Extra extends Record<string, unknown> = Record<string, unknown>,
>() => {
  const [state, setReactState] = useState<MentionsInputState<Extra>>(() =>
    createInitialMentionsInputState<Extra>()
  )
  const stateRef = useCommittedRef(state)

  const setState = useEventCallback((update: MentionsInputStateUpdate<Extra>) => {
    setReactState((prevState) => {
      const patch = typeof update === 'function' ? update(prevState) : update
      return {
        ...prevState,
        ...patch,
      }
    })
  })

  return {
    state,
    stateRef,
    setState,
  }
}

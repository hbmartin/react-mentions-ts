import { useState } from 'react'
import type { MentionsInputState } from './types'
import { useCommittedRef, useEventCallback } from './utils/useEventCallback'

export type MentionsInputStatePatch = Partial<MentionsInputState>

export type MentionsInputStateUpdate =
  | MentionsInputStatePatch
  | ((prevState: MentionsInputState) => MentionsInputStatePatch)

export type SetMentionsInputState = (update: MentionsInputStateUpdate) => void

const createInitialMentionsInputState = (): MentionsInputState => ({
  selectionStart: null,
  selectionEnd: null,
  suggestionsPosition: {},
  inlineSuggestionPosition: null,
  highlighterRecomputeVersion: 0,
  generatedId: null,
})

export const useMentionsInputState = () => {
  const [state, setReactState] = useState<MentionsInputState>(() =>
    createInitialMentionsInputState()
  )
  const stateRef = useCommittedRef(state)

  const setState = useEventCallback((update: MentionsInputStateUpdate) => {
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

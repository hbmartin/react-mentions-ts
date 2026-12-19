import { useEffect, useRef } from 'react'
import { areMentionConfigsEqual } from './MentionsInputChildren'
import { createMentionSelectionContext, deriveMentionValueSnapshot } from './MentionsInputDerived'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import { computeMentionSelectionDetails, getMentionSelectionMap } from './MentionsInputSelection'
import type { MentionSelectionState, MentionsInputProps, PreparedMentionChildConfig } from './types'
import { areMentionSelectionsEqual } from './utils/areMentionSelectionsEqual'

interface UseMentionSelectionChangeArgs<Extra extends Record<string, unknown>> {
  props: MentionsInputProps<Extra>
  /** Whether the control drops line breaks, which moves the plain text's offsets. */
  singleLine: boolean
  /** The selection as the control holds it, which tells whether it moved. */
  controlSelection: readonly [start: number | null, end: number | null]
  /** The same selection in the plain text's offsets, as the mentions are. */
  selectionStart: number | null
  selectionEnd: number | null
  config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
  currentSnapshot: MentionValueSnapshot<Extra>
  getCurrentSnapshot: (
    value?: string,
    config?: ReadonlyArray<PreparedMentionChildConfig<Extra>>
  ) => MentionValueSnapshot<Extra>
}

interface PreviousSelectionCommit<Extra extends Record<string, unknown>> {
  value: string
  config: PreparedMentionChildConfig<Extra>[]
  singleLine: boolean
  controlSelection: readonly [start: number | null, end: number | null]
  selectionStart: number | null
  selectionEnd: number | null
}

export const useMentionSelectionChange = <Extra extends Record<string, unknown>>({
  props,
  singleLine,
  controlSelection,
  selectionStart,
  selectionEnd,
  config,
  currentSnapshot,
  getCurrentSnapshot,
}: UseMentionSelectionChangeArgs<Extra>) => {
  const previousCommitRef = useRef<PreviousSelectionCommit<Extra>>({
    value: props.value ?? '',
    config: [...config],
    singleLine,
    controlSelection,
    selectionStart,
    selectionEnd,
  })

  const currentMentionSelectionMap: Record<string, MentionSelectionState> =
    selectionStart === null || selectionEnd === null
      ? {}
      : getMentionSelectionMap(currentSnapshot.mentions, config, selectionStart, selectionEnd)

  useEffect(() => {
    const previousCommit = previousCommitRef.current
    // Where the value's line endings change alone, the plain text's offsets move and the
    // control's selection does not.
    const selectionPositionsChanged =
      controlSelection[0] !== previousCommit.controlSelection[0] ||
      controlSelection[1] !== previousCommit.controlSelection[1]
    const currentValue = props.value ?? ''
    const configChanged = !areMentionConfigsEqual(previousCommit.config, config)
    // A control that now drops line breaks, or no longer does, reads the same caret elsewhere
    // in the plain text, as a change of value may.
    const valueChanged =
      currentValue !== previousCommit.value ||
      configChanged ||
      singleLine !== previousCommit.singleLine
    const currentValueSnapshot = getCurrentSnapshot(currentValue, config)

    if ((selectionPositionsChanged || valueChanged) && props.onMentionSelectionChange) {
      const currentSelection = computeMentionSelectionDetails<Extra>(
        currentValueSnapshot.mentions,
        config,
        selectionStart,
        selectionEnd
      )
      let shouldEmit = selectionPositionsChanged

      if (!shouldEmit && valueChanged) {
        const previousSnapshot = deriveMentionValueSnapshot<Extra>(
          previousCommit.value,
          previousCommit.config
        )
        const previousSelection = computeMentionSelectionDetails<Extra>(
          previousSnapshot.mentions,
          previousCommit.config,
          previousCommit.selectionStart,
          previousCommit.selectionEnd
        )
        shouldEmit = !areMentionSelectionsEqual(
          previousSelection.selections,
          currentSelection.selections
        )
      }

      if (shouldEmit) {
        const selectionMentionIds = currentSelection.selections.map((selection) => selection.id)
        const selectionContext = createMentionSelectionContext(
          currentValue,
          currentValueSnapshot,
          selectionMentionIds
        )
        props.onMentionSelectionChange(currentSelection.selections, selectionContext)
      }
    }

    previousCommitRef.current = {
      value: currentValue,
      config: [...config],
      singleLine,
      controlSelection,
      selectionStart,
      selectionEnd,
    }
  })

  return {
    currentMentionSelectionMap,
  }
}

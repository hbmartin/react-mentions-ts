import { useEffect, useRef } from 'react'
import { contextFor } from './engine/adapter'
import type { Document } from './engine/document'
import { computeMentionSelectionDetails } from './MentionsInputSelection'
import type { InputElement, MentionsInputProps } from './types'
import { areMentionSelectionsEqual } from './utils/areMentionSelectionsEqual'

export const useMentionSelectionChange = <Extra extends Record<string, unknown>>({
  props,
  inputElementRef,
  controlSelection,
  selectionStart,
  selectionEnd,
  currentSnapshot,
}: {
  props: MentionsInputProps<Extra>
  inputElementRef: React.RefObject<InputElement | null>
  controlSelection: readonly [number | null, number | null]
  selectionStart: number | null
  selectionEnd: number | null
  currentSnapshot: Document
}) => {
  const { selectionMap, selections } = computeMentionSelectionDetails(
    currentSnapshot.occurrences,
    selectionStart,
    selectionEnd
  )
  const previous = useRef({ controlSelection, selections })
  useEffect(() => {
    const input = inputElementRef.current
    if (
      input !== null &&
      controlSelection[0] !== null &&
      input.ownerDocument.activeElement === input &&
      (input.selectionStart !== controlSelection[0] || input.selectionEnd !== controlSelection[1])
    ) {
      return
    }
    const last = previous.current
    previous.current = { controlSelection, selections }
    if (
      controlSelection[0] !== last.controlSelection[0] ||
      controlSelection[1] !== last.controlSelection[1] ||
      !areMentionSelectionsEqual(last.selections, selections)
    ) {
      props.onMentionSelectionChange?.(selections, contextFor(currentSnapshot))
    }
  })
  return { currentMentionSelectionMap: selectionMap }
}

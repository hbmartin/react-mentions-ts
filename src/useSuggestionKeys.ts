import type { KeyboardEvent } from 'react'
import type { InputElement, MentionsInputProps } from './types'
import type { useSuggestionsQuery } from './useSuggestionsQuery'
import type { useMentionsEditing } from './useMentionsEditing'
import { useEventCallback } from './utils/useEventCallback'
const KEY = {
  TAB: 'Tab',
  RETURN: 'Enter',
  ESC: 'Escape',
  RIGHT: 'ArrowRight',
  UP: 'ArrowUp',
  DOWN: 'ArrowDown',
} as const

export function useSuggestionKeys<Extra extends Record<string, unknown>>(
  props: MentionsInputProps<Extra>,
  suggestionsQuery: ReturnType<typeof useSuggestionsQuery<Extra>>,
  editing: ReturnType<typeof useMentionsEditing<Extra>>,
  list: HTMLUListElement | null
) {
  const handleKeyDown = useEventCallback((event: KeyboardEvent<InputElement>): void => {
    const { key } = event
    const pass = () => props.onKeyDown?.(event)
    if (
      !suggestionsQuery.active ||
      editing.isComposingRef.current ||
      event.nativeEvent.isComposing
    ) {
      pass()
      return
    }
    const inline = suggestionsQuery.inline
    const entry = suggestionsQuery.getFocusedSuggestionEntry()
    if (key === KEY.ESC) {
      if (inline && entry) {
        suggestionsQuery.shiftFocus(1)
      } else {
        editing.dismiss()
      }
    } else if (
      !entry ||
      (!inline &&
        (list?.isConnected !== true ||
          list.children.item(suggestionsQuery.focusIndex)?.getAttribute('aria-selected') !==
            'true'))
    ) {
      pass()
      return
    } else if (!inline && (key === KEY.UP || key === KEY.DOWN)) {
      suggestionsQuery.shiftFocus(key === KEY.DOWN ? 1 : -1)
    } else if (
      key === KEY.RETURN ||
      (key === KEY.TAB && !event.shiftKey) ||
      (inline && key === KEY.RIGHT)
    ) {
      if (!editing.addMention(entry.result, entry.queryInfo)) {
        pass()
        return
      }
    } else {
      pass()
      return
    }
    event.preventDefault()
    event.stopPropagation()
  })

  return handleKeyDown
}

import { useRef, useState, type KeyboardEvent } from 'react'
import type { InputElement, MentionsInputProps } from './types'
import type { FlattenedSuggestion } from './utils/flattenSuggestions'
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
  editing: ReturnType<typeof useMentionsEditing<Extra>>
) {
  const mounted = useRef<{ option: HTMLLIElement; row: FlattenedSuggestion<Extra> } | null>(null)
  const [hasOption, setHasOption] = useState(false)
  const onFocusedOption = useEventCallback(
    (option: HTMLLIElement | null, row: FlattenedSuggestion<Extra>) => {
      if (option) {
        mounted.current = { option, row }
        setHasOption(true)
      } else if (mounted.current?.row === row) {
        mounted.current = null
        // A move transfers the ref between rows in the same commit. Invalidate
        // keys immediately, publish a visibility change only for a real detach.
        queueMicrotask(() => {
          if (!mounted.current) {
            setHasOption(false)
          }
        })
      }
    }
  )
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
    const modified = event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
    const entry = suggestionsQuery.getFocusedSuggestionEntry()
    const current = mounted.current
    if (key === KEY.ESC) {
      if (inline && entry) {
        suggestionsQuery.shiftFocus(1)
      } else {
        editing.dismiss()
      }
    } else if (
      !entry ||
      (!inline &&
        (current?.row !== entry ||
          !current.option.isConnected ||
          current.option.getAttribute('aria-selected') !== 'true' ||
          current.option.id !== event.currentTarget.getAttribute('aria-activedescendant') ||
          current.option.closest('[role="listbox"]')?.id !==
            event.currentTarget.getAttribute('aria-controls')))
    ) {
      pass()
      return
    } else if (!inline && (key === KEY.UP || key === KEY.DOWN)) {
      suggestionsQuery.shiftFocus(key === KEY.DOWN ? 1 : -1)
    } else if (
      key === KEY.RETURN ||
      (key === KEY.TAB && !event.shiftKey) ||
      (inline && key === KEY.RIGHT && !modified)
    ) {
      const picked = editing.addMention(entry.result, entry.queryInfo)
      if (
        picked === false ||
        (picked === 'rejected' && (modified || props.rejectedPickKey === 'native'))
      ) {
        pass()
        return
      }
      // The key is spent, so a select event still owed for this caret must not reopen the
      // list: the next Tab would pick the same row again instead of moving focus.
      if (picked === 'rejected') {
        editing.dismiss()
      }
    } else {
      pass()
      return
    }
    event.preventDefault()
    event.stopPropagation()
  })

  return { handleKeyDown, onFocusedOption, hasOption }
}

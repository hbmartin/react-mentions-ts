import { eventFor, type Proposal } from './engine/adapter'
import { useRef } from 'react'
import type {
  ChangeEvent,
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  SyntheticEvent,
} from 'react'
import { edit, copy, selection, type Frame, type EditResult } from './engine/edits'
import { toControl, toPlain, type Projection } from './engine/document'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import type { MentionsInputStatePatch, SetMentionsInputState } from './MentionsInputState'
import type {
  InputElement,
  MentionsInputProps,
  MentionsInputState,
  PreparedMentionChildConfig,
  QueryInfo,
  SuggestionDataItem,
} from './types'
import { getMentionsAndPlainText } from './utils'
import { toControlText } from './utils/controlText'
import { clipboardHtml, extractMentionsMarkupFromHtml } from './utils/mentionsClipboard'
import type { useMentionsComposition, NativeInputEvent } from './useMentionsComposition'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'
import { useCommittedRef, useEventCallback } from './utils/useEventCallback'

interface UseMentionsEditingArgs<Extra extends Record<string, unknown>> {
  ownerDocument: Document | undefined
  composition: ReturnType<typeof useMentionsComposition<Extra>>
  propose: (change: Proposal, target: InputElement) => () => boolean
  advanceSelection: (range: Proposal['selection'], target: InputElement) => void
  nextCommand: (target: InputElement) => Proposal | null
  projection: Projection
  props: MentionsInputProps<Extra>
  stateRef: React.RefObject<MentionsInputState<Extra>>
  setState: SetMentionsInputState<Extra>
  inputElementRef: React.RefObject<InputElement | null>
  config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
  acceptRow: (query: QueryInfo, item: SuggestionDataItem<Extra>, caret: number) => EditResult<Extra>
  cacheSnapshot: (snapshot: MentionValueSnapshot<Extra>) => void
  updateMentionsQueries: (view: Projection, caret: number, reason: 'edit' | 'move') => void
  clearSuggestions: (extraPatch?: MentionsInputStatePatch<Extra>) => void
  requestHighlighterScrollSync: () => void
}

// The rejections that come from a mention's serializer: they go to reportError.
const reported = (reason: string): boolean =>
  reason === 'serializer' || reason === 'unreadable-pick'

const getTrustedClipboardMarkup = <Extra extends Record<string, unknown>>(
  markup: string,
  plainText: string,
  config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
): string | null => {
  if (markup.length === 0) {
    return null
  }

  // The plain text is what the source control showed: a textarea holds `\r\n` and `\r` as
  // `\n`, and an input drops line breaks.
  const parsedPlainText = getMentionsAndPlainText(markup, config).plainText
  const copiedText = toControlText(plainText, false)

  return [false, true].some(
    (singleLine) => toControlText(parsedPlainText, singleLine) === copiedText
  )
    ? markup
    : null
}

const readPastedMentionsMarkup = <Extra extends Record<string, unknown>>(
  clipboardData: Pick<DataTransfer, 'getData'> | null | undefined,
  config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
): string => {
  if (!clipboardData) {
    return ''
  }

  const plainText = clipboardData.getData('text/plain')
  const customPayload = clipboardData.getData('text/react-mentions')
  if (customPayload.length > 0) {
    return customPayload
  }

  const htmlMarkup = extractMentionsMarkupFromHtml(clipboardData.getData('text/html'))
  if (htmlMarkup !== null) {
    const trustedHtmlMarkup = getTrustedClipboardMarkup(htmlMarkup, plainText, config)
    if (trustedHtmlMarkup !== null) {
      return trustedHtmlMarkup
    }
  }

  return plainText
}

export const useMentionsEditing = <Extra extends Record<string, unknown>>(
  args: UseMentionsEditingArgs<Extra>
) => {
  const argsRef = useCommittedRef(args)

  // A press can release outside the list (including a portalled list).
  const press = useRef<AbortController | null>(null)
  const release = useEventCallback(() => {
    press.current?.abort()
    press.current = null
  })
  // Suppress the native select echo until the text or caret changes.
  const dismissedRef = useRef<{ readonly controlText: string; readonly caret: number } | null>(null)
  const { composition } = args

  const frame = useEventCallback((readOnly = false, command = false): Frame<Extra> | null => {
    const { inputElementRef, props, projection, config } = argsRef.current
    const input = inputElementRef.current
    if (
      !input ||
      (!readOnly &&
        (input.disabled || input.readOnly || props.disabled === true || props.readOnly === true))
    ) {
      return null
    }
    const proposed = command ? argsRef.current.nextCommand(input) : null
    return {
      view: proposed?.view ?? projection,
      config,
      selection:
        proposed?.selection ?? selection(input.selectionStart ?? 0, input.selectionEnd ?? 0),
    }
  })

  const commit = useEventCallback(
    (before: Frame<Extra>, result: EditResult<Extra>, nativeEvent?: Event): boolean => {
      const {
        cacheSnapshot,
        inputElementRef,
        setState,
        props,
        updateMentionsQueries,
        clearSuggestions,
        requestHighlighterScrollSync,
      } = argsRef.current
      if (result.type === 'rejected') {
        if (result.reason !== 'stale') {
          clearSuggestions()
        }
        if (reported(result.reason)) {
          ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(result.error)
        }
        return false
      }
      if (result.type === 'unchanged') {
        if (result.queries === 'close') {
          dismiss()
          return true
        }
        const input = inputElementRef.current
        if (result.selection && input) {
          // The value stays, so no proposal reaches the owner: place the caret here,
          // and read the queries as any other paste or insertText does. A paste reads
          // the committed text, so an edit its onPaste handler made keeps its caret.
          const { start, end } = result.selection
          if (frame(true, true)?.view !== before.view) {
            return false
          }
          release()
          dismissedRef.current = null
          argsRef.current.advanceSelection(result.selection, input)
          input.setSelectionRange(start, end)
          // Like a change, only insertText takes focus, and only once the caret is
          // placed, so an onFocus handler's command reads it.
          if (result.cause?.type === 'insert-text') {
            input.focus()
          }
          // A field that lost focus, as an onPaste handler can make it, stays closed.
          // An onFocus handler's edit or caret, rendered already or not, stands.
          const next = frame(true, true)
          if (
            input.ownerDocument.activeElement === input &&
            next?.view === before.view &&
            next.selection.start === start &&
            next.selection.end === end
          ) {
            setState({ selectionStart: start, selectionEnd: end })
            updateMentionsQueries(before.view, end, 'edit')
          }
          return true
        }
        return false
      }
      const { doc, view, selection: range, cause, queries } = result
      const input = inputElementRef.current
      if (!input) {
        return false
      }
      release()
      const isCurrent = argsRef.current.propose(result, input)
      cacheSnapshot(doc)
      if (cause.type === 'pick' || cause.type === 'insert-text') {
        inputElementRef.current?.focus()
      }
      dismissedRef.current =
        cause.type === 'pick' ? { controlText: view.text, caret: range.end } : null
      const patch = {
        selectionStart: range.start,
        selectionEnd: range.end,
      }
      if (queries === 'close' || queries === 'suspend' || range.start !== range.end) {
        clearSuggestions(patch)
      } else {
        setState(patch)
      }
      // An owner can issue another command synchronously. Deliver each change
      // once, but only let the last proposal observe the resulting caret.
      props.onMentionsChange?.(eventFor(before.view.doc, result, nativeEvent))
      if (queries === 'refresh' && range.start === range.end && isCurrent()) {
        updateMentionsQueries(view, range.end, 'edit')
      }
      requestHighlighterScrollSync()
      return true
    }
  )

  const insertText = useEventCallback((text: string): void => {
    const before = frame(false, true)
    if (before) {
      commit(before, edit(before, { type: 'insert-text', text }))
    }
  })
  const saveSelectionToClipboard = useEventCallback(
    (event: ClipboardEvent, cut = false): boolean => {
      const before = frame(true)
      const fragment = before && copy(before, cut)
      if (!fragment || !event.clipboardData) {
        return false
      }
      event.clipboardData.setData('text/plain', fragment.text)
      event.clipboardData.setData('text/react-mentions', fragment.markup)
      event.clipboardData.setData(
        'text/html',
        clipboardHtml(before.view.doc, fragment.stored.start, fragment.stored.end)
      )
      return true
    }
  )
  const clipboard = useEventCallback(
    (event: ClipboardEvent, action: 'cut' | 'copy' | 'paste'): void => {
      if (event.target !== argsRef.current.inputElementRef.current || !event.clipboardData) {
        return
      }
      const before = frame(action === 'copy')
      if (!before) {
        return
      }
      if (action !== 'paste' && !saveSelectionToClipboard(event, action === 'cut')) {
        return
      }
      event.preventDefault()
      if (action === 'copy') {
        return
      }
      if (action === 'cut') {
        commit(before, edit(before, { type: 'cut' }), event)
        return
      }
      const text = readPastedMentionsMarkup(event.clipboardData, argsRef.current.config)
      commit(before, edit(before, { type: 'paste', text }), event)
    }
  )
  const handlePaste = useEventCallback((event: ClipboardEvent) => clipboard(event, 'paste'))
  const handleCopy = useEventCallback((event: ClipboardEvent) => clipboard(event, 'copy'))
  const handleCut = useEventCallback((event: ClipboardEvent) => clipboard(event, 'cut'))

  // Capture the pre-mutation control, not React's last selection event.
  // A canceled beforeinput cannot carry a range across a target or value change.
  const captured = useRef<{ input: InputElement; before: Frame<Extra>; event: Event } | null>(null)
  const capture = useEventCallback((event: Event) => {
    const input = argsRef.current.inputElementRef.current
    if (input && event.target === input) {
      const before = frame()
      const snapshot = before && before.view.text === input.value ? { input, before, event } : null
      captured.current = snapshot
      // A no-op has no matching input. Keep the range through native default
      // processing, but never lend it to a later task or a newer capture.
      setTimeout(() => {
        if (captured.current === snapshot) {
          captured.current = null
        }
      }, 0)
    }
  })

  const handleChange = useEventCallback((event: ChangeEvent<InputElement>): void => {
    const snapshot = captured.current
    captured.current = null
    const before = frame()
    if (!before) {
      return
    }
    const native = event.nativeEvent as NativeInputEvent
    const input = event.target
    const change = composition.resolveChange(native, input)
    const range =
      snapshot?.input === input &&
      snapshot.before.view === before.view &&
      !snapshot.event.defaultPrevented &&
      !change.isCompositionInput
        ? snapshot.before.selection
        : selection(change.selectionStartBefore, change.selectionEndBefore)
    const result = edit(
      { ...before, selection: range },
      {
        type: 'input',
        textAfter: input.value,
        selectionAfter: selection(
          input.selectionStart ?? change.selectionEndAfter,
          change.selectionEndAfter
        ),
        data: native.data,
        inputType: native.inputType,
        composing: composition.isComposingRef.current,
      }
    )
    if (change.isCompositionInput && result.type === 'changed') {
      const start = toControl(
        result.view,
        toPlain(result.doc, result.splice.inserted.start, 'start')
      )
      composition.updateSelection(start, result.selection.end)
    }
    commit(before, result, event.nativeEvent)
    argsRef.current.props.onChange?.(event)
  })
  const syncSelectionFromInput = useEventCallback(
    (reason: 'select' | 'selectionchange' = 'selectionchange'): void => {
      const {
        stateRef,
        setState,
        inputElementRef,
        projection,
        updateMentionsQueries,
        requestHighlighterScrollSync,
      } = argsRef.current
      const input = inputElementRef.current
      if (!input) {
        return
      }

      if (reason === 'selectionchange') {
        const ownerDocument = input.ownerDocument
        if (ownerDocument.activeElement !== input) {
          return
        }
      }

      const selectionStart = input.selectionStart ?? null
      const selectionEnd = input.selectionEnd ?? null
      const pending = captured.current?.before.selection
      if (
        pending &&
        input.value === projection.text &&
        (pending.start !== selectionStart || pending.end !== selectionEnd)
      ) {
        captured.current = null
      }
      const selectionChanged =
        selectionStart !== stateRef.current.selectionStart ||
        selectionEnd !== stateRef.current.selectionEnd

      if (reason === 'selectionchange' && !selectionChanged) {
        return
      }

      if (selectionChanged) {
        setState({
          selectionStart,
          selectionEnd,
        })
      }

      if (composition.isComposingRef.current) {
        return
      }

      if (selectionStart !== null && selectionStart === selectionEnd) {
        const dismissed = dismissedRef.current
        if (dismissed?.caret === selectionStart && dismissed.controlText === input.value) {
          return
        }
        dismissedRef.current = null
        if (input.value === projection.text) {
          updateMentionsQueries(projection, selectionStart, 'move')
        }
      } else {
        dismissedRef.current = null
        clearSuggestions()
      }

      requestHighlighterScrollSync()
    }
  )

  const handleSelect = useEventCallback((event: SyntheticEvent<InputElement>): void => {
    syncSelectionFromInput('select')
    argsRef.current.props.onSelect?.(event)
  })

  const handleBlur = useEventCallback((event: ReactFocusEvent<InputElement>): void => {
    captured.current = null
    const clickedSuggestion = press.current !== null
    release()

    if (!clickedSuggestion) {
      argsRef.current.clearSuggestions({
        selectionStart: null,
        selectionEnd: null,
      })
    }

    argsRef.current.requestHighlighterScrollSync()
    argsRef.current.props.onMentionBlur?.(event, clickedSuggestion)
    argsRef.current.props.onBlur?.(event)
  })

  const handleSuggestionsMouseDown = useEventCallback((event: ReactMouseEvent): void => {
    release()
    const doc = event.currentTarget.ownerDocument
    press.current = new AbortController()
    for (const name of ['pointercancel', 'pointerup', 'mouseup']) {
      doc.addEventListener(name, release, { capture: true, signal: press.current.signal })
    }
  })

  const clearSuggestions = useEventCallback((): void => {
    argsRef.current.clearSuggestions()
  })

  const dismiss = useEventCallback(() => {
    const input = argsRef.current.inputElementRef.current
    if (input && input.selectionStart !== null) {
      dismissedRef.current = { controlText: input.value, caret: input.selectionStart }
    }
    clearSuggestions()
  })

  // `'rejected'`: the pick was made, and its serializer threw or its markup doesn't read
  // back where it lands. `false`: nothing was picked, so the key that asked keeps its meaning.
  const addMention = useEventCallback(
    (suggestion: SuggestionDataItem<Extra>, queryInfo: QueryInfo): boolean | 'rejected' => {
      const before = frame()
      if (!before) {
        return false
      }
      if (
        composition.isComposingRef.current ||
        before.selection.start !== before.selection.end ||
        argsRef.current.inputElementRef.current?.value !== before.view.text
      ) {
        return false
      }
      const result = argsRef.current.acceptRow(queryInfo, suggestion, before.selection.end)
      return (
        commit(before, result) ||
        (result.type === 'rejected' && reported(result.reason) ? 'rejected' : false)
      )
    }
  )

  const handleCompositionStart = useEventCallback(
    (event?: React.CompositionEvent<InputElement>) => {
      captured.current = null
      composition.handleCompositionStart(event)
      clearSuggestions()
    }
  )
  const handleCompositionEnd = useEventCallback(() => {
    captured.current = null
    composition.handleCompositionEnd()
    syncSelectionFromInput('select')
  })
  const handleDocumentSelectionChange = useEventCallback((): void => {
    syncSelectionFromInput('selectionchange')
  })

  const endInteraction = useEventCallback(() => {
    release()
    captured.current = null
    dismissedRef.current = null
    composition.handleCompositionEnd()
    argsRef.current.clearSuggestions({ selectionStart: null, selectionEnd: null })
  })

  useMentionsDocumentEvents({
    ownerDocument: args.ownerDocument,
    onBeforeInput: capture,
    onCopy: handleCopy,
    onCut: handleCut,
    onPaste: handlePaste,
    onSelectionChange: handleDocumentSelectionChange,
  })

  return {
    endInteraction,
    isComposingRef: composition.isComposingRef,
    insertText,
    handlePaste,
    saveSelectionToClipboard,
    handleCopy,
    handleCut,
    handleChange,
    handleSelect,
    syncSelectionFromInput,
    handleBlur,
    handleSuggestionsMouseDown,
    handleCompositionStart,
    handleCompositionEnd,
    clearSuggestions,
    addMention,
    dismiss,
  }
}

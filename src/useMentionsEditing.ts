import { useRef } from 'react'
import type {
  ChangeEvent,
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  SyntheticEvent,
} from 'react'
import { edit, accept, copy, selection, type Frame, type EditResult } from './engine/edits'
import { toStored, toPlain, type Plain, type Projection } from './engine/document'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import { findReplacedMention, getQueryCarets } from './MentionsInputDerived'
import type { MentionsInputStatePatch, SetMentionsInputState } from './MentionsInputState'
import { getSuggestionData } from './MentionsInputSelectors'
import type {
  InputElement,
  MentionsInputProps,
  MentionsInputState,
  PreparedMentionChildConfig,
  QueryInfo,
  SuggestionDataItem,
} from './types'
import { getMentionsAndPlainText } from './utils'
import { isSingleLineControl, toControlText } from './utils/controlText'
import {
  buildMentionsClipboardHtml,
  extractMentionsMarkupFromHtml,
} from './utils/mentionsClipboard'
import { useMentionsComposition } from './useMentionsComposition'
import type { NativeInputEvent } from './useMentionsComposition'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'
import { useEventCallback } from './utils/useEventCallback'

interface UseMentionsEditingArgs<Extra extends Record<string, unknown>> {
  projection: Projection
  props: MentionsInputProps<Extra>
  stateRef: React.RefObject<MentionsInputState<Extra>>
  setState: SetMentionsInputState<Extra>
  inputElementRef: React.RefObject<InputElement | null>
  getCurrentConfig: () => ReadonlyArray<PreparedMentionChildConfig<Extra>>
  getCurrentSnapshot: (
    value?: string,
    config?: ReadonlyArray<PreparedMentionChildConfig<Extra>>
  ) => MentionValueSnapshot<Extra>
  cacheSnapshot: (
    value: string,
    config: ReadonlyArray<PreparedMentionChildConfig<Extra>>,
    snapshot: MentionValueSnapshot<Extra>
  ) => MentionValueSnapshot<Extra>
  /** Reads the queries at the first of `carets` where any reads. */
  updateMentionsQueries: (
    plainTextValue: string,
    carets: number | readonly number[],
    value?: string
  ) => void
  clearSuggestions: (extraPatch?: MentionsInputStatePatch<Extra>) => void
  requestHighlighterScrollSync: () => void
}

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
  const argsRef = useRef(args)
  argsRef.current = args

  const suggestionsMouseDownRef = useRef(false)
  // Where the last picked suggestion left the control's text and caret.
  const lastPickRef = useRef<{ readonly controlText: string; readonly caret: number } | null>(null)
  const composition = useMentionsComposition({
    stateRef: args.stateRef,
    inputElementRef: args.inputElementRef,
  })

  const frame = useEventCallback((readOnly = false): Frame<Extra> | null => {
    const { inputElementRef, props, projection, getCurrentConfig } = argsRef.current
    const input = inputElementRef.current
    if (
      !input ||
      (!readOnly &&
        (input.disabled || input.readOnly || props.disabled === true || props.readOnly === true))
    ) {
      return null
    }
    return {
      view: projection,
      config: getCurrentConfig(),
      selection: selection(input.selectionStart ?? 0, input.selectionEnd ?? 0),
    }
  })

  const commit = useEventCallback((result: EditResult<Extra>, nativeEvent?: Event): boolean => {
    const {
      getCurrentConfig,
      projection,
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
      if (result.reason === 'serializer') {
        ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(result.error)
      }
      return false
    }
    if (result.type === 'unchanged') {
      return false
    }
    const {
      doc,
      view,
      selection: range,
      cause,
      splice,
      removedAtomic,
      queries,
      restoreSelection,
    } = result
    const config = getCurrentConfig()
    cacheSnapshot(doc.value, config, doc)
    if (cause.type === 'pick' || cause.type === 'insert-text') {
      inputElementRef.current?.focus()
    }
    lastPickRef.current =
      cause.type === 'pick' ? { controlText: view.text, caret: range.end } : null
    const patch = {
      selectionStart: range.start,
      selectionEnd: range.end,
      pendingSelectionUpdate: restoreSelection,
    }
    if (queries === 'close' || queries === 'suspend' || range.start !== range.end) {
      clearSuggestions(patch)
    } else {
      setState(patch)
      updateMentionsQueries(doc.plainText, toPlain(doc, splice.inserted.end, 'end'), doc.value)
    }
    // Transitional v6 notifications are removed with the public adapter migration.
    const picked = cause.type === 'pick'
    const type = picked ? 'mention-add' : removedAtomic.length > 0 ? 'mention-remove' : cause.type
    for (const mention of removedAtomic) {
      config[mention.childIndex].onRemove?.(mention.id)
    }
    props.onMentionsChange?.({
      value: doc.value,
      previousValue: projection.doc.value,
      plainTextValue: doc.plainText,
      idValue: doc.idValue,
      mentions: doc.mentions,
      cause,
      nativeEvent,
      removedAtomic,
      ...splice,
      trigger: { type, nativeEvent },
      mentionId: picked
        ? cause.choice.id
        : removedAtomic.length === 1
          ? removedAtomic[0].id
          : undefined,
    })
    if (picked) {
      const child = config[cause.mention.childIndex]
      child.onAdd?.({
        ...cause.choice,
        startPos: splice.replaced.start,
        endPos: splice.replaced.end,
        serializerId: child.serializer.id,
      })
    }
    requestHighlighterScrollSync()
    return true
  })

  const insertText = useEventCallback((text: string): void => {
    const before = frame()
    if (before) {
      commit(edit(before, { type: 'insert-text', text }))
    }
  })
  const saveSelectionToClipboard = useEventCallback((event: ClipboardEvent): boolean => {
    const before = frame(true)
    const fragment = before && copy(before)
    if (!fragment || !event.clipboardData) {
      return false
    }
    event.clipboardData.setData('text/plain', fragment.text)
    event.clipboardData.setData('text/react-mentions', fragment.markup)
    event.clipboardData.setData(
      'text/html',
      buildMentionsClipboardHtml(fragment.markup, before.config)
    )
    return true
  })
  const clipboard = useEventCallback(
    (event: ClipboardEvent, action: 'cut' | 'copy' | 'paste'): void => {
      if (event.target !== argsRef.current.inputElementRef.current || !event.clipboardData) {
        return
      }
      const before = frame(action === 'copy')
      if (!before) {
        return
      }
      if (action !== 'paste' && !saveSelectionToClipboard(event)) {
        return
      }
      event.preventDefault()
      if (action === 'copy') {
        return
      }
      if (action === 'cut') {
        commit(edit(before, { type: 'cut' }), event)
        return
      }
      const text = readPastedMentionsMarkup(event.clipboardData, argsRef.current.getCurrentConfig())
      commit(edit(before, { type: 'paste', text }), event)
    }
  )
  const handlePaste = useEventCallback((event: ClipboardEvent) => clipboard(event, 'paste'))
  const handleCopy = useEventCallback((event: ClipboardEvent) => clipboard(event, 'copy'))
  const handleCut = useEventCallback((event: ClipboardEvent) => clipboard(event, 'cut'))

  const handleChange = useEventCallback((event: ChangeEvent<InputElement>): void => {
    const before = frame()
    if (!before) {
      return
    }
    const native = event.nativeEvent as NativeInputEvent
    const input = event.target
    const change = composition.resolveChange(native, input, input.value)
    const result = edit(
      { ...before, selection: selection(change.selectionStartBefore, change.selectionEndBefore) },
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
      const { start, end } = result.selection
      composition.updateSelection(change, start, end)
      if (result.restoreSelection) {
        input.setSelectionRange(start, end)
      }
    }
    commit(result, event.nativeEvent)
    argsRef.current.props.onChange?.(event)
  })
  const syncSelectionFromInput = useEventCallback(
    (reason: 'select' | 'selectionchange' = 'selectionchange'): void => {
      const {
        stateRef,
        setState,
        inputElementRef,
        getCurrentSnapshot,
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
        // Chrome also fires `select` once the caret is restored after a pick. Querying there
        // would reopen suggestions when the caret ends on a plain-text mention like `@alice`.
        const pick = lastPickRef.current
        const isAtLastPick =
          !selectionChanged && pick?.caret === selectionStart && pick.controlText === input.value
        if (!isAtLastPick) {
          // Read in the text's own offsets when the control shows the text, up to the line
          // breaks an input dropped at the caret, as the text before it ends there, or past
          // them for a trigger that needs them; the control's text is read as it is while the
          // value lags behind.
          const snapshot = getCurrentSnapshot()
          const singleLine = isSingleLineControl(input)
          if (toControlText(snapshot.plainText, singleLine) === input.value) {
            updateMentionsQueries(
              snapshot.plainText,
              getQueryCarets(snapshot, selectionStart, singleLine)
            )
          } else {
            updateMentionsQueries(input.value, selectionStart)
          }
        }
      } else {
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
    const clickedSuggestion = suggestionsMouseDownRef.current
    suggestionsMouseDownRef.current = false

    if (!clickedSuggestion) {
      argsRef.current.setState({
        selectionStart: null,
        selectionEnd: null,
      })
    }

    argsRef.current.requestHighlighterScrollSync()
    argsRef.current.props.onMentionBlur?.(event, clickedSuggestion)
    argsRef.current.props.onBlur?.(event)
  })

  const handleSuggestionsMouseDown = useEventCallback((_event: ReactMouseEvent): void => {
    suggestionsMouseDownRef.current = true
  })

  const clearSuggestions = useEventCallback((): void => {
    argsRef.current.clearSuggestions()
  })

  const addMention = useEventCallback(
    (suggestion: SuggestionDataItem<Extra>, queryInfo: QueryInfo): boolean => {
      const before = frame()
      if (!before) {
        return false
      }
      const doc = argsRef.current.getCurrentSnapshot()
      const { childIndex, querySequenceStart, querySequenceEnd } = queryInfo
      const replaced = findReplacedMention(doc, queryInfo)
      const end = replaced ? replaced.plainTextIndex + replaced.display.length : querySequenceEnd
      const target = {
        start: toStored(doc, querySequenceStart as Plain, 'end'),
        end: toStored(doc, end as Plain, 'start'),
      }
      return commit(accept(before, childIndex, target, getSuggestionData(suggestion)))
    }
  )

  const handleCompositionStart = useEventCallback(
    (event?: React.CompositionEvent<InputElement>) => {
      composition.handleCompositionStart(event)
      clearSuggestions()
    }
  )
  const handleCompositionEnd = useEventCallback(() => {
    composition.handleCompositionEnd()
    syncSelectionFromInput('select')
  })
  const handleDocumentSelectionChange = useEventCallback((): void => {
    syncSelectionFromInput('selectionchange')
  })

  useMentionsDocumentEvents({
    inputElementRef: args.inputElementRef,
    onCopy: handleCopy,
    onCut: handleCut,
    onPaste: handlePaste,
    onSelectionChange: handleDocumentSelectionChange,
  })

  return {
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
  }
}

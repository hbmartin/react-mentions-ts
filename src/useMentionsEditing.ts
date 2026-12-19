import { useRef } from 'react'
import type {
  ChangeEvent,
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  SyntheticEvent,
} from 'react'
import { DEFAULT_MENTION_PROPS } from './MentionDefaultProps'
import {
  applyCutToMentionsValue,
  applyInputChangeToMentionsValue,
  applyInsertTextToMentionsValue,
  applyPasteToMentionsValue,
  getMarkupSelectionRange,
} from './MentionsInputEditing'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import { findReplacedMention, readInsertedMention } from './MentionsInputDerived'
import type { MentionsInputStatePatch, SetMentionsInputState } from './MentionsInputState'
import { getSuggestionData } from './MentionsInputSelectors'
import type {
  InputElement,
  MentionIdentifier,
  MentionOccurrence,
  MentionsInputChangeTrigger,
  MentionsInputProps,
  MentionsInputState,
  PreparedMentionChildConfig,
  QueryInfo,
  SuggestionDataItem,
} from './types'
import { getMentionsAndPlainText, mapPlainTextIndex, spliceString } from './utils'
import {
  buildMentionsClipboardHtml,
  extractMentionsMarkupFromHtml,
} from './utils/mentionsClipboard'
import { useMentionsComposition } from './useMentionsComposition'
import type { NativeInputEvent } from './useMentionsComposition'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'
import { useEventCallback } from './utils/useEventCallback'

interface UseMentionsEditingArgs<Extra extends Record<string, unknown>> {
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
  updateMentionsQueries: (plainTextValue: string, caretPosition: number, value?: string) => void
  clearSuggestions: (extraPatch?: MentionsInputStatePatch<Extra>) => void
  requestHighlighterScrollSync: () => void
}

const normalizeLineEndings = (text: string): string => text.replaceAll(/\r\n?/g, '\n')

const getTrustedClipboardMarkup = <Extra extends Record<string, unknown>>(
  markup: string,
  plainText: string,
  config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
): string | null => {
  if (markup.length === 0) {
    return null
  }

  const parsedPlainText = getMentionsAndPlainText(markup, config).plainText

  return normalizeLineEndings(parsedPlainText) === normalizeLineEndings(plainText) ? markup : null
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

const getMentionDiffKey = <Extra extends Record<string, unknown>>(
  mention: MentionOccurrence<Extra>
): string => JSON.stringify([mention.childIndex, String(mention.id), mention.display])

// A mention stored as shown is edited as text: changing or deleting it is input, not a
// removal, so only the other mentions are compared.
const getRemovedMentions = <Extra extends Record<string, unknown>>(
  previousSnapshot: MentionValueSnapshot<Extra>,
  nextSnapshot: MentionValueSnapshot<Extra>
): MentionOccurrence<Extra>[] => {
  const nextMentionCounts = new Map<string, number>()

  for (const mention of nextSnapshot.mentions) {
    if (nextSnapshot.storedAsShown.has(mention.index)) {
      continue
    }
    const key = getMentionDiffKey(mention)
    nextMentionCounts.set(key, (nextMentionCounts.get(key) ?? 0) + 1)
  }

  const removedMentions: MentionOccurrence<Extra>[] = []

  for (const mention of previousSnapshot.mentions) {
    if (previousSnapshot.storedAsShown.has(mention.index)) {
      continue
    }
    const key = getMentionDiffKey(mention)
    const count = nextMentionCounts.get(key) ?? 0

    if (count === 0) {
      removedMentions.push(mention)
      continue
    }

    nextMentionCounts.set(key, count - 1)
  }

  return removedMentions
}

export const useMentionsEditing = <Extra extends Record<string, unknown>>(
  args: UseMentionsEditingArgs<Extra>
) => {
  const argsRef = useRef(args)
  argsRef.current = args

  const suggestionsMouseDownRef = useRef(false)
  // Where the last picked suggestion left the text and caret.
  const lastPickRef = useRef<{ readonly plainText: string; readonly caret: number } | null>(null)
  const composition = useMentionsComposition({
    stateRef: args.stateRef,
    inputElementRef: args.inputElementRef,
  })

  const emitOnRemoveCallbacks = useEventCallback(
    (
      previousSnapshot: MentionValueSnapshot<Extra>,
      nextSnapshot: MentionValueSnapshot<Extra>,
      config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
    ): MentionOccurrence<Extra>[] => {
      const removedMentions = getRemovedMentions(previousSnapshot, nextSnapshot)

      for (const mention of removedMentions) {
        const onRemove = config[mention.childIndex]?.onRemove ?? DEFAULT_MENTION_PROPS.onRemove
        onRemove(mention.id)
      }

      return removedMentions
    }
  )

  const executeOnChange = useEventCallback(
    (
      baseTrigger: MentionsInputChangeTrigger,
      newValue: string,
      nextSnapshot: MentionValueSnapshot<Extra>,
      previousValue: string,
      previousSnapshot: MentionValueSnapshot<Extra>,
      config: ReadonlyArray<PreparedMentionChildConfig<Extra>>,
      mentionId?: MentionIdentifier
    ): void => {
      const removedMentions =
        baseTrigger.type === 'mention-add'
          ? []
          : emitOnRemoveCallbacks(previousSnapshot, nextSnapshot, config)
      const trigger =
        removedMentions.length > 0
          ? {
              type: 'mention-remove' as const,
              nativeEvent: baseTrigger.nativeEvent,
            }
          : baseTrigger
      const resolvedMentionId =
        mentionId ?? (removedMentions.length === 1 ? removedMentions[0]?.id : undefined)

      argsRef.current.props.onMentionsChange?.({
        trigger,
        value: newValue,
        plainTextValue: nextSnapshot.plainText,
        idValue: nextSnapshot.idValue,
        mentions: nextSnapshot.mentions,
        previousValue,
        mentionId: resolvedMentionId,
      })
    }
  )

  const insertText = useEventCallback((text: string): void => {
    const {
      props,
      stateRef,
      setState,
      inputElementRef,
      getCurrentConfig,
      getCurrentSnapshot,
      cacheSnapshot,
      updateMentionsQueries,
      requestHighlighterScrollSync,
    } = argsRef.current
    const input = inputElementRef.current
    const selectionStart = input?.selectionStart ?? stateRef.current.selectionStart
    const selectionEnd = input?.selectionEnd ?? stateRef.current.selectionEnd
    const value = props.value ?? ''
    const config = getCurrentConfig()
    const previousSnapshot = getCurrentSnapshot(value, config)
    const insertResult = applyInsertTextToMentionsValue<Extra>(
      value,
      config,
      selectionStart,
      selectionEnd,
      text
    )

    cacheSnapshot(insertResult.value, config, insertResult.snapshot)
    input?.focus()
    setState({
      selectionStart: insertResult.nextSelectionStart,
      selectionEnd: insertResult.nextSelectionStart,
      pendingSelectionUpdate: true,
    })

    executeOnChange(
      { type: 'insert-text' },
      insertResult.value,
      insertResult.snapshot,
      value,
      previousSnapshot,
      config
    )

    updateMentionsQueries(
      insertResult.snapshot.plainText,
      insertResult.nextSelectionStart,
      insertResult.value
    )
    requestHighlighterScrollSync()
  })

  const supportsClipboardActions = useEventCallback(
    (event: ClipboardEvent): boolean => !!event.clipboardData
  )

  const prepareClipboardMutation = useEventCallback((event: ClipboardEvent) => {
    const {
      props,
      stateRef,
      setState,
      inputElementRef,
      getCurrentConfig,
      getCurrentSnapshot,
      cacheSnapshot,
    } = argsRef.current

    if (event.target !== inputElementRef.current) {
      return null
    }
    if (!supportsClipboardActions(event) || !event.clipboardData) {
      return null
    }

    event.preventDefault()

    const valueText = props.value ?? ''
    const config = getCurrentConfig()

    return {
      clipboardData: event.clipboardData,
      stateRef,
      setState,
      cacheSnapshot,
      valueText,
      config,
      previousSnapshot: getCurrentSnapshot(valueText, config),
    }
  })

  const saveSelectionToClipboard = useEventCallback((event: ClipboardEvent): void => {
    const input = argsRef.current.inputElementRef.current
    if (!input || !event.clipboardData) {
      return
    }

    const selectionStart = input.selectionStart ?? 0
    const selectionEnd = input.selectionEnd ?? selectionStart
    const valueText = argsRef.current.props.value ?? ''
    const config = argsRef.current.getCurrentConfig()
    const { markupStartIndex, markupEndIndex } = getMarkupSelectionRange(
      valueText,
      config,
      selectionStart,
      selectionEnd
    )

    const markupFragment = valueText.slice(markupStartIndex, markupEndIndex)

    event.clipboardData.setData('text/plain', input.value.slice(selectionStart, selectionEnd))
    event.clipboardData.setData('text/react-mentions', markupFragment)
    event.clipboardData.setData('text/html', buildMentionsClipboardHtml(markupFragment, config))
  })

  const handlePaste = useEventCallback((event: ClipboardEvent): void => {
    const mutation = prepareClipboardMutation(event)
    if (!mutation) {
      return
    }

    const pasteResult = applyPasteToMentionsValue<Extra>(
      mutation.valueText,
      mutation.config,
      mutation.stateRef.current.selectionStart,
      mutation.stateRef.current.selectionEnd,
      readPastedMentionsMarkup(mutation.clipboardData, mutation.config)
    )
    mutation.cacheSnapshot(pasteResult.value, mutation.config, pasteResult.snapshot)

    executeOnChange(
      { type: 'paste', nativeEvent: event },
      pasteResult.value,
      pasteResult.snapshot,
      mutation.valueText,
      mutation.previousSnapshot,
      mutation.config
    )
    mutation.setState({
      selectionStart: pasteResult.nextSelectionStart,
      selectionEnd: pasteResult.nextSelectionStart,
      pendingSelectionUpdate: true,
    })
  })

  const handleCopy = useEventCallback((event: ClipboardEvent): void => {
    const mutation = prepareClipboardMutation(event)
    if (!mutation) {
      return
    }

    saveSelectionToClipboard(event)
  })

  const handleCut = useEventCallback((event: ClipboardEvent): void => {
    const mutation = prepareClipboardMutation(event)
    if (!mutation) {
      return
    }
    saveSelectionToClipboard(event)

    const cutResult = applyCutToMentionsValue<Extra>(
      mutation.valueText,
      mutation.config,
      mutation.stateRef.current.selectionStart,
      mutation.stateRef.current.selectionEnd
    )
    mutation.cacheSnapshot(cutResult.value, mutation.config, cutResult.snapshot)

    mutation.setState({
      selectionStart: cutResult.nextSelectionStart,
      selectionEnd: cutResult.nextSelectionStart,
      pendingSelectionUpdate: true,
    })

    executeOnChange(
      { type: 'cut', nativeEvent: event },
      cutResult.value,
      cutResult.snapshot,
      mutation.valueText,
      mutation.previousSnapshot,
      mutation.config
    )
  })

  const handleChange = useEventCallback((event: ChangeEvent<InputElement>): void => {
    const {
      props,
      setState,
      inputElementRef,
      getCurrentConfig,
      getCurrentSnapshot,
      cacheSnapshot,
      updateMentionsQueries,
      clearSuggestions,
      requestHighlighterScrollSync,
    } = argsRef.current
    const nativeEvent = event.nativeEvent as NativeInputEvent
    const value = props.value ?? ''
    const newPlainTextValue = event.target.value
    const compositionChange = composition.resolveChange(
      nativeEvent,
      event.target,
      newPlainTextValue
    )
    const config = getCurrentConfig()
    const previousSnapshot = getCurrentSnapshot(value, config)
    const inputChangeResult = applyInputChangeToMentionsValue<Extra>(
      value,
      newPlainTextValue,
      config,
      compositionChange.selectionStartBefore,
      compositionChange.selectionEndBefore,
      compositionChange.selectionEndAfter,
      compositionChange.trackedSelectionEnd,
      compositionChange.insertedText
    )
    cacheSnapshot(inputChangeResult.value, config, inputChangeResult.snapshot)

    if (compositionChange.isCompositionInput) {
      composition.updateSelection(
        compositionChange,
        inputChangeResult.nextSelectionStart,
        inputChangeResult.nextSelectionEnd
      )

      if (
        inputChangeResult.shouldRestoreSelection &&
        typeof event.target.setSelectionRange === 'function'
      ) {
        event.target.setSelectionRange(
          inputChangeResult.nextSelectionStart,
          inputChangeResult.nextSelectionEnd
        )
      }
    }

    setState((prevState) => ({
      selectionStart: inputChangeResult.nextSelectionStart,
      selectionEnd: inputChangeResult.nextSelectionEnd,
      pendingSelectionUpdate:
        prevState.pendingSelectionUpdate || inputChangeResult.shouldRestoreSelection,
    }))

    if (inputChangeResult.nextSelectionStart === inputChangeResult.nextSelectionEnd) {
      const querySource =
        nativeEvent.isComposing === true && inputElementRef.current !== null
          ? inputElementRef.current.value
          : inputChangeResult.snapshot.plainText
      updateMentionsQueries(
        querySource,
        inputChangeResult.nextSelectionStart,
        inputChangeResult.value
      )
    } else {
      clearSuggestions()
    }

    executeOnChange(
      { type: 'input', nativeEvent: event.nativeEvent },
      inputChangeResult.value,
      inputChangeResult.snapshot,
      value,
      previousSnapshot,
      config
    )

    props.onChange?.(event)
    requestHighlighterScrollSync()
  })

  const syncSelectionFromInput = useEventCallback(
    (reason: 'select' | 'selectionchange' = 'selectionchange'): void => {
      const {
        stateRef,
        setState,
        inputElementRef,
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
          !selectionChanged && pick?.caret === selectionStart && pick.plainText === input.value
        if (!isAtLastPick) {
          updateMentionsQueries(input.value, selectionStart)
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
    (suggestion: SuggestionDataItem<Extra>, queryInfo: QueryInfo): void => {
      const { childIndex, querySequenceStart, querySequenceEnd } = queryInfo
      const {
        props,
        inputElementRef,
        getCurrentConfig,
        getCurrentSnapshot,
        cacheSnapshot,
        clearSuggestions,
      } = argsRef.current
      const { id, display } = getSuggestionData(suggestion)
      const value = props.value ?? ''
      const config = getCurrentConfig()
      const previousSnapshot = getCurrentSnapshot(value, config)
      if (childIndex < 0 || childIndex >= config.length) {
        return
      }
      const childConfig = config[childIndex]
      const {
        serializer,
        appendSpaceOnAdd = DEFAULT_MENTION_PROPS.appendSpaceOnAdd,
        onAdd = DEFAULT_MENTION_PROPS.onAdd,
      } = childConfig

      const start = mapPlainTextIndex(value, config, querySequenceStart, 'START') as number
      // Picking with the caret inside the child's own mention stored as shown (`@al|ice`)
      // replaces the whole mention, not only the part before the caret.
      const replacedMention = findReplacedMention(previousSnapshot, queryInfo)
      const replacedEnd =
        replacedMention === undefined
          ? querySequenceEnd
          : replacedMention.plainTextIndex + replacedMention.display.length
      const end = start + replacedEnd - querySequenceStart

      const mentionDisplay = display
      let mentionMarkup: string
      try {
        // Stored as the control shows it, as pasted text is, so that offsets in the control
        // and in the stored text agree for every later edit: a textarea turns `\r\n` into
        // `\n`, and an input drops line breaks.
        const markup = serializer.insert({ id, display: mentionDisplay })
        mentionMarkup =
          inputElementRef.current?.localName === 'input'
            ? markup.replaceAll(/[\r\n]/g, '')
            : normalizeLineEndings(markup)
      } catch (error) {
        // An id the serializer refuses, such as one its idPattern reads back as another:
        // the pick changes nothing, and the app hears about it without the input breaking.
        clearSuggestions()
        ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(error)
        return
      }
      const insert = appendSpaceOnAdd ? `${mentionMarkup} ` : mentionMarkup
      const newValue = spliceString(value, start, end, insert)

      inputElementRef.current?.focus()

      // The pick must read back as this child's mention within what it inserted, with the
      // picked id, or the id the serializer reads from that text alone (a template without
      // `__id__` reads its display); when it reads none there, as a pattern that looks at the
      // text after the mention may, any id. Otherwise, as for plain text right after another
      // mention (`#[Topic](42)@alice`) or running into the next word (`#news` + `ice`), it
      // changes nothing.
      const inserted = readInsertedMention(
        newValue,
        config,
        childIndex,
        start,
        start + mentionMarkup.length,
        start + insert.length
      )
      // Parsed alone only when the new value reads another id than the picked one.
      const readsAloneAsAnotherId = (insertedId: string): boolean => {
        const readBackId = serializer.findAll(mentionMarkup).at(0)?.id
        return readBackId !== undefined && insertedId !== readBackId
      }
      if (
        inserted === undefined ||
        (inserted.id !== String(id) && readsAloneAsAnotherId(inserted.id))
      ) {
        clearSuggestions()
        return
      }

      // The caret goes after everything the pick inserted.
      const newCaretPosition = inserted.caret
      const nextMentions = getMentionsAndPlainText<Extra>(newValue, config)
      clearSuggestions({
        selectionStart: newCaretPosition,
        selectionEnd: newCaretPosition,
        pendingSelectionUpdate: true,
      })

      const nextSnapshot = cacheSnapshot(newValue, config, nextMentions)
      lastPickRef.current = { plainText: nextSnapshot.plainText, caret: newCaretPosition }

      executeOnChange(
        { type: 'mention-add' },
        newValue,
        nextSnapshot,
        value,
        previousSnapshot,
        config,
        id
      )

      onAdd?.({
        id,
        display: mentionDisplay,
        startPos: start,
        endPos: end,
        serializerId: serializer.id,
      })
    }
  )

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
    executeOnChange,
    handlePaste,
    saveSelectionToClipboard,
    supportsClipboardActions,
    handleCopy,
    handleCut,
    handleChange,
    handleSelect,
    syncSelectionFromInput,
    handleBlur,
    handleSuggestionsMouseDown,
    handleCompositionStart: composition.handleCompositionStart,
    handleCompositionEnd: composition.handleCompositionEnd,
    clearSuggestions,
    addMention,
  }
}

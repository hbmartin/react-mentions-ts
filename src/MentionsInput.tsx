import type { KeyboardEvent, ReactElement, ReactNode, Ref } from 'react'
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { cva } from 'class-variance-authority'
import { createPortal } from 'react-dom'
import { project, resolveRange } from './engine/document'
import type { Control } from './engine/document'
import Highlighter from './Highlighter'
import { buildMentionsInputInputProps, defaultMentionsInputProps } from './MentionsInputInputProps'
import MeasurementBridge from './MeasurementBridge'
import { findStoredAsShownMentionAround } from './MentionsInputDerived'
import MentionsInputView from './MentionsInputView'
import SuggestionsOverlay from './SuggestionsOverlay'
import {
  MentionsInputInlineLiveRegion,
  MentionsInputInlineSuggestion,
} from './MentionsInputInlineSuggestion'
import { getInlineSuggestionAnnouncement, getSuggestionsLayoutKey } from './MentionsInputSelectors'
import { rootStructuralStyle, withStructuralStyle } from './structuralStyles'
import { useCaretLayout } from './useCaretLayout'
import { useMentionSelectionChange } from './useMentionSelectionChange'
import { useMentionValueSnapshot } from './useMentionValueSnapshot'
import { useMentionsEditing } from './useMentionsEditing'
import { useMentionsInputState } from './MentionsInputState'
import { useSuggestionsQuery } from './useSuggestionsQuery'
import type {
  InputComponentProps,
  InputElement,
  MentionsInputChangeEvent,
  MentionsInputClassNames,
  MentionsInputHandle,
  MentionsInputProps,
} from './types'
import { cn, countSuggestions, isNumber } from './utils'
import { isSingleLineControl } from './utils/controlText'
import { useEventCallback } from './utils/useEventCallback'

const KEY = {
  TAB: 'Tab',
  RETURN: 'Enter',
  ESC: 'Escape',
  SPACE: ' ',
  RIGHT: 'ArrowRight',
  UP: 'ArrowUp',
  DOWN: 'ArrowDown',
} as const

const suggestionHandledKeys = new Set<string>([KEY.ESC, KEY.DOWN, KEY.UP, KEY.RETURN, KEY.TAB])

// Positioning, the transparent input background and the textarea's white space are
// structural styles (see structuralStyles.ts); the box model and the font stay here.
const rootStyles = cva('overflow-y-visible')
const controlStyles = cva('border border-border bg-card')
const inputStyles = cva(
  'w-full m-0 box-border text-foreground transition placeholder:text-muted-foreground [font-family:inherit] [font-size:inherit] [letter-spacing:inherit]',
  {
    variants: {
      singleLine: {
        true: '',
        false: 'h-full overflow-hidden resize-none',
      },
    },
  }
)

const getSlotClassName = (
  classNames: MentionsInputClassNames | undefined,
  slot: keyof MentionsInputClassNames,
  baseClass: string
): string => cn(baseClass, classNames?.[slot])

type MentionsInputComponentProps<Extra extends Record<string, unknown> = Record<string, unknown>> =
  MentionsInputProps<Extra> & {
    ref?: Ref<MentionsInputHandle>
  }

const MentionsInput = <Extra extends Record<string, unknown> = Record<string, unknown>>({
  ref,
  ...baseProps
}: MentionsInputComponentProps<Extra>): ReactElement | null => {
  const { state, stateRef, setState } = useMentionsInputState<Extra>()
  const isControlled = baseProps.value !== undefined
  const [uncontrolledValue, setUncontrolledValue] = useState(() => baseProps.defaultValue ?? '')
  const handleUncontrolledMentionsChange = useEventCallback(
    (change: MentionsInputChangeEvent<Extra>): void => {
      setUncontrolledValue(change.value)
      baseProps.onMentionsChange?.(change)
    }
  )
  const props: MentionsInputProps<Extra> = isControlled
    ? baseProps
    : {
        ...baseProps,
        value: uncontrolledValue,
        onMentionsChange: handleUncontrolledMentionsChange,
      }
  const value = props.value ?? ''
  const singleLine = props.singleLine ?? defaultMentionsInputProps.singleLine
  const suggestionsDisplay =
    props.suggestionsDisplay ?? defaultMentionsInputProps.suggestionsDisplay
  const {
    preparedChildren,
    currentSnapshot,
    getMentionChildren,
    getCurrentConfig,
    getCurrentSnapshot,
    cacheSnapshot,
  } = useMentionValueSnapshot<Extra>(props.children, props.value)
  const config = preparedChildren.config
  const mentionChildren = preparedChildren.mentionChildren
  const inputElementRef = useRef<InputElement | null>(null)
  // Whether the mounted control is an input, which drops line breaks, rather than a
  // textarea; a custom `inputComponent` may render either, whatever `singleLine` says.
  const [singleLineControl, setSingleLineControl] = useState(singleLine)

  // The state holds the selection as the control does, and the highlighter draws the text
  // so; the mentions and the queries count the plain text's own offsets, which differ where
  // the control holds some line breaks otherwise.
  const projection = useMemo(
    () => project(currentSnapshot, singleLineControl),
    [currentSnapshot, singleLineControl]
  )
  const selection =
    state.selectionStart === null || state.selectionEnd === null
      ? null
      : resolveRange(
          projection,
          { start: state.selectionStart as Control, end: state.selectionEnd as Control },
          'selection'
        )
  const selectionStart = selection?.plain.start ?? null
  const selectionEnd = selection?.plain.end ?? null

  // Inside a mention stored as shown (`@al|ice`) an inline hint would be drawn over the rest
  // of it, so there the suggestions show as a list, picked with the keyboard as usual.
  const isInlineAutocomplete =
    suggestionsDisplay === 'inline' &&
    !(
      isNumber(selectionStart) &&
      selectionStart === selectionEnd &&
      findStoredAsShownMentionAround(currentSnapshot, selectionStart) !== undefined
    )

  const suggestionsQuery = useSuggestionsQuery<Extra>({
    props,
    state,
    stateRef,
    setState,
    mentionChildren,
    getMentionChildren,
    getCurrentConfig,
    isInlineAutocomplete,
    isSingleLineControl: () => isSingleLineControl(inputElementRef.current),
  })
  const hasInlineSuggestion = suggestionsQuery.inlineSuggestionDetails !== null
  const suggestionsLayoutKey = isInlineAutocomplete
    ? null
    : getSuggestionsLayoutKey({
        suggestions: state.suggestions,
        queryStates: state.queryStates,
        isLoading: suggestionsQuery.isLoading,
        statusType: suggestionsQuery.suggestionsStatusContent.statusType,
        hasInlineSuggestion,
      })

  const caretLayout = useCaretLayout<Extra>({
    props,
    inputElementRef,
    state,
    stateRef,
    setState,
    value,
    config,
    isInlineAutocomplete,
    hasInlineSuggestion,
    getHasInlineSuggestion: () => suggestionsQuery.getInlineSuggestionDetails() !== null,
    suggestionsLayoutKey,
  })

  const editing = useMentionsEditing<Extra>({
    projection,
    props,
    stateRef,
    setState,
    inputElementRef: caretLayout.inputElementRef,
    getCurrentConfig,
    getCurrentSnapshot,
    cacheSnapshot,
    updateMentionsQueries: suggestionsQuery.updateMentionsQueries,
    clearSuggestions: suggestionsQuery.clearSuggestions,
    requestHighlighterScrollSync: caretLayout.requestHighlighterScrollSync,
  })

  const handleFormReset = useEventCallback((): void => {
    setUncontrolledValue(baseProps.defaultValue ?? '')
  })

  useEffect(() => {
    if (isControlled) {
      return undefined
    }

    const form = caretLayout.inputElementRef.current?.form ?? null
    if (!form) {
      return undefined
    }

    form.addEventListener('reset', handleFormReset)
    return () => form.removeEventListener('reset', handleFormReset)
  }, [isControlled, handleFormReset, caretLayout.inputElementRef])

  const { currentMentionSelectionMap } = useMentionSelectionChange<Extra>({
    props,
    singleLine: singleLineControl,
    controlSelection: [state.selectionStart, state.selectionEnd],
    selectionStart,
    selectionEnd,
    config,
    currentSnapshot,
    getCurrentSnapshot,
  })

  // The control's ref, which also reads what kind of control mounted.
  const setInputRef = useEventCallback((element: InputElement | null): void => {
    caretLayout.setInputRef(element)
    if (element !== null) {
      setSingleLineControl(isSingleLineControl(element))
    }
  })

  const selectFocused = useEventCallback((): void => {
    const entry = suggestionsQuery.getFocusedSuggestionEntry()
    if (!entry) {
      return
    }

    editing.addMention(entry.result, entry.queryInfo)
    setState({ focusIndex: 0 })
  })

  const handleKeyDown = useEventCallback((event: KeyboardEvent<InputElement>): void => {
    if (isInlineAutocomplete) {
      const inlineSuggestion = suggestionsQuery.getInlineSuggestionDetails()
      if (!inlineSuggestion) {
        props.onKeyDown?.(event)
        return
      }

      switch (event.key) {
        case KEY.ESC: {
          const suggestionsCount = countSuggestions(stateRef.current.suggestions)
          if (suggestionsCount > 0) {
            event.preventDefault()
            event.stopPropagation()
            suggestionsQuery.shiftFocus(1)
            return
          }
          break
        }
        case KEY.RETURN:
        case KEY.TAB:
        case KEY.RIGHT: {
          if (
            (event.key === KEY.TAB && event.shiftKey) ||
            !suggestionsQuery.canApplyInlineSuggestion(getCurrentSnapshot())
          ) {
            break
          }
          event.preventDefault()
          event.stopPropagation()
          selectFocused()
          return
        }
        default:
      }

      props.onKeyDown?.(event)
      return
    }

    const suggestionsCount = countSuggestions(stateRef.current.suggestions)

    if (suggestionsCount === 0 || !caretLayout.suggestionsElementRef.current) {
      props.onKeyDown?.(event)
      return
    }

    if (suggestionHandledKeys.has(event.key)) {
      event.preventDefault()
      event.stopPropagation()
    }

    switch (event.key) {
      case KEY.ESC: {
        suggestionsQuery.clearSuggestions()
        return
      }
      case KEY.DOWN: {
        suggestionsQuery.shiftFocus(1)
        return
      }
      case KEY.UP: {
        suggestionsQuery.shiftFocus(-1)
        return
      }
      case KEY.RETURN:
      case KEY.TAB: {
        selectFocused()
        return
      }
      default:
    }

    props.onKeyDown?.(event)
  })

  useImperativeHandle(
    ref,
    (): MentionsInputHandle => ({
      insertText: editing.insertText,
    }),
    [editing.insertText]
  )

  const getInputProps = (): InputComponentProps => {
    return buildMentionsInputInputProps<Extra>({
      props,
      inputClassName: getSlotClassName(props.classNames, 'input', inputStyles({ singleLine })),
      plainTextValue: currentSnapshot.plainText,
      singleLine,
      isInlineAutocomplete,
      inlineSuggestion: isInlineAutocomplete ? suggestionsQuery.inlineSuggestionDetails : null,
      isSuggestionsOpened: suggestionsQuery.isOpened,
      suggestionsOverlayId: caretLayout.suggestionsOverlayId,
      inlineAutocompleteLiveRegionId: caretLayout.inlineAutocompleteLiveRegionId,
      focusIndex: state.focusIndex,
      onScroll: caretLayout.handleInputScroll,
      onChange: editing.handleChange,
      onSelect: editing.handleSelect,
      onKeyDown: handleKeyDown,
      onBlur: editing.handleBlur,
      onCompositionStart: editing.handleCompositionStart,
      onCompositionEnd: editing.handleCompositionEnd,
    })
  }

  const renderInputControl = (): ReactElement => {
    const CustomInput = props.inputComponent
    const inputProps = getInputProps()

    if (CustomInput === undefined) {
      return singleLine ? (
        <input type="text" ref={setInputRef} {...inputProps} />
      ) : (
        <textarea ref={setInputRef} {...inputProps} />
      )
    }

    return <CustomInput ref={setInputRef} {...inputProps} />
  }

  const renderSuggestionsOverlay = (): ReactNode | null => {
    if (isInlineAutocomplete) {
      return null
    }

    if (!isNumber(state.selectionStart)) {
      return null
    }

    const { position, left, top, right, width } = state.suggestionsPosition
    const portalTarget = caretLayout.resolvePortalHost()
    const overlayId = caretLayout.suggestionsOverlayId
    const { statusContent, statusType } = suggestionsQuery.suggestionsStatusContent

    const suggestionsNode = (
      <SuggestionsOverlay<Extra>
        id={overlayId}
        mentionChildren={mentionChildren}
        className={props.classNames?.suggestions}
        statusClassName={props.classNames?.suggestionsStatus}
        statusContent={statusContent}
        statusType={statusType}
        listClassName={props.classNames?.suggestionsList}
        itemClassName={props.classNames?.suggestionItem}
        focusedItemClassName={props.classNames?.suggestionItemFocused}
        displayClassName={props.classNames?.suggestionDisplay}
        highlightClassName={props.classNames?.suggestionHighlight}
        loadingClassName={props.classNames?.loadingIndicator}
        spinnerClassName={props.classNames?.loadingSpinner}
        spinnerElementClassName={props.classNames?.loadingSpinnerElement}
        position={position}
        left={left}
        top={top}
        right={right}
        width={width}
        focusIndex={state.focusIndex}
        scrollFocusedIntoView={state.scrollFocusedIntoView}
        containerRef={caretLayout.setSuggestionsElement}
        suggestions={state.suggestions}
        customSuggestionsContainer={props.customSuggestionsContainer}
        onSelect={editing.addMention}
        onMouseDown={editing.handleSuggestionsMouseDown}
        onMouseEnter={suggestionsQuery.handleSuggestionsMouseEnter}
        onLoadMore={suggestionsQuery.loadMoreSuggestions}
        isLoading={suggestionsQuery.isLoading}
        isOpened={suggestionsQuery.isOpened}
        a11ySuggestionsListLabel={props.a11ySuggestionsListLabel}
      >
        {props.children}
      </SuggestionsOverlay>
    )

    return portalTarget ? createPortal(suggestionsNode, portalTarget) : suggestionsNode
  }

  const renderInlineSuggestion = (): ReactNode => {
    if (!isInlineAutocomplete || !isNumber(state.selectionStart)) {
      return null
    }

    return (
      <MentionsInputInlineSuggestion<Extra>
        inlineSuggestion={suggestionsQuery.inlineSuggestionDetails}
        inlineSuggestionPosition={state.inlineSuggestionPosition}
        classNames={props.classNames}
      />
    )
  }

  const renderInlineSuggestionLiveRegion = (): ReactNode => {
    if (!isInlineAutocomplete) {
      return null
    }

    const inlineSuggestion = suggestionsQuery.inlineSuggestionDetails
    const announcement = getInlineSuggestionAnnouncement(
      inlineSuggestion,
      suggestionsQuery.suggestionsStatusContent
    )

    return (
      <MentionsInputInlineLiveRegion
        id={caretLayout.inlineAutocompleteLiveRegionId}
        announcement={announcement}
      />
    )
  }

  const renderHighlighter = (): ReactElement => (
    <Highlighter
      containerRef={caretLayout.setHighlighterElement}
      className={props.classNames?.highlighter}
      substringClassName={props.classNames?.highlighterSubstring}
      caretClassName={props.classNames?.highlighterCaret}
      mentionChildren={mentionChildren}
      config={config}
      projection={projection}
      value={props.value}
      singleLine={singleLine}
      controlDropsLineBreaks={singleLineControl}
      selectionStart={state.selectionStart}
      selectionEnd={state.selectionEnd}
      recomputeVersion={state.highlighterRecomputeVersion}
      onCaretPositionChange={caretLayout.handleCaretPositionChange}
      mentionSelectionMap={currentMentionSelectionMap}
    >
      {props.children}
    </Highlighter>
  )

  const renderHiddenFormInput = (): ReactNode => {
    if (props.name === undefined || props.name.length === 0) {
      return null
    }

    return (
      <input type="hidden" name={props.name} value={value} readOnly disabled={props.disabled} />
    )
  }

  const renderMeasurementBridge = (): ReactElement => (
    <MeasurementBridge
      container={caretLayout.containerElementRef.current}
      highlighter={caretLayout.highlighterElementRef.current}
      input={caretLayout.inputElementRef.current}
      suggestions={caretLayout.suggestionsElementRef.current}
      requestViewSync={caretLayout.requestViewSync}
    />
  )

  return (
    <MentionsInputView
      rootRef={caretLayout.setContainerElement}
      rootClassName={cn(rootStyles(), props.className)}
      style={withStructuralStyle(rootStructuralStyle, props.style)}
      singleLine={singleLine}
      controlClassName={getSlotClassName(props.classNames, 'control', controlStyles())}
      highlighter={renderHighlighter()}
      input={renderInputControl()}
      inlineSuggestion={renderInlineSuggestion()}
      inlineSuggestionLiveRegion={renderInlineSuggestionLiveRegion()}
      suggestionsOverlay={renderSuggestionsOverlay()}
      measurementBridge={renderMeasurementBridge()}
      hiddenFormInput={renderHiddenFormInput()}
    />
  )
}

export default MentionsInput

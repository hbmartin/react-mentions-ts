import type { ReactElement, ReactNode, Ref } from 'react'
import { useEffect, useLayoutEffect, useImperativeHandle, useRef, useState } from 'react'
import { cva } from 'class-variance-authority'
import { createPortal } from 'react-dom'
import { resolveRange } from './engine/document'
import Highlighter from './Highlighter'
import { buildMentionsInputInputProps, defaultMentionsInputProps } from './MentionsInputInputProps'
import MeasurementBridge from './MeasurementBridge'
import { useSuggestionKeys } from './useSuggestionKeys'
import { useMentionsComposition } from './useMentionsComposition'
import MentionsInputView from './MentionsInputView'
import SuggestionsOverlay from './SuggestionsOverlay'
import {
  MentionsInputInlineLiveRegion,
  MentionsInputInlineSuggestion,
} from './MentionsInputInlineSuggestion'
import { getInlineSuggestionAnnouncement } from './MentionsInputSelectors'
import { rootStructuralStyle, withStructuralStyle } from './structuralStyles'
import { useOwnerBinding } from './useOwnerBinding'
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
import { cn, isNumber } from './utils'
import { isSingleLineControl } from './utils/controlText'
import { useEventCallback } from './utils/useEventCallback'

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
  const { preparedChildren, currentSnapshot, cacheSnapshot } = useMentionValueSnapshot<Extra>(
    props.children,
    props.value
  )
  const config = preparedChildren.config
  const mentionChildren = preparedChildren.mentionChildren
  const inputElementRef = useRef<InputElement | null>(null)
  // Same-type replacements still change focus, subscriptions and composition ownership.
  const [mounted, setMounted] = useState<InputElement | null>(null)
  const singleLineControl = mounted ? isSingleLineControl(mounted) : singleLine

  const owner = useOwnerBinding(
    currentSnapshot,
    singleLineControl,
    inputElementRef,
    state,
    setState
  )
  const { view: projection, selection: controlRange } = owner.frame
  const selection = controlRange && resolveRange(projection, controlRange, 'selection')
  const selectionStart = selection?.plain.start ?? null
  const selectionEnd = selection?.plain.end ?? null

  const composition = useMentionsComposition({ stateRef, inputElementRef })
  const suggestionsQuery = useSuggestionsQuery<Extra>({
    owner,
    composing: composition.isComposingRef,
    props,
    setState,
    mentionChildren,
    config,
  })
  const hasInlineSuggestion = suggestionsQuery.inlineSuggestionDetails !== null
  const isInlineAutocomplete = suggestionsQuery.inline
  const suggestionsLayoutKey = isInlineAutocomplete
    ? suggestionsQuery.inlineSuggestionDetails
    : suggestionsQuery.layoutKey

  const caretLayout = useCaretLayout<Extra>({
    frame: owner.frame,
    props,
    inputElementRef,
    state,
    stateRef,
    setState,
    isInlineAutocomplete,
    hasInlineSuggestion,
    getHasInlineSuggestion: () => suggestionsQuery.getInlineSuggestionDetails() !== null,
    suggestionsLayoutKey,
  })

  const editing = useMentionsEditing<Extra>({
    composition,
    ownerDocument: mounted?.ownerDocument,
    root: mounted?.getRootNode(),
    propose: owner.propose,
    advanceSelection: owner.advanceSelection,
    nextCommand: owner.nextCommand,
    projection,
    props,
    stateRef,
    setState,
    inputElementRef: caretLayout.inputElementRef,
    config,
    acceptRow: suggestionsQuery.acceptRow,
    cacheSnapshot,
    updateMentionsQueries: suggestionsQuery.updateMentionsQueries,
    clearSuggestions: suggestionsQuery.clearSuggestions,
    requestHighlighterScrollSync: caretLayout.requestHighlighterScrollSync,
  })

  const handleFormReset = useEventCallback((): void => {
    editing.endInteraction()
    setUncontrolledValue(baseProps.defaultValue ?? '')
  })

  // Suspense disconnects layout effects while the hidden field still belongs
  // to the form. Keep reset observation alive for the field's whole lifetime.
  useEffect(() => {
    if (isControlled) {
      return undefined
    }

    const form = mounted?.form
    if (!form) {
      return undefined
    }

    form.addEventListener('reset', handleFormReset)
    return () => form.removeEventListener('reset', handleFormReset)
  }, [isControlled, handleFormReset, mounted, baseProps.form])

  const { currentMentionSelectionMap } = useMentionSelectionChange<Extra>({
    inputElementRef,
    props,
    controlSelection: [controlRange?.start ?? null, controlRange?.end ?? null],
    selectionStart,
    selectionEnd,
    currentSnapshot,
  })

  // React batches a callback ref's detach/reattach in the same commit.
  // Only a change of committed node or loss of visibility ends interaction.
  useLayoutEffect(() => {
    return mounted ? editing.endInteraction : undefined
  }, [mounted, editing.endInteraction])

  const setInputRef = useEventCallback((element: InputElement | null): void => {
    caretLayout.setInputRef(element)
    setMounted(element)
  })

  // A custom container may defer or omit the supplied list.
  const { handleKeyDown, onFocusedOption, hasOption } = useSuggestionKeys(
    props,
    suggestionsQuery,
    editing
  )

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
      plainTextValue: projection.text,
      singleLine,
      isInlineAutocomplete,
      inlineSuggestion: isInlineAutocomplete ? suggestionsQuery.inlineSuggestionDetails : null,
      isSuggestionsOpened:
        suggestionsQuery.isOpened &&
        (isInlineAutocomplete || suggestionsQuery.visible.length === 0 || hasOption),
      suggestionsOverlayId: caretLayout.suggestionsOverlayId,
      inlineAutocompleteLiveRegionId: caretLayout.inlineAutocompleteLiveRegionId,
      focusIndex:
        hasOption && suggestionsQuery.visible.length > 0 ? suggestionsQuery.focusIndex : -1,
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
        focusIndex={suggestionsQuery.focusIndex}
        scrollFocusedIntoView={state.scrollFocusedIntoView}
        containerRef={caretLayout.setSuggestionsElement}
        rows={suggestionsQuery.visible}
        onFocusedOption={onFocusedOption}
        customSuggestionsContainer={props.customSuggestionsContainer}
        onSelect={editing.addMention}
        onMouseDown={editing.handleSuggestionsMouseDown}
        onMouseEnter={suggestionsQuery.handleSuggestionsMouseEnter}
        onLoadMore={suggestionsQuery.loadMoreSuggestions}
        isLoading={suggestionsQuery.isLoading}
        isOpened={suggestionsQuery.isOpened}
        a11ySuggestionsListLabel={props.a11ySuggestionsListLabel}
      />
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
      singleLine={singleLine}
      selectionStart={controlRange?.start ?? null}
      selectionEnd={controlRange?.end ?? null}
      recomputeVersion={state.highlighterRecomputeVersion}
      onCaretPositionChange={caretLayout.handleCaretPositionChange}
      mentionSelectionMap={currentMentionSelectionMap}
    />
  )

  const renderHiddenFormInput = (): ReactNode => {
    if (props.name === undefined || props.name.length === 0) {
      return null
    }

    return (
      <input
        type="hidden"
        form={props.form}
        name={props.name}
        value={value}
        readOnly
        disabled={props.disabled}
      />
    )
  }

  const renderMeasurementBridge = (): ReactElement => (
    <MeasurementBridge
      container={caretLayout.containerElementRef.current}
      highlighter={caretLayout.highlighterElementRef.current}
      input={mounted}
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

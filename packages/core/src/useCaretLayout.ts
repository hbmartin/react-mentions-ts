import { useEffect, useLayoutEffect, useRef } from 'react'
import type React from 'react'
import {
  applyHighlighterViewPatch,
  applyTextareaResizePatch,
  areInlineSuggestionPositionsEqual,
  areSuggestionsPositionsEqual,
  calculateInlineSuggestionPosition,
  calculateSuggestionsPosition,
  createPendingViewSync,
  getViewSyncDecision,
  getHighlighterViewPatch,
  getTextareaResizePatch,
  hasPendingViewSync,
  mergePendingViewSync,
  measureCaretOffset,
  readInputStyles,
  sameMeasurement,
} from './MentionsInputLayout'
import type { MeasurementKey, PendingViewSync, ViewSyncCommit } from './MentionsInputLayout'
import type { SetMentionsInputState } from './MentionsInputState'
import type {
  CaretCoordinates,
  InputElement,
  MentionsInputProps,
  MentionsInputState,
} from './types'
import { listen } from './utils/listen'
import { useCommittedRef, useEventCallback } from './utils/useEventCallback'

let generatedIdCounter = 0

const createGeneratedId = (): string => {
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto

  if (typeof cryptoObject?.randomUUID === 'function') {
    return `mentions-${cryptoObject.randomUUID()}`
  }

  generatedIdCounter += 1
  return `mentions-${generatedIdCounter.toString()}`
}

interface UseCaretLayoutArgs<Extra extends Record<string, unknown>> {
  props: MentionsInputProps<Extra>
  // Owned by the caller, which reads the control's kind before this hook runs.
  inputElementRef: React.RefObject<InputElement | null>
  mounted: InputElement | null
  state: MentionsInputState
  stateRef: React.RefObject<MentionsInputState>
  setState: SetMentionsInputState
  isInlineAutocomplete: boolean
  hasInlineSuggestion: boolean
  getHasInlineSuggestion: () => boolean
  frame: MeasurementKey['frame']
  suggestionsLayoutKey: object | null
}

const getExplicitId = (id: unknown): string | null =>
  typeof id === 'string' && id.trim().length > 0 ? id.trim() : null

const isDocumentLike = (value: unknown): value is Document =>
  typeof value === 'object' &&
  value !== null &&
  'nodeType' in value &&
  (value as { nodeType: number }).nodeType === 9 &&
  'body' in value

const inModalDialog = (input: Element): boolean => {
  try {
    for (let node: Element | null = input; node;) {
      if (node.localName === 'dialog' && node.matches(':modal')) {
        return true
      }
      node =
        node.assignedSlot ??
        node.parentElement ??
        (node.getRootNode() as Partial<ShadowRoot>).host ??
        null
    }
  } catch {
    // A selector engine that does not know `:modal` throws on it, as the one in jsdom 26 and
    // older can. A dialog it cannot ask has no top layer to keep the list in.
  }
  return false
}

const resolvePortalHostValue = (
  host: MentionsInputProps['suggestionsPortalHost'],
  input: InputElement
): Element | null => {
  // A null prop always asks for the input's own container.
  if (host === null) {
    return null
  }
  // A function is read each time, so it can name an element that mounts after the input. The
  // null it returns is the ref with no element yet, which names no host.
  const target = typeof host === 'function' ? host() : host
  // The body is outside a modal dialog's interactive content. Keep the fallback in the
  // input's own tree there so the list stays interactive and its ARIA references resolve.
  return isDocumentLike(target)
    ? target.body
    : target || (inModalDialog(input) ? null : input.ownerDocument.body)
}

const readInputAttributes = (input: InputElement | null): string | null =>
  input === null ? null : `${input.className}\n${input.getAttribute('style') ?? ''}`

const hasAnimationFrame = (): boolean => typeof globalThis.requestAnimationFrame === 'function'

const hasScrollDrift = (input: InputElement | null, highlighter: HTMLDivElement | null): boolean =>
  input !== null &&
  highlighter !== null &&
  (input.scrollTop !== highlighter.scrollTop || input.scrollLeft !== highlighter.scrollLeft)

export const useCaretLayout = <Extra extends Record<string, unknown>>(
  args: UseCaretLayoutArgs<Extra>
) => {
  // Resolved during render from current props once mounted (never during SSR) so the portal
  // target and layout measurement always agree when suggestionsPortalHost changes.
  const portalHost =
    args.mounted && !args.isInlineAutocomplete
      ? resolvePortalHostValue(args.props.suggestionsPortalHost, args.mounted)
      : null
  const argsRef = useCommittedRef({ ...args, portalHost })

  const containerElementRef = useRef<HTMLDivElement | null>(null)
  const { inputElementRef } = args
  const highlighterElementRef = useRef<HTMLDivElement | null>(null)
  const suggestionsElementRef = useRef<HTMLDivElement | null>(null)
  const measuredCaret = useRef<CaretCoordinates | null>(null)
  const queuedMeasurement = useRef<MeasurementKey | null>(null)
  const pendingViewSyncRef = useRef<PendingViewSync>(createPendingViewSync())
  const isFlushingViewSyncRef = useRef(false)
  const scrollSyncFrameRef = useRef<number | null>(null)
  const autoResizeFrameRef = useRef<number | null>(null)
  // The textarea whose height auto-resize set, which it takes back when it is turned off.
  const autoResizedRef = useRef<InputElement | null>(null)
  const didUnmountRef = useRef(false)
  // The input's class and style attributes when the highlighter last copied its box.
  const syncedInputAttributesRef = useRef<string | null>(null)
  // The input's computed typography, padding and borders at that time.
  const syncedStyleKeyRef = useRef<string | null>(null)
  const pendingHighlighterRecomputeRef = useRef(false)
  const queuedHighlighterRecomputeRef = useRef(false)
  const previousCommitRef = useRef<ViewSyncCommit | null>(null)

  const cancelScheduledFrame = useEventCallback(
    (frameRef: React.RefObject<number | null>): void => {
      const frame = frameRef.current
      if (frame !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(frame)
      }
      frameRef.current = null
    }
  )

  const explicitId = getExplicitId(args.props.id)
  const baseId = explicitId ?? args.state.generatedId
  const suggestionsOverlayId = baseId === null ? undefined : `${baseId}-suggestions`
  const inlineAutocompleteLiveRegionId = baseId === null ? undefined : `${baseId}-inline-live`

  const ensureGeneratedId = useEventCallback((): void => {
    if (
      getExplicitId(argsRef.current.props.id) !== null ||
      argsRef.current.stateRef.current.generatedId !== null
    ) {
      return
    }

    argsRef.current.setState({ generatedId: createGeneratedId() })
  })

  const shouldMeasureSuggestions = useEventCallback(
    (): boolean => !argsRef.current.isInlineAutocomplete && argsRef.current.frame.selection !== null
  )

  const shouldMeasureInline = useEventCallback(
    (): boolean => argsRef.current.isInlineAutocomplete && argsRef.current.frame.selection !== null
  )

  // Below the caret, the list's height cannot affect placement. A page or
  // loading indicator changing inside the same node needs no new portal probe.
  // Above and auto placement depend on the height of the current content.
  const placementContent = useEventCallback(() => {
    const { props, isInlineAutocomplete, suggestionsLayoutKey } = argsRef.current
    return !isInlineAutocomplete && (props.suggestionsPlacement ?? 'below') === 'below'
      ? suggestionsElementRef.current
      : suggestionsLayoutKey
  })

  const measurementKey = useEventCallback((): MeasurementKey => {
    const { frame, isInlineAutocomplete: inline, portalHost: currentPortalHost } = argsRef.current
    return {
      frame,
      inline,
      content: placementContent(),
      highlighter: highlighterElementRef.current,
      overlay: suggestionsElementRef.current,
      target: inline
        ? (highlighterElementRef.current?.parentElement ?? null)
        : (currentPortalHost ?? containerElementRef.current),
    }
  })

  // Scroll and resize work survives a new frame. Placement only belongs to
  // the frame and DOM nodes that requested it, including a portal remount.
  const discardStalePlacement = useEventCallback(() => {
    const queued = queuedMeasurement.current
    if (queued && !sameMeasurement(queued, measurementKey())) {
      pendingViewSyncRef.current.measureSuggestions = false
      pendingViewSyncRef.current.measureInline = false
      queuedMeasurement.current = null
    }
  })

  const resolveViewSyncFlags = useEventCallback(
    (flags: Partial<PendingViewSync>): Partial<PendingViewSync> => ({
      ...flags,
      measureSuggestions: flags.measureSuggestions === true && shouldMeasureSuggestions(),
      measureInline: flags.measureInline === true && shouldMeasureInline(),
    })
  )

  // A recheck copies the input again only if its scroll or styles changed since the last copy.
  // No event or resize need report that: the browser puts the scroll back after an edit, and an
  // app's effect can restyle an ancestor of the input.
  const updateHighlighterScroll = useEventCallback((recheck = false): boolean => {
    const input = inputElementRef.current
    const highlighter = highlighterElementRef.current
    const styles = readInputStyles(input)
    const styleKey = JSON.stringify(styles)
    if (recheck && !hasScrollDrift(input, highlighter) && styleKey === syncedStyleKeyRef.current) {
      return false
    }

    syncedInputAttributesRef.current = readInputAttributes(input)
    syncedStyleKeyRef.current = styleKey
    return applyHighlighterViewPatch(
      highlighter,
      getHighlighterViewPatch(input, highlighter, styles)
    )
  })

  const syncTextareaHeight = (input: InputElement | null, props: MentionsInputProps<Extra>) => {
    if (!(input instanceof HTMLTextAreaElement)) {
      return false
    }
    const didUpdate = applyTextareaResizePatch(
      input,
      getTextareaResizePatch(input, props, autoResizedRef.current === input)
    )
    autoResizedRef.current = props.singleLine !== true && props.autoResize === true ? input : null
    return didUpdate
  }

  const resetTextareaHeight = useEventCallback((): boolean => {
    const input = inputElementRef.current
    if (!(input instanceof HTMLTextAreaElement)) {
      return false
    }
    const didUpdate = syncTextareaHeight(input, argsRef.current.props)
    cancelScheduledFrame(autoResizeFrameRef)

    if (autoResizedRef.current !== input || !hasAnimationFrame()) {
      return didUpdate
    }

    autoResizeFrameRef.current = globalThis.requestAnimationFrame(() => {
      autoResizeFrameRef.current = null
      // The resize observer reports the new height only after this frame is laid out, and its
      // sync runs a frame later. Give the highlighter the height before this frame paints.
      if (syncTextareaHeight(inputElementRef.current, argsRef.current.props)) {
        requestViewSync({ syncScroll: true }, { flushNow: true })
      }
    })

    return didUpdate
  })

  const updateSuggestionsPosition = useEventCallback((): boolean => {
    const frame = argsRef.current
    const { props, stateRef, setState } = frame
    const suggestions = suggestionsElementRef.current
    const highlighter = highlighterElementRef.current
    const container = containerElementRef.current

    // The marker has already been committed. Sample it in this layout
    // pass, after box and scroll sync, before the first visible paint.
    const marker =
      suggestions && highlighter?.querySelector<HTMLSpanElement>('[data-mentions-caret]')
    const caretPosition = marker ? measureCaretOffset(marker) : null
    measuredCaret.current = caretPosition
    if (!caretPosition || !suggestions || !highlighter || !container) {
      if (areSuggestionsPositionsEqual({}, stateRef.current.suggestionsPosition)) {
        return false
      }

      setState({ suggestionsPosition: {} })
      return true
    }

    const position =
      calculateSuggestionsPosition({
        caretPosition,
        suggestionsPlacement: props.suggestionsPlacement ?? 'below',
        anchorMode: props.anchorMode ?? 'caret',
        resolvedPortalHost: frame.portalHost,
        suggestions,
        highlighter,
        container,
      }) ?? {}

    if (
      frame !== argsRef.current ||
      suggestions !== suggestionsElementRef.current ||
      highlighter !== highlighterElementRef.current ||
      container !== containerElementRef.current ||
      areSuggestionsPositionsEqual(position, stateRef.current.suggestionsPosition)
    ) {
      return false
    }

    setState({ suggestionsPosition: position })
    return true
  })

  const updateInlineSuggestionPosition = useEventCallback((): boolean => {
    const { stateRef, setState } = argsRef.current

    if (!argsRef.current.isInlineAutocomplete) {
      if (stateRef.current.inlineSuggestionPosition === null) {
        return false
      }

      setState({ inlineSuggestionPosition: null })
      return true
    }

    const frame = argsRef.current
    const highlighter = highlighterElementRef.current
    const measurement = frame.getHasInlineSuggestion()
      ? calculateInlineSuggestionPosition({ highlighter })
      : null

    if (frame !== argsRef.current || highlighter !== highlighterElementRef.current) {
      return false
    }

    measuredCaret.current = measurement?.caretOffset ?? null
    const nextPosition = measurement?.position ?? null
    if (
      areInlineSuggestionPositionsEqual(stateRef.current.inlineSuggestionPosition, nextPosition)
    ) {
      return false
    }

    setState({ inlineSuggestionPosition: nextPosition })
    return true
  })

  const scheduleHighlighterRecompute = useEventCallback((): void => {
    if (didUnmountRef.current) {
      return
    }

    if (pendingHighlighterRecomputeRef.current) {
      queuedHighlighterRecomputeRef.current = true
      return
    }

    pendingHighlighterRecomputeRef.current = true
    argsRef.current.setState((prevState) => ({
      highlighterRecomputeVersion: prevState.highlighterRecomputeVersion + 1,
    }))
  })

  const flushPendingViewSync = useEventCallback((): boolean => {
    if (
      didUnmountRef.current ||
      isFlushingViewSyncRef.current ||
      !hasPendingViewSync(pendingViewSyncRef.current)
    ) {
      return false
    }

    if (scrollSyncFrameRef.current !== null) {
      cancelScheduledFrame(scrollSyncFrameRef)
    }

    isFlushingViewSyncRef.current = true

    try {
      discardStalePlacement()
      queuedMeasurement.current = null
      const pendingViewSync = pendingViewSyncRef.current
      pendingViewSyncRef.current = createPendingViewSync()
      // Scroll events mirror the box. Only a committed value or a change
      // to the box itself needs to measure and reset the textarea's height.
      let layoutDidChange = pendingViewSync.resizeTextarea && resetTextareaHeight()

      // A queued recheck can share a frame with a resize or an explicit scroll sync.
      // Only the recheck alone can skip measuring the input's box.
      const syncScroll = pendingViewSync.syncScroll || pendingViewSync.resizeTextarea
      const needsRecheck = syncScroll || pendingViewSync.recheckHighlighter
      const updatedHighlighter = needsRecheck && updateHighlighterScroll(!syncScroll)
      layoutDidChange = updatedHighlighter || layoutDidChange
      const recheckDrifted = !syncScroll && updatedHighlighter

      if (pendingViewSync.measureSuggestions || (recheckDrifted && shouldMeasureSuggestions())) {
        updateSuggestionsPosition()
      }

      if (pendingViewSync.measureInline || (recheckDrifted && shouldMeasureInline())) {
        updateInlineSuggestionPosition()
      }

      if (pendingViewSync.recomputeHighlighter || layoutDidChange) {
        scheduleHighlighterRecompute()
      }

      // An intervening commit may consume the recheck before the browser restores scroll.
      return needsRecheck
    } finally {
      isFlushingViewSyncRef.current = false
    }
  })

  const requestViewSync = useEventCallback(
    (
      flags: Partial<PendingViewSync>,
      options: {
        flushNow?: boolean
      } = {}
    ): boolean => {
      discardStalePlacement()
      const filteredFlags = resolveViewSyncFlags(flags)
      if (filteredFlags.measureSuggestions === true || filteredFlags.measureInline === true) {
        queuedMeasurement.current = measurementKey()
      }
      pendingViewSyncRef.current = mergePendingViewSync(pendingViewSyncRef.current, filteredFlags)

      if (!hasPendingViewSync(pendingViewSyncRef.current)) {
        return false
      }

      if (options.flushNow === true || !hasAnimationFrame()) {
        return flushPendingViewSync()
      }

      if (scrollSyncFrameRef.current === null) {
        scrollSyncFrameRef.current = globalThis.requestAnimationFrame(() => {
          scrollSyncFrameRef.current = null
          flushPendingViewSync()
        })
      }
      return false
    }
  )

  const requestHighlighterScrollSync = useEventCallback((): void => {
    requestViewSync({
      syncScroll: true,
      measureSuggestions: true,
      measureInline: true,
    })
  })

  const handleCaretPositionChange = useEventCallback((position: CaretCoordinates): void => {
    // The highlighter may detect a later font or box change. This sample
    // only invalidates geometry; placement always reads the live marker.
    const measured = measuredCaret.current
    if (measured?.left === position.left && measured.top === position.top) {
      return
    }
    requestViewSync({
      measureSuggestions: true,
      measureInline: true,
    })
  })

  const handleInputScroll = useEventCallback((): void => {
    requestViewSync(
      {
        syncScroll: true,
        measureSuggestions: true,
        measureInline: true,
      },
      { flushNow: true }
    )
  })

  const handleDocumentScroll = useEventCallback((event?: Event): void => {
    if (event?.target === inputElementRef.current) {
      return
    }

    if (!shouldMeasureSuggestions() && !shouldMeasureInline()) {
      return
    }

    requestViewSync({
      measureSuggestions: true,
      measureInline: true,
    })
  })

  const setContainerElement = useEventCallback((element: HTMLDivElement | null): void => {
    containerElementRef.current = element
  })

  const setHighlighterElement = useEventCallback((element: HTMLDivElement | null): void => {
    highlighterElementRef.current = element
  })

  const setSuggestionsElement = useEventCallback((element: HTMLDivElement | null): void => {
    suggestionsElementRef.current = element
  })

  const setInputRef = useEventCallback((element: InputElement | null): void => {
    inputElementRef.current = element
    const { inputRef } = argsRef.current.props
    if (typeof inputRef === 'function') {
      inputRef(element)
    } else if (inputRef !== null && inputRef !== undefined) {
      inputRef.current = element
    }
  })

  useLayoutEffect(() => {
    didUnmountRef.current = false

    return () => {
      didUnmountRef.current = true
      cancelScheduledFrame(scrollSyncFrameRef)
      cancelScheduledFrame(autoResizeFrameRef)
      queuedMeasurement.current = null
      pendingHighlighterRecomputeRef.current = false
      queuedHighlighterRecomputeRef.current = false
    }
  }, [cancelScheduledFrame])

  useLayoutEffect(() => {
    if (!pendingHighlighterRecomputeRef.current) {
      return
    }

    pendingHighlighterRecomputeRef.current = false
    if (queuedHighlighterRecomputeRef.current) {
      queuedHighlighterRecomputeRef.current = false
      scheduleHighlighterRecompute()
    }
  }, [args.state.highlighterRecomputeVersion, scheduleHighlighterRecompute])

  useLayoutEffect(() => {
    const { props, state, frame, isInlineAutocomplete, hasInlineSuggestion } = argsRef.current
    const previousCommit = previousCommitRef.current
    const currentCommit: ViewSyncCommit = {
      view: frame.view,
      autoResize: props.autoResize,
      singleLine: props.singleLine,
      anchorMode: props.anchorMode,
      suggestionsPlacement: props.suggestionsPlacement,
      // The host itself: a function that is new on each render still names the same one.
      suggestionsPortalHost: portalHost,
      isInlineAutocomplete,
      hasInlineSuggestion,
      suggestionsLayoutKey: placementContent(),
      // The frame's, not the state's: a value of the owner's own has no selection until the DOM
      // is read, so no caret marker to measure in a list that stays mounted.
      selectionStart: frame.selection?.start ?? null,
      selectionEnd: frame.selection?.end ?? null,
      generatedId: state.generatedId,
    }
    const decision = getViewSyncDecision(previousCommit, currentCommit)

    ensureGeneratedId()
    // A commit that changes nothing leaves a queued recheck to its frame, unless the scroll has
    // already drifted: this commit is then the last chance to place the suggestions before paint.
    if (
      hasPendingViewSync(decision.flags) ||
      (pendingViewSyncRef.current.recheckHighlighter &&
        hasScrollDrift(inputElementRef.current, highlighterElementRef.current))
    ) {
      const needsRecheck = requestViewSync(decision.flags, { flushNow: true })

      // Chrome can move an input's scroll while it edits and put it back once the event is over,
      // with no scroll event. An app's effect can restyle the input after this one. Check both
      // before the next paint.
      if (needsRecheck && previousCommit !== null && hasAnimationFrame()) {
        requestViewSync({ recheckHighlighter: true })
      }
    }

    previousCommitRef.current = currentCommit
  }, [
    argsRef,
    args.frame.selection?.end,
    args.frame.selection?.start,
    args.frame.view,
    args.hasInlineSuggestion,
    args.isInlineAutocomplete,
    args.props.anchorMode,
    args.props.autoResize,
    args.props.singleLine,
    args.props.suggestionsPlacement,
    portalHost,
    args.state.generatedId,
    args.suggestionsLayoutKey,
    // A ref from the caller: the same object every render.
    inputElementRef,
    placementContent,
    ensureGeneratedId,
    requestViewSync,
  ])

  // A new class or style can change the input's padding, border or font without changing
  // its size, which the resize observer would miss. Comparing two strings per commit
  // catches it, e.g. `classNames.input` swapping `px-2` for `px-4`.
  useLayoutEffect(() => {
    if (readInputAttributes(inputElementRef.current) !== syncedInputAttributesRef.current) {
      requestViewSync(
        { resizeTextarea: true, syncScroll: true, measureSuggestions: true, measureInline: true },
        { flushNow: true }
      )
    }
  })

  useEffect(() => {
    const ownerDocument = inputElementRef.current?.ownerDocument

    if (ownerDocument === undefined) {
      return undefined
    }

    return listen(ownerDocument, ['scroll'], handleDocumentScroll, true)
  }, [
    args.props.inputComponent,
    args.props.singleLine,
    args.state.generatedId,
    handleDocumentScroll,
    // A ref from the caller: the same object every render.
    inputElementRef,
  ])

  return {
    containerElementRef,
    inputElementRef,
    highlighterElementRef,
    suggestionsElementRef,
    pendingViewSyncRef,
    scrollSyncFrameRef,
    autoResizeFrameRef,
    setContainerElement,
    setInputRef,
    setHighlighterElement,
    setSuggestionsElement,
    suggestionsOverlayId,
    inlineAutocompleteLiveRegionId,
    ensureGeneratedIdIfNeeded: ensureGeneratedId,
    portalHost,
    requestViewSync,
    flushPendingViewSync,
    resetTextareaHeight,
    updateInlineSuggestionPosition,
    handleCaretPositionChange,
    scheduleHighlighterRecompute,
    updateSuggestionsPosition,
    updateHighlighterScroll,
    requestHighlighterScrollSync,
    handleInputScroll,
    handleDocumentScroll,
  }
}

import { eventFor, type BoundFrame, type Proposal } from './engine/adapter'
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type {
  ChangeEvent,
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  SyntheticEvent,
} from 'react'
import { edit, copy, selection, smallestChange, type Frame, type EditResult } from './engine/edits'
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
import {
  clipboardHtml,
  extractMentionsMarkupFromHtml,
  getTrustedClipboardMarkup,
} from './mentionsClipboard'
import type { useMentionsComposition, NativeInputEvent } from './useMentionsComposition'
import { useMentionsDocumentEvents } from './useMentionsDocumentEvents'
import { listen } from './utils/listen'
import { isFocused } from './utils/shadowRoot'
import { useCommittedRef, useEventCallback } from './utils/useEventCallback'

interface UseMentionsEditingArgs<Extra extends Record<string, unknown>> {
  mounted: InputElement | null
  composition: ReturnType<typeof useMentionsComposition>
  propose: (change: Proposal, target: InputElement) => () => boolean
  advanceSelection: (range: Proposal['selection'], target: InputElement) => void
  nextCommand: (target: InputElement) => Proposal | null
  committed: React.RefObject<BoundFrame | null>
  answered: Proposal | null
  projection: Projection
  props: MentionsInputProps<Extra>
  stateRef: React.RefObject<MentionsInputState>
  setState: SetMentionsInputState
  inputElementRef: React.RefObject<InputElement | null>
  config: ReadonlyArray<PreparedMentionChildConfig<Extra>>
  acceptRow: (query: QueryInfo, item: SuggestionDataItem<Extra>, caret: number) => EditResult<Extra>
  cacheSnapshot: (snapshot: MentionValueSnapshot) => void
  updateMentionsQueries: (view: Projection, caret: number, reason: 'edit' | 'move') => void
  clearSuggestions: (extraPatch?: MentionsInputStatePatch) => void
  requestHighlighterScrollSync: () => void
}

interface CommandSelection {
  view: Projection
  range: Frame['selection']
}

interface QueuedInsert<Extra extends Record<string, unknown>> {
  readonly text: string
  before: Frame<Extra>
  result: EditResult<Extra>
  /** The control's selection when the command was issued, if the preview edits there. */
  readonly issued?: CommandSelection
  readonly placed?: CommandSelection
}

interface Hydration<Extra extends Record<string, unknown>> {
  input: InputElement
  before: Frame<Extra> | null
  text: string
  commands: QueuedInsert<Extra>[]
  /** Whether a queued command changed the value. */
  changed: boolean
  earlyEdit?: EditResult<Extra> | null
  draft?: Frame<Extra>
  nextIndex?: number
  /** The expected frame where the remaining commands start. */
  replayFrame?: Frame<Extra>
}

type Editability = Pick<MentionsInputProps, 'disabled' | 'readOnly'>

const isEditable = (input: InputElement, props: Editability) =>
  !input.disabled && !input.readOnly && props.disabled !== true && props.readOnly !== true

const canQuerySelection = (input: InputElement, view: Projection, props: Editability) =>
  input.value === view.text && isEditable(input, props)

const publishCommandSelection = <Extra extends Record<string, unknown>>(
  args: UseMentionsEditingArgs<Extra>,
  view: Projection,
  { start, end }: Frame['selection']
): void => {
  const patch = { selectionStart: start, selectionEnd: end }
  if (start !== end) {
    args.clearSuggestions(patch)
    return
  }
  args.setState(patch)
  args.updateMentionsQueries(view, end, 'edit')
}

const readSelection = (input: InputElement): Frame['selection'] =>
  selection(input.selectionStart ?? 0, input.selectionEnd ?? 0)

const sameSelection = (left: Frame['selection'] | undefined, right: Frame['selection']) =>
  left?.start === right.start && left.end === right.end

const sameEditFrame = <Extra extends Record<string, unknown>>(
  left: Frame<Extra>,
  right: Frame<Extra>
) =>
  left.view === right.view &&
  left.config === right.config &&
  sameSelection(left.selection, right.selection)

const readEarlyEdit = <Extra extends Record<string, unknown>>(
  snapshot: Hydration<Extra>
): EditResult<Extra> | null => {
  if (snapshot.earlyEdit === undefined) {
    const { before, text } = snapshot
    // Where the caret was is unknown, so take the smallest change: one found from the caret
    // can cover a mention that the typing did not touch.
    const change = before && smallestChange(before.view, text)
    snapshot.earlyEdit = change
      ? edit(
          { ...before, selection: change.selection },
          {
            type: 'input',
            textAfter: text,
            selectionAfter: change.selectionAfter,
            composing: false,
          }
        )
      : null
  }
  return snapshot.earlyEdit
}

const rememberPlacedCaret = (input: InputElement, placed?: CommandSelection): void => {
  if (placed?.view.text === input.value) {
    placed.range = readSelection(input)
  }
}

// Until a command changes the value, the selection to edit is the one in the control, which the
// owner can move between commands: after one that only placed the caret, or one that was
// rejected. Each command reads it as it is issued, and replay gives it the same selection,
// whatever moves it after the call. Later commands go where the change before them ended.
const readIssued = <Extra extends Record<string, unknown>>(
  { input, changed }: Hydration<Extra>,
  view: Projection
): Frame['selection'] | undefined =>
  changed || input.value !== view.text ? undefined : readSelection(input)

const editQueued = <Extra extends Record<string, unknown>>(
  captured: Hydration<Extra>,
  current: Frame<Extra>,
  command: QueuedInsert<Extra>
): EditResult<Extra> => {
  const { issued, placed } = command
  // A different projection can show the same text with a mention inside the old range.
  const before = issued?.view === current.view ? { ...current, selection: issued.range } : current
  if (!sameEditFrame(command.before, before)) {
    command.before = before
    command.result = edit(before, { type: 'insert-text', text: command.text })
    captured.draft = undefined
  }
  const { result } = command
  if (
    result.type === 'unchanged' &&
    placed?.view === before.view &&
    !sameSelection(result.selection, placed.range)
  ) {
    captured.draft = undefined
    return { ...result, selection: placed.range }
  }
  return result
}

const afterInsert = <Extra extends Record<string, unknown>>(
  before: Frame<Extra>,
  result: EditResult<Extra> | null
): Frame<Extra> =>
  result && result.type !== 'rejected' && result.selection
    ? {
        ...before,
        view: result.type === 'changed' ? result.view : before.view,
        selection: result.selection,
      }
    : before

// Only rebuild the unplayed suffix if a different frame invalidated its preview.
const replayDraft = <Extra extends Record<string, unknown>>(
  captured: Hydration<Extra>,
  current: Frame<Extra>,
  next: number
): Frame<Extra> => {
  let draft = current
  for (let index = next; index < captured.commands.length; index++) {
    draft = afterInsert(draft, editQueued(captured, draft, captured.commands[index]))
  }
  captured.draft = draft
  return draft
}

const queueInsert = <Extra extends Record<string, unknown>>(
  captured: Hydration<Extra>,
  current: Frame<Extra>,
  text: string
): void => {
  const { input, commands, nextIndex } = captured
  rememberPlacedCaret(input, commands.at(-1)?.placed)
  if (captured.replayFrame && !sameEditFrame(captured.replayFrame, current)) {
    captured.replayFrame = current
    captured.draft = undefined
  }
  const base =
    captured.draft ??
    (nextIndex === undefined
      ? afterInsert(current, readEarlyEdit(captured))
      : replayDraft(captured, current, nextIndex))
  const range = readIssued(captured, base.view)
  const issued = range && { view: base.view, range }
  const before = issued ? { ...base, selection: issued.range } : base
  const result = edit(before, { type: 'insert-text', text })
  if (result.type === 'unchanged' && !result.selection) {
    return
  }
  const placed =
    result.type === 'unchanged' && result.selection && before.view.text === input.value
      ? { view: before.view, range: result.selection }
      : undefined
  commands.push({ text, before, result, issued, placed })
  captured.draft = afterInsert(before, result)
  captured.changed ||= result.type === 'changed'
  // Advance the draft before focus can issue another command.
  if (placed) {
    input.setSelectionRange(placed.range.start, placed.range.end)
  }
  if (result.type !== 'rejected') {
    input.focus()
  }
}

// How a pick or an insertText takes focus as it is committed. A command queued during
// hydration took focus when it was issued, and is committed with `keepFocus`.
const takeFocus = (input: InputElement): void => input.focus()
const keepFocus = (): void => undefined

// Nothing to listen for: the first render of a hydration is the only one that differs.
const unsubscribed = () => () => undefined
const onClient = () => false
const onServer = () => true

// The rejections that come from a mention's serializer: they go to reportError.
const reported = (reason: string): boolean =>
  reason === 'serializer' || reason === 'unreadable-pick'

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
  return (htmlMarkup && getTrustedClipboardMarkup(htmlMarkup, plainText, config)) ?? plainText
}

export const useMentionsEditing = <Extra extends Record<string, unknown>>(
  args: UseMentionsEditingArgs<Extra>
) => {
  const argsRef = useCommittedRef(args)

  // What stops listening for the release of a press, which can be outside the list (including a
  // portalled list).
  const press = useRef<(() => void) | null>(null)
  const release = useEventCallback(() => {
    press.current?.()
    press.current = null
  })
  // Suppress the native select echo until the text or caret changes.
  const dismissedRef = useRef<{
    readonly controlText: string
    readonly caret: number
    readonly proposal?: Proposal
  } | null>(null)
  const { answered, committed, composition } = args

  // When the owner answers a pick with a transformed value, move the echo guard to
  // the committed text and caret so the browser's selection echo does not reopen it.
  useLayoutEffect(() => {
    const dismissed = dismissedRef.current
    const current = committed.current
    if (
      dismissed?.proposal !== undefined &&
      dismissed.proposal === answered &&
      current?.selection &&
      current.selection.start === current.selection.end
    ) {
      dismissedRef.current = { controlText: current.view.text, caret: current.selection.end }
    }
  }, [answered, committed])

  const frame = useEventCallback((readOnly = false, command = false): Frame<Extra> | null => {
    const { inputElementRef, props, projection, config } = argsRef.current
    const input = inputElementRef.current
    if (!input || (!readOnly && !isEditable(input, props))) {
      return null
    }
    const proposed = command ? argsRef.current.nextCommand(input) : null
    return {
      view: proposed?.view ?? projection,
      config,
      selection: proposed?.selection ?? readSelection(input),
    }
  })

  const commit = useEventCallback(
    (
      before: Frame<Extra>,
      result: EditResult<Extra>,
      nativeEvent?: Event,
      focus = takeFocus
    ): boolean => {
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
        // A select event still owed for this caret must not reopen the list: the next Tab would
        // pick the same row again. Dismiss before the report, as its handler can edit the text,
        // and the list that opens is not this one.
        if (result.reason !== 'stale') {
          dismiss()
        }
        if (reported(result.reason)) {
          // An app that takes refused picks has handled this one: nothing is reported.
          if (result.pick && props.onRejectedPick) {
            props.onRejectedPick({ ...result.pick, error: result.error })
          } else {
            ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(result.error)
          }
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
            focus(input)
          }
          // A field that lost focus, as an onPaste handler can make it, stays closed. So does
          // one that was locked, before a queued command ran or by an onFocus handler: it has
          // no frame to edit. An onFocus handler's edit or caret, rendered already or not, stands.
          const next = frame(false, true)
          if (
            isFocused(input) &&
            next?.view === before.view &&
            next.selection.start === start &&
            next.selection.end === end
          ) {
            publishCommandSelection(argsRef.current, before.view, result.selection)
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
        focus(input)
      }
      dismissedRef.current =
        cause.type === 'pick'
          ? { controlText: view.text, caret: range.end, proposal: result }
          : null
      // A field that lost focus, as an onPaste or onMentionsChange handler can make it, keeps no
      // selection and stays closed. An input event can reach a field that never had focus, which
      // text that was there before hydration has not.
      const unfocusedInput = cause.type === 'input' && !!nativeEvent && !isFocused(input)
      const active = () =>
        isEditable(input, argsRef.current.props) && (unfocusedInput || isFocused(input))
      if (!active()) {
        clearSuggestions({ selectionStart: null, selectionEnd: null })
      } else if (queries !== 'refresh' || range.start !== range.end) {
        clearSuggestions({ selectionStart: range.start, selectionEnd: range.end })
      } else {
        setState({ selectionStart: range.start, selectionEnd: range.end })
      }
      // An owner can issue another command synchronously. Deliver each change
      // once, but only let the last proposal observe the resulting caret.
      props.onMentionsChange?.(eventFor(before.view.doc, result, nativeEvent))
      if (queries === 'refresh' && range.start === range.end && isCurrent() && active()) {
        updateMentionsQueries(view, range.end, 'edit')
      }
      requestHighlighterScrollSync()
      return true
    }
  )

  // Text typed into the server's markup is still in the control when React hydrates it, and
  // a parent can lock it before the passive effect runs. Capture it while it is still editable.
  const hydrating = useSyncExternalStore(unsubscribed, onClient, onServer)
  const hydration = useRef<Hydration<Extra> | 'reported' | null>(null)
  useLayoutEffect(() => {
    const input = argsRef.current.inputElementRef.current
    if (hydrating && input) {
      // A Strict Mode replay can queue more commands, but the early typing was already reported.
      const before = hydration.current === null ? frame() : null
      hydration.current = { input, before, text: input.value, commands: [], changed: false }
    }
  }, [hydrating, argsRef, frame])

  const reportEarlyTyping = useEventCallback((captured: Hydration<Extra>): void => {
    const { before, input, text } = captured
    const result = readEarlyEdit(captured)
    if (!before || !result) {
      return
    }
    commit(
      before,
      result.type === 'changed' && !result.restoreSelection
        ? { ...result, selection: input.value === text ? readSelection(input) : before.selection }
        : result
    )
  })

  const replay = useEventCallback((captured: Hydration<Extra>): void => {
    const { input, commands } = captured
    const { advanceSelection, inputElementRef, nextCommand, setState } = argsRef.current
    let restored: Proposal | undefined
    rememberPlacedCaret(
      input,
      commands.findLast((command) => command.result.type !== 'rejected')?.placed
    )
    hydration.current = captured
    try {
      for (let index = 0; index < commands.length; index++) {
        const current = frame(true, true)
        if (!current || inputElementRef.current !== input) {
          break
        }
        // Callbacks can append commands, so publish which entries are still waiting first.
        captured.nextIndex = index + 1
        const command = commands[index]
        const result = editQueued(captured, current, command)
        captured.changed ||= result.type === 'changed'
        captured.replayFrame = afterInsert(current, result)
        if (
          !commit(command.before, result, undefined, keepFocus) ||
          result.type !== 'unchanged' ||
          !result.selection
        ) {
          continue
        }
        const proposed = nextCommand(input)
        if (
          proposed?.view === command.before.view &&
          proposed.view.text === input.value &&
          sameSelection(proposed.selection, result.selection)
        ) {
          restored = proposed
        }
      }
    } finally {
      if (hydration.current === captured) {
        hydration.current = 'reported'
      }
    }

    // A rejection handler can move a caret that replay placed on a pending value.
    if (
      restored &&
      inputElementRef.current === input &&
      nextCommand(input) === restored &&
      restored.view.text === input.value &&
      isFocused(input)
    ) {
      const range = readSelection(input)
      if (!sameSelection(range, restored.selection)) {
        advanceSelection(range, input)
        setState({ selectionStart: range.start, selectionEnd: range.end })
      }
    }
  })

  useEffect(() => {
    const captured = hydration.current
    hydration.current = 'reported'
    if (
      captured === null ||
      captured === 'reported' ||
      argsRef.current.inputElementRef.current !== captured.input
    ) {
      return
    }
    // The early-typing handler can edit immediately, before any queued command is replayed.
    reportEarlyTyping(captured)
    replay(captured)
  }, [argsRef, reportEarlyTyping, replay])

  const insertText = useEventCallback((text: string): void => {
    const current = frame(false, true)
    if (!current) {
      return
    }
    const captured = hydration.current
    if (captured !== null && captured !== 'reported') {
      if (argsRef.current.inputElementRef.current === captured.input) {
        queueInsert(captured, current, text)
      }
    } else {
      commit(current, edit(current, { type: 'insert-text', text }))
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
      event.clipboardData.setData('text/html', clipboardHtml(before.view.doc, fragment))
      return true
    }
  )
  const handleClipboard = useEventCallback((event: ClipboardEvent): void => {
    if (!event.clipboardData) {
      return
    }
    const cut = event.type === 'cut'
    const copying = event.type === 'copy'
    const before = frame(copying)
    if (!before || ((cut || copying) && !saveSelectionToClipboard(event, cut))) {
      return
    }
    event.preventDefault()
    if (copying) {
      return
    }
    if (cut) {
      commit(before, edit(before, { type: 'cut' }), event)
      return
    }
    const text = readPastedMentionsMarkup(event.clipboardData, argsRef.current.config)
    // Without text, as with an image, there is nothing to put in place of the selection.
    if (text !== '') {
      commit(before, edit(before, { type: 'paste', text }), event)
    }
  })

  // Capture the pre-mutation control, not React's last selection event.
  // A canceled beforeinput cannot carry a range across a target or value change.
  const captured = useRef<{ input: InputElement; before: Frame<Extra>; event: Event } | null>(null)
  const capture = useEventCallback((event: Event) => {
    const input = argsRef.current.inputElementRef.current
    if (input) {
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

      if (reason === 'selectionchange' && !isFocused(input)) {
        return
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
        if (canQuerySelection(input, projection, argsRef.current.props)) {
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
    press.current = listen(
      event.currentTarget.ownerDocument,
      ['pointercancel', 'pointerup', 'mouseup'],
      release,
      true
    )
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

  const retainInput = useMentionsDocumentEvents({
    input: args.mounted,
    inputRef: args.inputElementRef,
    onBeforeInput: capture,
    onClipboard: handleClipboard,
    onSelectionChange: handleDocumentSelectionChange,
  })

  return {
    endInteraction,
    retainInput,
    isComposingRef: composition.isComposingRef,
    insertText,
    handleClipboard,
    saveSelectionToClipboard,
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

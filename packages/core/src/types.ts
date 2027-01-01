import type React from 'react'
import type {
  ChangeEvent,
  KeyboardEvent,
  ReactElement,
  ReactNode,
  RefObject,
  FocusEvent as ReactFocusEvent,
  SyntheticEvent,
} from 'react'

import type {
  DisplayTransform,
  MentionDefinition,
  MentionIdentifier,
  MentionOccurrence,
  MentionRange,
  MentionSerializer,
  MentionTrigger,
} from './storedTypes'

export type {
  DisplayTransform,
  MentionDefinition,
  MentionIdentifier,
  MentionInsertion,
  MentionOccurrence,
  MentionRange,
  MentionSerializer,
  MentionSerializerMatch,
  MentionTrigger,
} from './storedTypes'

// An item's fields beside the three the library reads. Not Omit, which keeps no named field
// of an interface that extends Record<string, unknown>.
type MentionItemFields<Extra> = {
  [Key in keyof Extra as Key extends 'id' | 'display' | 'highlights' ? never : Key]: Extra[Key]
}

// The fields are mapped one to one, with no key left out, so that TypeScript can read `Extra`
// back from the items a `Mention` is given.
export type MentionDataItem<Extra extends Record<string, unknown> = Record<string, unknown>> = {
  id: MentionIdentifier
  display?: string
  highlights?: { start: number; end: number }[]
} & { [Key in keyof Extra]: Extra[Key] }

export type SuggestionDataItem<Extra extends Record<string, unknown> = Record<string, unknown>> =
  MentionDataItem<Extra>

type MaybePromise<T> = T | Promise<T>

export type MentionSearchReason = 'query' | 'page'
export type MentionPageCursor = string | number | boolean | symbol | bigint | object

export interface MentionSearchContext {
  signal: AbortSignal
  cursor?: MentionPageCursor | null
  reason: MentionSearchReason
}

export interface MentionDataPage<Extra extends Record<string, unknown> = Record<string, unknown>> {
  items: ReadonlyArray<MentionDataItem<Extra>>
  nextCursor?: MentionPageCursor | null
  hasMore?: boolean
}

export type MentionDataProviderResult<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> = ReadonlyArray<MentionDataItem<Extra>> | MentionDataPage<Extra>

export interface NormalizedMentionDataPage<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> {
  items: MentionDataItem<Extra>[]
  nextCursor: MentionPageCursor | null
  hasMore: boolean
  paginated: boolean
}

export type DataSource<Extra extends Record<string, unknown> = Record<string, unknown>> =
  | ReadonlyArray<MentionDataItem<Extra>>
  | ((
      query: string,
      context: MentionSearchContext
    ) => MaybePromise<MentionDataProviderResult<Extra>>)

export function isDataSource<Extra extends Record<string, unknown> = Record<string, unknown>>(
  value: unknown
): value is DataSource<Extra> {
  return (
    typeof value === 'function' ||
    (Array.isArray(value) &&
      value.every((item) => typeof item === 'object' && item !== null && 'id' in item))
  )
}

export interface QueryInfo {
  childIndex: number
  query: string
  querySequenceStart: number
  querySequenceEnd: number
}

export interface SuggestionQueryState<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> {
  queryInfo: QueryInfo
  results: SuggestionDataItem<Extra>[]
  status: 'loading' | 'success' | 'error'
  ignoreAccents?: boolean
  error?: unknown
  pagination?: {
    nextCursor: MentionPageCursor | null
    hasMore: boolean
    isLoading: boolean
    error?: unknown
  }
}

export type MentionRenderSuggestion<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> = (
  suggestion: SuggestionDataItem<Extra>,
  query: string,
  highlightedDisplay: ReactNode,
  index: number,
  focused: boolean
) => ReactNode

export type MentionRenderEmpty = (query: string) => ReactNode

export type MentionRenderError = (query: string, error: unknown) => ReactNode

export type MentionRenderLoading = (query: string) => ReactNode

export type MentionSelectionState = 'inside' | 'boundary' | 'partial' | 'full'

interface MentionSourceProps<Extra extends Record<string, unknown>> {
  /**
   * Renders a suggestion in the list. Gets the item, the query, the item's display with the
   * match highlighted, its index, and whether it has the focus.
   */
  renderSuggestion?: MentionRenderSuggestion<Extra> | null
  /**
   * Renders the message for a query with no suggestions, in place of the default one.
   * `null` or `false` from it shows none. For display: a press on it closes the suggestions.
   */
  renderEmpty?: MentionRenderEmpty | null
  /**
   * Renders the message for a `data` function that throws or rejects, in place of the
   * default one. `null` or `false` from it shows none. For display: a press on it closes the
   * suggestions.
   */
  renderError?: MentionRenderError | null
  /**
   * Renders what shows while suggestions load, in place of the dots. `null` or `false` from
   * it shows nothing. Screen readers get the "Loading suggestions" message either way. Not
   * called for inline suggestions, which have no loading indicator. For display: a press on
   * it closes the suggestions.
   */
  renderLoading?: MentionRenderLoading | null
  /**
   * The suggestions: an array to search, or a function of the query that returns the items
   * that match, a page of them, or a promise of either. The function's second argument has
   * an `AbortSignal`, which fires when the query is out of date.
   */
  data: DataSource<Extra>
  /** Shows the loading indicator while it is true, for data you load yourself. */
  isLoading?: boolean
  /** Adds a space after a mention that is picked. */
  appendSpaceOnAdd?: boolean
  /** How long to wait after the last keystroke before calling a `data` function. */
  debounceMs?: number
  /** The most suggestions to list from an array result. A page sets its own size. */
  maxSuggestions?: number
  /** How the selection touches the mention this is rendered for. The input sets it. */
  selectionState?: MentionSelectionState
}

/**
 * The definition a `Mention` takes: a `MentionDefinition` that may leave parts out.
 * Without a `serializer`, the mention is stored as its trigger alone would store it: the
 * trigger, then `[display](id)`, and `@[display](id)` for a `RegExp` trigger. Two `Mention`s
 * of one input that would be stored alike that way throw. Without a `kind`, the kind is the
 * trigger. Saved text has no trigger to go by, so `MentionsText` and the parsing helpers
 * need both.
 */
type MentionChildDefinition = Partial<MentionDefinition>

/**
 * A string trigger has a definition of its own: its kind is the trigger, and it stores
 * `[display](id)` after it. A `RegExp` trigger has none, so it needs a `definition` with
 * a `kind`.
 */
type MentionTriggerProps =
  | {
      /**
       * What starts a mention: a string (`'@'` by default), or a RegExp that ends at the
       * caret, with the text to replace as group 1 and the query as group 2.
       */
      trigger?: string
      /**
       * How the mention is named and stored: its `kind`, `serializer` and
       * `displayTransform`. A string trigger can leave any of them out.
       */
      definition?: MentionChildDefinition
    }
  | {
      /**
       * What starts a mention: a string (`'@'` by default), or a RegExp that ends at the
       * caret, with the text to replace as group 1 and the query as group 2.
       */
      trigger?: MentionTrigger
      /**
       * How the mention is named and stored: its `kind`, `serializer` and
       * `displayTransform`. A RegExp trigger needs the `kind`.
       */
      definition: MentionChildDefinition & Pick<MentionDefinition, 'kind'>
    }

export type MentionComponentProps<Extra extends Record<string, unknown> = Record<string, unknown>> =
  MentionSourceProps<Extra> & MentionTriggerProps

/** A `Mention`'s props as the input reads them: any trigger, with or without a definition. */
interface MentionRuleProps<
  Extra extends Record<string, unknown>,
> extends MentionSourceProps<Extra> {
  definition?: MentionChildDefinition
  trigger?: MentionTrigger
}

export interface MentionQueryConfig {
  regex: RegExp
  ignoreAccents: boolean
}

export interface MentionSelection extends MentionOccurrence {
  readonly selection: MentionSelectionState
}
export interface MentionSelectionChangeEvent {
  readonly value: string
  readonly plainTextValue: string
  readonly idValue: string
  readonly mentions: readonly MentionOccurrence[]
}
/**
 * What a pick chose: a copy of the suggestion's own fields, with the display it was listed
 * under and without `highlights`, the ranges of the list's search match. What the suggestion
 * only inherits, such as a getter of its class, is not copied.
 */
export type MentionChoice<Extra extends Record<string, unknown>> = {
  readonly id: MentionIdentifier
  readonly display: string
} & Readonly<MentionItemFields<Extra>>

export interface MentionsInputChangeEvent<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> extends MentionSelectionChangeEvent {
  readonly cause:
    | { readonly type: 'input' | 'paste' | 'cut' | 'insert-text' }
    | {
        readonly type: 'pick'
        readonly choice: MentionChoice<Extra>
        readonly mention: MentionOccurrence
      }
  readonly removedAtomic: readonly MentionOccurrence[]
  readonly replaced: MentionRange
  readonly inserted: MentionRange
  readonly nativeEvent?: Event
  readonly previousValue: string
}

export type MentionsInputChangeHandler<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> = (change: MentionsInputChangeEvent<Extra>) => void

/** A pick that inserted nothing, as `onRejectedPick` receives it. */
export interface RejectedPick<Extra extends Record<string, unknown> = Record<string, unknown>> {
  /** The kind of the `Mention` that listed the suggestion. */
  readonly kind: string
  /** The suggestion that was picked, as `cause.choice` reports one that is inserted. */
  readonly choice: MentionChoice<Extra>
  /**
   * Why nothing was inserted. `'serializer'`: a serializer threw while inserting or parsing
   * the pick. `'id'` or `'display'`: that part reads back cut short to a non-empty prefix, as
   * an id that holds `)` (`a)b`) or a display that holds `](` (`a](b`) does in the default
   * format. `'markup'`: what the pick inserts doesn't read back as that mention on its own,
   * for another reason (including a leading delimiter such as `)b` or an unpaired `]`).
   * `'context'`: it does on its own, but not where it lands, as `#news` doesn't right before
   * `ice`.
   */
  readonly reason: 'serializer' | 'id' | 'display' | 'markup' | 'context'
  /** What the serializer threw, or a `TypeError` that names only the kind and the reason. */
  readonly error: unknown
}

export type MentionSelectionChangeHandler = (
  selection: MentionSelection[],
  context: MentionSelectionChangeEvent
) => void

// React's own handler types, which also take a handler written for a textarea or an input alone.
type InputEventHandler<Event extends SyntheticEvent<InputElement>> = React.EventHandler<Event>

export interface CaretCoordinates {
  top: number
  left: number
}

export type MentionsInputAnchorMode = 'caret' | 'left'

export interface SuggestionsPosition {
  position?: 'absolute' | 'fixed'
  left?: number
  right?: number
  top?: number
  width?: number
}

export interface InlineSuggestionPosition extends Pick<
  React.CSSProperties,
  'fontFamily' | 'fontSize' | 'letterSpacing' | 'lineHeight' | 'textTransform' | 'wordSpacing'
> {
  left: number
  top: number
}

export type InputComponentProps = React.ComponentPropsWithoutRef<'input'> &
  React.ComponentPropsWithoutRef<'textarea'>

export type InputComponent =
  | React.ComponentType<InputComponentProps>
  | React.ForwardRefExoticComponent<
      InputComponentProps & React.RefAttributes<HTMLInputElement | HTMLTextAreaElement>
    >

export interface MentionsInputHandle {
  /**
   * Inserts at the selection. A command that changes the text or selection takes focus, and a
   * read-only or disabled field ignores the call. During hydration, focus happens at once and
   * the command finishes after layout effects, even if the field was locked after the call.
   */
  insertText: (text: string) => void
}

type SuggestionsPortalHost = Element | Document | null

export interface MentionsInputProps<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> extends Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'children' | 'onChange' | 'value' | 'defaultValue' | 'style' | 'onBlur'
> {
  /** The accessible name of the suggestions list, for screen readers. */
  a11ySuggestionsListLabel?: string
  /**
   * Where the suggestions open: at the caret (`'caret'`, the default) or at the left edge of
   * the input (`'left'`).
   */
  anchorMode?: MentionsInputAnchorMode
  /**
   * Whether the suggestions open below the caret (the default) or above it. `'auto'` opens
   * them above when there is room there and not below.
   */
  suggestionsPlacement?: 'auto' | 'above' | 'below'
  /** Wraps the suggestions list: gets the list element and returns what to render for it. */
  customSuggestionsContainer?: (children: ReactElement) => ReactElement
  /** Disables the input: no editing and no suggestions. */
  disabled?: boolean
  /**
   * A component to render in place of the `textarea` or `input`. It must pass its props and
   * its ref on to one.
   */
  inputComponent?: InputComponent
  /** A ref to the `textarea` or `input` element. */
  inputRef?:
    | RefObject<InputElement | null>
    | ((el: HTMLInputElement | HTMLTextAreaElement | null) => void)
    | null
  /** Browser spell checking of the input. Left to the browser when not set. */
  spellCheck?: React.TextareaHTMLAttributes<HTMLTextAreaElement>['spellCheck']
  /** Called when the input loses focus. `onMentionBlur` also says why. */
  onBlur?: InputEventHandler<ReactFocusEvent<InputElement>>
  /** As `onBlur`, with whether focus left because a suggestion was clicked. */
  onMentionBlur?: (event: ReactFocusEvent<InputElement>, clickedSuggestion: boolean) => void
  /**
   * React's change event of the `textarea` or `input`, after `onMentionsChange`. Its
   * `target.value` is the text as shown; the markup value is in `onMentionsChange`.
   */
  onChange?: InputEventHandler<ChangeEvent<InputElement>>
  /**
   * Called once for each edit, with the proposed markup value and what changed. For a
   * controlled input, pass `change.value` back as `value` to accept the edit.
   */
  onMentionsChange?: MentionsInputChangeHandler<Extra>
  /**
   * Called when a picked suggestion can't be stored, so nothing is inserted and
   * `onMentionsChange` isn't called: with the suggestion, the kind of its `Mention`, the
   * reason and the error. With this prop set, the error no longer goes to `reportError`.
   */
  onRejectedPick?: (pick: RejectedPick<Extra>) => void
  /**
   * Called when the caret or selection touches one or more mentions, with those mentions and
   * the current value.
   */
  onMentionSelectionChange?: MentionSelectionChangeHandler
  /**
   * Called for a key press in the input. The keys that the open suggestions take do not
   * reach it: the arrows, Escape, Tab and Enter. Enter with Ctrl or Cmd held does, and picks
   * nothing.
   */
  onKeyDown?: InputEventHandler<KeyboardEvent<InputElement>>
  /** React's select event of the input: the caret or the selection changed. */
  onSelect?: InputEventHandler<SyntheticEvent<InputElement>>
  /** Makes the input read-only: its text can be selected, with no editing and no suggestions. */
  readOnly?: boolean
  /** Renders an `input` in place of the `textarea`. */
  singleLine?: boolean
  /**
   * Grows and shrinks the textarea to fit its text. Past a `max-height` of your own CSS the
   * textarea scrolls. Ignored with `singleLine`.
   */
  autoResize?: boolean
  /** Inline style of the root element. */
  style?: React.CSSProperties
  /** Class of the root element. */
  className?: string
  /** A class for each inner slot, such as the input, the highlighter and the suggestions. */
  classNames?: MentionsInputClassNames
  /**
   * Where the suggestions render. An element or document supplies the host, and a `null` prop
   * keeps them in the input's container. A function can return a host that mounts later. With no
   * host, including `null` or `undefined` from the function, the fallback is the input's document
   * body, or the input's container inside an open native modal dialog.
   */
  suggestionsPortalHost?: SuggestionsPortalHost | (() => SuggestionsPortalHost | undefined)
  /**
   * `'overlay'` (the default) lists the suggestions. `'inline'` shows the first one as a
   * hint after the caret.
   */
  suggestionsDisplay?: 'overlay' | 'inline'
  /**
   * What Enter, Tab or inline ArrowRight does when the suggestion it picks can't be stored:
   * the mention's serializer throws, or its markup doesn't read back as that mention where it
   * lands. The pick inserts nothing either way, and the error goes to `onRejectedPick`, or
   * to `reportError` when that prop isn't set.
   * `'consume'` (the default) ends the key there, as a successful pick does. `'native'` lets
   * the key do what it would with no list open, such as add a line break or submit the form,
   * and calls `onKeyDown`. A key pressed with Shift, Ctrl, Alt or Cmd always does that. The
   * list stays closed until the text or the caret changes.
   */
  rejectedPickKey?: 'consume' | 'native'
  /** Markup value for controlled usage; omit it (optionally with `defaultValue`) for uncontrolled usage */
  value?: string
  /** Initial markup value for uncontrolled usage; ignored when `value` is provided */
  defaultValue?: string
  /**
   * When set, a hidden input carrying the markup value is rendered so plain `<form>`
   * submissions and form actions receive the mentions markup under this field name.
   */
  name?: string
  /** One `Mention` for each kind of mention the input takes. */
  children:
    | ReactElement<MentionComponentProps<Extra>>
    | Array<ReactElement<MentionComponentProps<Extra>>>
}

export interface MentionsInputState {
  selectionStart: number | null
  selectionEnd: number | null
  suggestionsPosition: SuggestionsPosition
  inlineSuggestionPosition: InlineSuggestionPosition | null
  scrollFocusedIntoView?: boolean
  highlighterRecomputeVersion: number
  generatedId: string | null
}

/**
 * A slot's class: a string, or a function of the slot's state that returns the class for
 * that state.
 */
export type SlotClassName<State> = string | ((state: State) => string | undefined)

/**
 * The class for each slot of a `MentionsInput`. All fields are optional. The slots whose
 * look depends on their state also take a function of that state.
 */
export type MentionsInputClassNames = Partial<{
  /** The outer wrapper div that contains the highlighter, input, and inline suggestions */
  control: string
  /** The highlighter div that overlays the input to display mentions with custom styling */
  highlighter: string
  /** The span elements within the highlighter that render plain text substrings */
  highlighterSubstring: string
  /** The span element that marks the caret position in the highlighter for positioning inline suggestions */
  highlighterCaret: string
  /** The input or textarea element where the user types */
  input: SlotClassName<{ readonly singleLine: boolean }>
  /** The wrapper div for inline autocomplete suggestions (when suggestionsDisplay='inline') */
  inlineSuggestion: string
  /** The span that wraps the inline suggestion text content */
  inlineSuggestionText: string
  /** The hidden prefix span shown before the visible inline suggestion text (for screen readers) */
  inlineSuggestionPrefix: string
  /** The visible suffix span containing the remaining suggestion text after the user's input */
  inlineSuggestionSuffix: string
  /** The outer container div for the suggestions overlay (when suggestionsDisplay='overlay') */
  suggestions: string
  /**
   * Status content rendered when async results are empty or fail. `plainText` says whether
   * the content is a string or a number rather than an element of the app's own.
   */
  suggestionsStatus: SlotClassName<{
    readonly type: 'empty' | 'error'
    readonly plainText: boolean
  }>
  /** The ul element that contains the list of suggestion items */
  suggestionsList: string
  /** The li element for each individual suggestion item */
  suggestionItem: SlotClassName<{ readonly focused: boolean }>
  /** Additional class added after `suggestionItem` on the currently focused suggestion item */
  suggestionItemFocused: string
  /** The span that wraps the display text of a suggestion */
  suggestionDisplay: string
  /** The b element used to highlight matching text within a suggestion */
  suggestionHighlight: string
  /** The outer div wrapper for the loading indicator */
  loadingIndicator: string
  /** The inner div that contains the loading spinner animation elements */
  loadingSpinner: string
  /** The individual span elements that make up the loading spinner dots */
  loadingSpinnerElement: string
}>

export type MentionChildConfig<Extra extends Record<string, unknown> = Record<string, unknown>> =
  MentionRuleProps<Extra> & {
    displayTransform: DisplayTransform
    serializer: MentionSerializer
    /** Retained as optional for source-level compatibility; prepared configs always include query metadata. */
    query?: MentionQueryConfig
  }

export type PreparedMentionChildConfig<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> = MentionChildConfig<Extra> & {
  query: MentionQueryConfig
}

export type InputElement = HTMLInputElement | HTMLTextAreaElement

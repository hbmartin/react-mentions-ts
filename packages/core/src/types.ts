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

export type MentionTrigger = string | RegExp
export type MentionIdentifier = string | number

export interface MentionDefinition {
  readonly kind: string
  readonly serializer: MentionSerializer
  readonly displayTransform?: DisplayTransform
}

export interface MentionSerializerMatch {
  markup: string
  index: number
  id: string
  display?: string | null
}

export interface MentionInsertion {
  readonly markup: string
  readonly mention: { readonly start: number; readonly end: number }
  readonly expectedId: string
}
export interface MentionSerializer {
  /** Pure display before displayTransform for an inline pick. Defaults to the provider label. */
  preview?: (input: { id: MentionIdentifier; display: string }) => string
  canStart?: (value: string, index: number) => boolean
  insert: (input: { id: MentionIdentifier; display: string }) => MentionInsertion
  findAll: (value: string) => MentionSerializerMatch[]
}

export type MentionDataItem<Extra extends Record<string, unknown> = Record<string, unknown>> = {
  id: MentionIdentifier
  display?: string
  highlights?: { start: number; end: number }[]
} & Omit<Extra, 'id' | 'display' | 'highlights'>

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

export type SuggestionsMap<Extra extends Record<string, unknown> = Record<string, unknown>> =
  Record<
    number,
    {
      queryInfo: QueryInfo
      results: SuggestionDataItem<Extra>[]
    }
  >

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

export type DisplayTransform = (id: MentionIdentifier, display?: string | null) => string

export type MentionSelectionState = 'inside' | 'boundary' | 'partial' | 'full'

interface MentionSourceProps<Extra extends Record<string, unknown>> {
  renderSuggestion?: MentionRenderSuggestion<Extra> | null
  renderEmpty?: MentionRenderEmpty | null
  renderError?: MentionRenderError | null
  data: DataSource<Extra>
  isLoading?: boolean
  appendSpaceOnAdd?: boolean
  debounceMs?: number
  maxSuggestions?: number
  selectionState?: MentionSelectionState
}

/**
 * The definition a `Mention` takes: a `MentionDefinition` that may leave its `serializer`
 * out. The mention is then stored as its trigger alone would store it: the trigger, then
 * `[display](id)`, and `@[display](id)` for a `RegExp` trigger. Two `Mention`s of one input
 * that would be stored alike that way throw. Saved text has no trigger to go by, so
 * `MentionsText` and the parsing helpers need the serializer.
 */
type MentionChildDefinition = Omit<MentionDefinition, 'serializer'> & {
  readonly serializer?: MentionSerializer
}

/**
 * A string trigger has a definition of its own: its kind is the trigger, and it stores
 * `[display](id)` after it. A `RegExp` trigger has none, so it needs a `definition`.
 */
type MentionTriggerProps =
  | { trigger?: string; definition?: MentionChildDefinition }
  | { trigger?: MentionTrigger; definition: MentionChildDefinition }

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

export interface MentionRange {
  readonly start: number
  readonly end: number
}
export interface MentionOccurrence {
  readonly id: string
  readonly display: string
  readonly kind: string
  readonly editing: 'atomic' | 'text'
  readonly stored: MentionRange
  readonly plain: MentionRange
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
 * only inherits, such as a getter of its class, is not copied. Its other fields are typed
 * as `MentionDataItem` requires them of the data, and no more strictly: an item declared as
 * an `interface` that extends `Record<string, unknown>` keeps no named field there, so they
 * are `unknown` here too. A type alias keeps them.
 */
export type MentionChoice<Extra extends Record<string, unknown>> = {
  readonly id: MentionIdentifier
  readonly display: string
} & Readonly<Omit<Extra, 'id' | 'display' | 'highlights'>>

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

export type MentionSelectionChangeHandler<
  _Extra extends Record<string, unknown> = Record<string, unknown>,
> = (selection: MentionSelection[], context: MentionSelectionChangeEvent) => void

export type MentionsInputKeyDownHandler = (
  event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
) => void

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
  insertText: (text: string) => void
}

export interface MentionsInputProps<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> extends Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'children' | 'onChange' | 'value' | 'defaultValue' | 'style' | 'onBlur'
> {
  a11ySuggestionsListLabel?: string
  anchorMode?: MentionsInputAnchorMode
  suggestionsPlacement?: 'auto' | 'above' | 'below'
  customSuggestionsContainer?: (children: ReactElement) => ReactElement
  disabled?: boolean
  inputComponent?: InputComponent
  inputRef?:
    | RefObject<InputElement | null>
    | ((el: HTMLInputElement | HTMLTextAreaElement | null) => void)
    | null
  spellCheck?: boolean
  onBlur?: (event: ReactFocusEvent<InputElement>) => void
  onMentionBlur?: (event: ReactFocusEvent<InputElement>, clickedSuggestion: boolean) => void
  onChange?: (event: ChangeEvent<InputElement>) => void
  onMentionsChange?: MentionsInputChangeHandler<Extra>
  onMentionSelectionChange?: MentionSelectionChangeHandler<Extra>
  onKeyDown?: MentionsInputKeyDownHandler
  onSelect?: (event: SyntheticEvent<InputElement>) => void
  readOnly?: boolean
  singleLine?: boolean
  autoResize?: boolean
  style?: React.CSSProperties
  className?: string
  classNames?: MentionsInputClassNames
  suggestionsPortalHost?: Element | Document | null
  suggestionsDisplay?: 'overlay' | 'inline'
  /**
   * What Enter, Tab or inline ArrowRight does when the suggestion it picks can't be stored:
   * the mention's serializer throws, or its markup doesn't read back as that mention where it
   * lands. The pick inserts nothing either way, and the error goes to `reportError`.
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
  children:
    | ReactElement<MentionComponentProps<Extra>>
    | Array<ReactElement<MentionComponentProps<Extra>>>
}

export interface MentionsInputState<
  _Extra extends Record<string, unknown> = Record<string, unknown>,
> {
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

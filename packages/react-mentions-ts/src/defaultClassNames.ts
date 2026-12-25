import type { MentionsInputClassNames, SlotClassName } from 'react-mentions-ts-core'
import type { ClassMerger } from './classMerger'

/**
 * Default classes: the Tailwind utility classes this package puts on each slot. Each is
 * written out in full, so Tailwind finds it when it scans this package's build.
 *
 * The styles the input needs to work at all are not here: the core applies those inline.
 * These set the look, the input's box model (width, height, margin, box-sizing, overflow,
 * resize) and its font.
 *
 * Every colour is an `rm-*` theme colour, which `styles/tailwind.css` defines: a `--rm-*`
 * theme variable, else the app's theme colour of that name, else a neutral colour.
 */

export const rootClassName = 'overflow-y-visible'
export const mentionClassName = 'rounded-md bg-rm-primary/20'
// Keeps the value's line breaks; a class that sets white-space wins over it with a class merger.
export const mentionsTextClassName = 'whitespace-pre-wrap'

const inputClassName =
  'w-full m-0 box-border text-inherit transition placeholder:text-rm-muted-foreground [font-family:inherit] [font-size:inherit] [letter-spacing:inherit]'
const multiLineInputClassName = 'h-full overflow-hidden resize-none'

const suggestionItemClassName =
  'cursor-pointer select-none text-sm text-rm-muted-foreground transition-colors hover:bg-rm-muted data-[focused=true]:bg-rm-primary/10 data-[focused=true]:text-rm-primary'

// Only for status content that is plain text: an element of the app's own brings its own look.
const statusClassName = 'px-4 py-2.5 text-left text-sm leading-relaxed'
const statusTypeClassNames = {
  empty: 'text-rm-muted-foreground',
  error: 'text-rm-destructive',
}

type StatefulSlot = 'input' | 'suggestionItem' | 'suggestionItemFocused' | 'suggestionsStatus'
type StaticSlot = Exclude<keyof MentionsInputClassNames, StatefulSlot>

// Every slot whose class is the same in every state, including those with no default class.
const staticClassNames: Record<StaticSlot, string | undefined> = {
  // The input and inline suggestion inherit this text colour, so one an app sets here reaches both.
  control: 'border border-rm-border bg-rm-card text-rm-foreground',
  highlighter: undefined,
  highlighterSubstring: undefined,
  highlighterCaret: undefined,
  inlineSuggestion: 'opacity-80',
  inlineSuggestionText: 'items-baseline text-rm-muted-foreground',
  inlineSuggestionPrefix: undefined,
  inlineSuggestionSuffix: undefined,
  suggestions:
    'z-[100] box-border w-full min-w-[16rem] border border-rm-border bg-rm-popover text-rm-popover-foreground backdrop-blur supports-[backdrop-filter]:bg-rm-popover/95',
  suggestionsList:
    'm-0 max-h-64 list-none divide-y divide-rm-border overflow-y-auto scroll-py-1 p-0 focus:outline-none',
  suggestionDisplay: 'inline-block',
  suggestionHighlight: 'font-semibold text-rm-primary',
  loadingIndicator: 'flex justify-center py-4',
  loadingSpinner:
    'flex items-center gap-2 text-rm-primary appearance-none border-0 bg-transparent p-0',
  loadingSpinnerElement:
    'inline-block h-1.5 w-1.5 animate-bounce motion-reduce:animate-none rounded-full bg-current',
}
const staticSlots = Object.keys(staticClassNames) as StaticSlot[]

const resolve = <State>(
  className: SlotClassName<State> | undefined,
  state: State
): string | undefined => (typeof className === 'function' ? className(state) : className)

// An app without type checking can pass anything, such as null or false.
const stringOrUndefined = (className: unknown): string | undefined =>
  typeof className === 'string' ? className : undefined

/**
 * The class for each slot: its default classes and the app's, combined by the class merger.
 * A slot left with no class gets `undefined`, so it renders no empty `class` attribute.
 * The merger gets an empty string as it is: to a merger of the app's own, it can mean no
 * classes at all, where `undefined` means none were passed.
 */
export const mergeSlotClassNames = (
  merge: ClassMerger,
  ...classNames: Array<string | undefined>
): string | undefined => {
  const strings = classNames.map((value) => stringOrUndefined(value))
  if (!strings.some(Boolean)) {
    return undefined
  }
  const merged = stringOrUndefined(merge(...strings))
  return merged === '' ? undefined : merged
}

/**
 * The `classNames` to give the core: for each slot, its default classes merged with the
 * app's. The slots whose default depends on their state are functions of that state, so the
 * class merger sees exactly the classes that apply.
 */
export const buildClassNames = (
  merge: ClassMerger,
  app?: MentionsInputClassNames
): MentionsInputClassNames => {
  const slots = app ?? {}
  const classNames: MentionsInputClassNames = {
    input: (state) =>
      mergeSlotClassNames(
        merge,
        inputClassName,
        state.singleLine ? undefined : multiLineInputClassName,
        resolve(slots.input, state)
      ),
    // The focused class is merged here, so it can win over a conflicting item class.
    suggestionItem: (state) =>
      mergeSlotClassNames(
        merge,
        suggestionItemClassName,
        resolve(slots.suggestionItem, state),
        state.focused ? slots.suggestionItemFocused : undefined
      ),
    suggestionsStatus: (state) =>
      mergeSlotClassNames(
        merge,
        state.plainText ? statusClassName : undefined,
        state.plainText ? statusTypeClassNames[state.type] : undefined,
        resolve(slots.suggestionsStatus, state)
      ),
  }

  for (const slot of staticSlots) {
    classNames[slot] = mergeSlotClassNames(merge, staticClassNames[slot], slots[slot])
  }

  return classNames
}

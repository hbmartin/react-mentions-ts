---
title: Configuration
description: Every MentionsInput and Mention prop, the change payloads, the imperative API, and async data loading.
---

## MentionsInput props

| Prop name                  | Type                                                      | Default value    | Description                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| value                      | string                                                    | `''`             | The value containing markup for mentions (omit for uncontrolled usage)                                                                                                                                                                                                                                                                        |
| defaultValue               | string                                                    | `''`             | Initial markup value for uncontrolled usage; ignored when `value` is provided                                                                                                                                                                                                                                                                 |
| name                       | string                                                    | `undefined`      | Renders a hidden input with this name carrying the markup value, for native `<form>` submissions and form actions                                                                                                                                                                                                                             |
| onMentionsChange           | function (change: MentionsInputChangeEvent)               | `undefined`      | Synchronous markup proposal for one edit.                                                                                                                                                                                                                                                                                                     |
| onMentionSelectionChange   | function (selection, context)                             | `undefined`      | Called whenever the caret or selection overlaps one or more mentions; receives an ordered array of `MentionSelection` entries and a metadata context containing the current value, plain text, and mention identifiers                                                                                                                        |
| onChange                   | function (event)                                          | `undefined`      | React's change event of the underlying input, after `onMentionsChange`. Its `target.value` is the text as shown; the markup value is in `onMentionsChange`                                                                                                                                                                                    |
| onKeyDown                  | function (event)                                          | empty function   | A callback that is invoked when the user presses a key in the mentions input. The keys that the open suggestions take do not reach it: the arrows, Escape, Tab and Enter. Enter with Ctrl or ⌘ held does reach it, and picks nothing, so an app can send or save with it                                                                      |
| onSelect                   | function (event)                                          | empty function   | A callback that is invoked when the user selects a portion of the text in the input                                                                                                                                                                                                                                                           |
| onBlur                     | function (event)                                          | `undefined`      | A callback that is invoked when the input loses focus                                                                                                                                                                                                                                                                                         |
| onMentionBlur              | function (event, clickedSuggestion)                       | `undefined`      | As `onBlur`, with an extra `clickedSuggestion` flag when focus left via the suggestions list                                                                                                                                                                                                                                                  |
| singleLine                 | boolean                                                   | `false`          | Renders a single line text input instead of a textarea, if set to `true`                                                                                                                                                                                                                                                                      |
| autoResize                 | boolean                                                   | `false`          | When `true`, resizes the textarea to fit its text after each input change (ignored when `singleLine` is `true`). Past a `max-height` of your CSS the textarea scrolls. When `false`, the textarea's `height` and `overflow-y` are left to you                                                                                                 |
| disabled                   | boolean                                                   | `false`          | Disables the input: no editing and no suggestions                                                                                                                                                                                                                                                                                             |
| readOnly                   | boolean                                                   | `false`          | Makes the input read-only: its text can be selected, with no editing and no suggestions                                                                                                                                                                                                                                                       |
| anchorMode                 | `'caret' \| 'left'`                                       | `'caret'`        | Controls whether the overlay follows the caret (`'caret'`) or pins to the control's leading edge (`'left'`)                                                                                                                                                                                                                                   |
| suggestionsPortalHost      | Element, Document, `null`, or a function that returns one | `undefined`      | Where suggestions render. Pass an element, a document, or a function that can supply a host after mount. A `null` prop keeps suggestions in the input's container. With no host, including a callback returning `null` or `undefined`, suggestions use the input document's body or stay in the container inside an open native modal dialog. |
| inputRef                   | React ref                                                 | undefined        | Accepts a React ref to forward to the underlying input element                                                                                                                                                                                                                                                                                |
| suggestionsPlacement       | `'auto' \| 'above' \| 'below'`                            | `'below'`        | Controls where the suggestion list renders relative to the caret (`'auto'` flips when space is limited)                                                                                                                                                                                                                                       |
| a11ySuggestionsListLabel   | string                                                    | `''`             | This label would be exposed to screen readers when suggestion popup appears                                                                                                                                                                                                                                                                   |
| customSuggestionsContainer | function(children)                                        | empty function   | Allows customizing the container of the suggestions                                                                                                                                                                                                                                                                                           |
| inputComponent             | React component                                           | undefined        | Allows the use of a custom input component                                                                                                                                                                                                                                                                                                    |
| suggestionsDisplay         | `'overlay' \| 'inline'`                                   | `'overlay'`      | Choose between the traditional suggestions overlay and inline autocomplete hints                                                                                                                                                                                                                                                              |
| rejectedPickKey            | `'consume' \| 'native'`                                   | `'consume'`      | What Enter, Tab or inline ArrowRight does when its pick can't be stored. `'native'`, or a modifier key held, lets the key act as with no list open. The list stays closed until the text or caret changes                                                                                                                                     |
| onRejectedPick             | function (pick: RejectedPick)                             | `undefined`      | Called when a pick inserts nothing because it can't be stored, with `{ kind, choice, reason, error }`. With it set, the error does not go to `reportError`. See [Picks that can't be stored](../advanced/#picks-that-cant-be-stored)                                                                                                          |
| spellCheck                 | boolean                                                   | the browser's    | Controls browser spell checking on the underlying input. Not set by default, so the browser decides; pass `false` to turn it off                                                                                                                                                                                                              |
| className                  | string                                                    | `undefined`      | Class of the root element                                                                                                                                                                                                                                                                                                                     |
| classNames                 | `MentionsInputClassNames`                                 | `undefined`      | A class for each inner slot, such as the input, the highlighter and the suggestions; see [Styling](../styling/#css-class-names)                                                                                                                                                                                                               |
| style                      | `CSSProperties`                                           | `undefined`      | Inline style of the root element                                                                                                                                                                                                                                                                                                              |
| mergeClassNames            | `ClassMerger`                                             | `joinClassNames` | Combines each slot's default classes with the classes you pass (for this input and its `Mention`s); pass `twMerge` from `tailwind-merge` so conflicting overrides win (`react-mentions-ts` only)                                                                                                                                              |

An explicit host inside the modal can escape clipping by the input's container. If the preferred host mounts later, pass `() => preferredHost.current ?? dialogRef.current` with a ref to the containing dialog.

Any other prop, such as `placeholder`, `rows`, `maxLength` or `aria-label`, goes to the `textarea` or `input`, so the props of a `<textarea>` can be spread onto `MentionsInput`, apart from `value`, `defaultValue` and `children`, which are the markup value and the `Mention`s here.

### onMentionsChange payload

Edits normally call `onMentionsChange` synchronously once. During hydration, early typing is reported after layout effects. During that commit, an `insertText` command that changes the text or selection takes focus at once. Each input finishes its commands in call order after reporting the early typing. Calls made while the field is locked are ignored. A later lock still allows an accepted command to finish. Accept a controlled edit by returning `change.value` on the next render. If you return another value instead, such as an upper-cased or trimmed one, the caret stays beside the same text: before what followed it, or else after what preceded it, in any letter case. When neither is there any more, or when you keep the old value, the browser places the caret, usually at the end. In development the input warns once when a changed value moves it. Perform durable side effects only for accepted changes. The native `onChange` still receives React’s input event.

- `value` and `previousValue` are the proposed and previous markup strings. `plainTextValue` uses the display labels and `idValue` uses decoded IDs.
- `cause.type` is `input`, `paste`, `cut`, `insert-text` or `pick`. On a pick, `cause.choice` is a copy of the item your data supplied: its `id`, the `display` it was listed under, and its other fields, typed by `MentionsInputChangeEvent<Extra>`. It leaves out `highlights`, and what the item only inherits, such as a getter of its class. `cause.mention` is the decoded occurrence in the new value. `nativeEvent` is present when available.
- `replaced` indexes the old markup and `inserted` indexes the new markup, including appended space. Ranges are half-open UTF-16 offsets.
- `mentions` lists all new occurrences. Each has a `kind`, string `id`, `display`, `editing` mode (`atomic` or `text`), and `stored` and `plain` ranges. `removedAtomic` lists removed atomic occurrences in the old value.

### onMentionSelectionChange payload

`onMentionSelectionChange(selection, context)` reports the selected occurrences, each with a `selection` field of `inside`, `boundary`, `partial` or `full`. Use `selection.map(item => item.id)` for the selected IDs. The context contains `value`, `plainTextValue`, `idValue` and all `mentions` in the current value.

### Imperative API

Attach a ref to `MentionsInput` when you need to programmatically insert text at the current caret position or replace the current selection:

```tsx
import { useRef, useState } from 'react'
import { Mention, MentionsInput, type MentionsInputHandle } from 'react-mentions-ts'

function ImperativeApiExample() {
  const mentionsRef = useRef<MentionsInputHandle>(null)
  const [value, setValue] = useState('')

  return (
    <>
      <button type="button" onClick={() => mentionsRef.current?.insertText('anything')}>
        Insert text
      </button>

      <MentionsInput
        ref={mentionsRef}
        value={value}
        onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
      >
        <Mention trigger="@" data={users} />
      </MentionsInput>
    </>
  )
}
```

## Mention props

Each data source is configured using a `Mention` component, which has the following props:

| Prop name        | Type                                                          | Default value                         | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trigger          | RegExp or string                                              | `'@'`                                 | Defines the char sequence upon which to trigger querying the data source                                                                                                                                                                                                                                                                                                                                                                                                              |
| data             | array or function `(query, { signal, cursor, reason })`       | `null`                                | An array of mentionable entries, or a filtering function that returns matching entries or a cursor page. Async providers receive an `AbortSignal` so stale requests can be cancelled safely                                                                                                                                                                                                                                                                                           |
| renderSuggestion | function (entry, search, highlightedDisplay, index, focused)  | `null`                                | Allows customizing how mention suggestions are rendered (optional)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| renderEmpty      | function `(query) => ReactNode`                               | `null`                                | Renders custom empty-state content when a query completes without any suggestions                                                                                                                                                                                                                                                                                                                                                                                                     |
| renderError      | function `(query, error) => ReactNode`                        | `null`                                | Renders custom error-state content when an async data provider rejects                                                                                                                                                                                                                                                                                                                                                                                                                |
| renderLoading    | function `(query) => ReactNode`                               | `null`                                | Renders what shows while suggestions load, in place of the dots. `null` or `false` from it shows nothing. Screen readers get the "Loading suggestions" message either way                                                                                                                                                                                                                                                                                                             |
| isLoading        | boolean                                                       | `false`                               | Shows the loading indicator while it is `true`, for data you load yourself and pass as an array                                                                                                                                                                                                                                                                                                                                                                                       |
| definition       | `MentionDefinition`, with its fields optional                 | Derived from a unique literal trigger | Supplies `kind`, `serializer` and `displayTransform`. A string trigger can leave any of them out: without a `kind`, the kind is the trigger, and without a serializer the mention is stored as its trigger alone stores it. Two `Mention`s of one input that would be stored alike that way, such as two regex triggers, throw, so give one a serializer. A regex trigger needs a definition with a `kind`, and so do shared formats; TypeScript reports a regex trigger without one. |
| appendSpaceOnAdd | boolean                                                       | `false`                               | Append a space when a suggestion has been added (optional)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| debounceMs       | number                                                        | `0`                                   | Debounces async provider calls to reduce network chatter while typing                                                                                                                                                                                                                                                                                                                                                                                                                 |
| maxSuggestions   | number                                                        | unlimited                             | Caps the number of suggestions rendered from array results. Cursor page results own their page size and are not capped                                                                                                                                                                                                                                                                                                                                                                |
| className        | string or function `({ id, display }) => string \| undefined` | `undefined`                           | Class of each mention this `Mention` draws in the input. A function gets the mention's id and display, so it can style only some of them, such as the ids your app knows                                                                                                                                                                                                                                                                                                              |
| style            | `CSSProperties`                                               | `undefined`                           | Inline style of each mention this `Mention` draws in the input                                                                                                                                                                                                                                                                                                                                                                                                                        |

:::note
Pair each regex trigger with a definition. End the match at the caret. Group 1 spans the text to replace and group 2 captures the search query. The editor strips global and sticky flags.
:::

:::tip
Want to allow spaces (or other advanced patterns) after a trigger? Pass a custom `RegExp` — for example `trigger={makeTriggerRegex('@', { allowSpaceInQuery: true })}` — instead of relying on a boolean flag. The [`makeTriggerRegex`](../advanced/#maketriggerregex) utility handles the regex construction for you.
:::

## Async data loading

If a function is passed as the `data` prop, it receives the current search query plus a `MentionSearchContext` containing an `AbortSignal`, and should return a promise that resolves with the list of suggestions. When the user keeps typing, the previous request is aborted and its results are ignored automatically.

```tsx
import type { MentionSearchContext } from 'react-mentions-ts'

type User = { id: string; display: string }

const fetchUsers = async (query: string, { signal }: MentionSearchContext): Promise<User[]> => {
  const response = await fetch(`/api/users?search=${query}`, { signal })
  return response.json()
}

;<Mention trigger="@" data={fetchUsers} debounceMs={150} maxSuggestions={8} />
```

### Loading indicator

While a request is pending, the suggestions show five dots, and screen readers are told "Loading suggestions". `renderLoading` replaces the dots; return `null` from it to show nothing. The message for screen readers stays either way. Inline suggestions have no loading indicator, and `renderLoading` is not called for them. Screen readers are told "Loading suggestions" there too, unless a completion is showing, which is read instead. To show the indicator for data you load yourself and pass as an array, set `isLoading`.

```tsx
<MentionsInput value={value} onMentionsChange={({ value: nextValue }) => setValue(nextValue)}>
  <Mention trigger="@" data={fetchUsers} renderLoading={() => <Spinner />} />
  <Mention trigger="#" data={fetchTags} renderLoading={() => null} />
</MentionsInput>
```

What `renderLoading`, `renderEmpty` and `renderError` return is for display. A press on it moves focus out of the input, which closes the suggestions, so a button there does not get its click.

### Cursor pagination

Async providers can also return cursor pages. The first request receives `reason: 'query'` and `cursor: null`. When the overlay list scrolls near the bottom, the provider is called again with `reason: 'page'` and the previous `nextCursor`; returned `items` are appended to the active suggestions. `null` or `undefined` `nextCursor`, or `hasMore: false`, stops pagination. Providers should avoid duplicate ids within the same query.

```tsx
type UserPage = {
  items: User[]
  nextCursor?: string | null
}

const fetchUsersPage = async (
  query: string,
  { cursor, signal }: MentionSearchContext
): Promise<UserPage> => {
  const params = new URLSearchParams({ search: query })
  if (typeof cursor === 'string') {
    params.set('cursor', cursor)
  }

  const response = await fetch(`/api/users?${params.toString()}`, { signal })
  return response.json()
}

;<Mention trigger="@" data={fetchUsersPage} debounceMs={150} />
```

Redux-Saga and similar async layers can bridge pagination by returning a promise from `data` and resolving it from the saga:

```tsx
const data = (query: string, { cursor, signal }: MentionSearchContext) =>
  new Promise<UserPage>((resolve, reject) => {
    dispatch(fetchMentionPage({ query, cursor, signal, resolve, reject }))
  })
```

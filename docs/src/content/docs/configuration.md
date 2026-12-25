---
title: Configuration
description: Every MentionsInput and Mention prop, the change payloads, the imperative API, and async data loading.
---

## MentionsInput props

| Prop name                  | Type                                        | Default value    | Description                                                                                                                                                                                                            |
| -------------------------- | ------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| value                      | string                                      | `''`             | The value containing markup for mentions (omit for uncontrolled usage)                                                                                                                                                 |
| defaultValue               | string                                      | `''`             | Initial markup value for uncontrolled usage; ignored when `value` is provided                                                                                                                                          |
| name                       | string                                      | `undefined`      | Renders a hidden input with this name carrying the markup value, for native `<form>` submissions and form actions                                                                                                      |
| onMentionsChange           | function (change: MentionsInputChangeEvent) | `undefined`      | Synchronous markup proposal for one edit.                                                                                                                                                                              |
| onMentionSelectionChange   | function (selection, context)               | `undefined`      | Called whenever the caret or selection overlaps one or more mentions; receives an ordered array of `MentionSelection` entries and a metadata context containing the current value, plain text, and mention identifiers |
| onKeyDown                  | function (event)                            | empty function   | A callback that is invoked when the user presses a key in the mentions input                                                                                                                                           |
| singleLine                 | boolean                                     | `false`          | Renders a single line text input instead of a textarea, if set to `true`                                                                                                                                               |
| autoResize                 | boolean                                     | `false`          | When `true`, resizes the textarea to match its scroll height after each input change (ignored when `singleLine` is `true`)                                                                                             |
| anchorMode                 | `'caret' \| 'left'`                         | `'caret'`        | Controls whether the overlay follows the caret (`'caret'`) or pins to the control's leading edge (`'left'`)                                                                                                            |
| onMentionBlur              | function (event, clickedSuggestion)         | `undefined`      | Receives an extra `clickedSuggestion` flag when focus left via the suggestions list                                                                                                                                    |
| suggestionsPortalHost      | DOM Element                                 | undefined        | Render suggestions into the DOM in the supplied host element.                                                                                                                                                          |
| inputRef                   | React ref                                   | undefined        | Accepts a React ref to forward to the underlying input element                                                                                                                                                         |
| suggestionsPlacement       | `'auto' \| 'above' \| 'below'`              | `'below'`        | Controls where the suggestion list renders relative to the caret (`'auto'` flips when space is limited)                                                                                                                |
| a11ySuggestionsListLabel   | string                                      | `''`             | This label would be exposed to screen readers when suggestion popup appears                                                                                                                                            |
| customSuggestionsContainer | function(children)                          | empty function   | Allows customizing the container of the suggestions                                                                                                                                                                    |
| inputComponent             | React component                             | undefined        | Allows the use of a custom input component                                                                                                                                                                             |
| suggestionsDisplay         | `'overlay' \| 'inline'`                     | `'overlay'`      | Choose between the traditional suggestions overlay and inline autocomplete hints                                                                                                                                       |
| rejectedPickKey            | `'consume' \| 'native'`                     | `'consume'`      | What Enter, Tab or inline ArrowRight does when its pick can't be stored. `'native'`, or a modifier key held, lets the key act as with no list open. The list stays closed until the text or caret changes              |
| spellCheck                 | boolean                                     | `false`          | Controls browser spell checking on the underlying input (disabled by default)                                                                                                                                          |
| onSelect                   | function (event)                            | empty function   | A callback that is invoked when the user selects a portion of the text in the input                                                                                                                                    |
| mergeClassNames            | `ClassMerger`                               | `joinClassNames` | Combines each slot's default classes with the classes you pass (for this input and its `Mention`s); pass `twMerge` from `tailwind-merge` so conflicting overrides win (`react-mentions-ts` only)                       |

### onMentionsChange payload

Each proposed edit calls `onMentionsChange` synchronously once. Accept a controlled edit by returning `change.value` on the next render. Retaining or transforming the old value discards the proposed caret: with a transformed value it stays where the browser puts it, usually at the end, and in development the input warns once when that moves it. Perform durable side effects only for accepted changes. The native `onChange` still receives React’s input event.

- `value` and `previousValue` are the proposed and previous markup strings. `plainTextValue` uses the display labels and `idValue` uses decoded IDs.
- `cause.type` is `input`, `paste`, `cut`, `insert-text` or `pick`. On a pick, `cause.choice` is a copy of the item your data supplied: its `id`, the `display` it was listed under, and its other fields, typed by `MentionsInputChangeEvent<Extra>`. It leaves out `highlights`, and what the item only inherits, such as a getter of its class. Declare the item as a type alias, such as `type Person = { team: string }`, for typed fields: an `interface` that extends `Record<string, unknown>` gives `unknown` ones, as it does for `data`. `cause.mention` is the decoded occurrence in the new value. `nativeEvent` is present when available.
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

| Prop name        | Type                                                         | Default value                         | Description                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trigger          | RegExp or string                                             | `'@'`                                 | Defines the char sequence upon which to trigger querying the data source                                                                                                                                                                                                                                                                                                   |
| data             | array or function `(query, { signal, cursor, reason })`      | `null`                                | An array of mentionable entries, or a filtering function that returns matching entries or a cursor page. Async providers receive an `AbortSignal` so stale requests can be cancelled safely                                                                                                                                                                                |
| renderSuggestion | function (entry, search, highlightedDisplay, index, focused) | `null`                                | Allows customizing how mention suggestions are rendered (optional)                                                                                                                                                                                                                                                                                                         |
| renderEmpty      | function `(query) => ReactNode`                              | `null`                                | Renders custom empty-state content when a query completes without any suggestions                                                                                                                                                                                                                                                                                          |
| renderError      | function `(query, error) => ReactNode`                       | `null`                                | Renders custom error-state content when an async data provider rejects                                                                                                                                                                                                                                                                                                     |
| definition       | `MentionDefinition`, with `serializer` optional              | Derived from a unique literal trigger | Supplies `kind` and optional `serializer` and `displayTransform`. Without a serializer the mention is stored as its trigger alone stores it; two `Mention`s of one input that would be stored alike that way, such as two regex triggers, throw, so give one a serializer. Required for regex triggers and shared formats; TypeScript reports a regex trigger without one. |
| appendSpaceOnAdd | boolean                                                      | `false`                               | Append a space when a suggestion has been added (optional)                                                                                                                                                                                                                                                                                                                 |
| debounceMs       | number                                                       | `0`                                   | Debounces async provider calls to reduce network chatter while typing                                                                                                                                                                                                                                                                                                      |
| maxSuggestions   | number                                                       | unlimited                             | Caps the number of suggestions rendered from array results. Cursor page results own their page size and are not capped                                                                                                                                                                                                                                                     |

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

# React Mentions TS

[![NPM Version](https://img.shields.io/npm/v/react-mentions-ts?label=styled&labelColor=%2362BAF3&color=%23222222)](https://www.npmjs.com/package/react-mentions-ts)
[![NPM Version](https://img.shields.io/npm/v/react-mentions-ts-core?label=core&labelColor=%23777777&color=%23222222)](https://www.npmjs.com/package/react-mentions-ts-core)
[![Coverage Status](https://coveralls.io/repos/github/hbmartin/react-mentions-ts/badge.svg?branch=master)](https://coveralls.io/github/hbmartin/react-mentions-ts?branch=master)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-blue?logo=react)](https://reactjs.org/)
[![Context7](https://img.shields.io/badge/[]-Context7-059669)](https://context7.com/hbmartin/react-mentions-ts)

A React component that enables Facebook/Twitter-style @mentions and tagging in textarea inputs with full TypeScript support.

### [Try out the live demos now!](https://hbmartin.github.io/react-mentions-ts/) · [Read the docs](https://hbmartin.github.io/react-mentions-ts/docs/)

## Table of Contents

- [Features](#features)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [How It Works](#how-it-works)
- [Configuration](#configuration)
  - [MentionsInput Props](#mentionsinput-props)
  - [Mention Props](#mention-props)
  - [Async Data Loading](#async-data-loading)
- [More Examples](#more-examples)
- [Advanced Usage](#advanced-usage)
- [Package & Tree Shaking](#package--tree-shaking)
- [Styling](#styling)
- [Accessibility](#accessibility)
- [Testing](#testing)
- [FAQ & Gotchas](#faq--gotchas)
- [Upgrading to v7](#upgrading-to-v7)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgments](#acknowledgments)

## Features

- **Flexible Triggers** — any character, string, or custom `RegExp` (`@`, `#`, `:`, or your own)
- **Async Data Loading** — real-time filtering with debouncing, `AbortSignal` cancellation, and cursor pagination
- **Caret Aware** — detect when the caret overlaps mentions and style them via `data-mention-selection`
- **Inline Autocomplete** — ghost-text hints accepted with Tab, Enter, or arrow keys
- **Tailwind v4 Ready** — default Tailwind CSS v4 classes on every part, or no classes at all with [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md)
- **TypeScript First** — written in TypeScript with complete type definitions
- **Clipboard Fidelity** — copy/cut/paste preserves mentions via `text/react-mentions` and `text/html` clipboard payloads, even across apps
- **Accessible** — built with ARIA labels and keyboard navigation
- **SSR Compatible** — works with Next.js and other SSR frameworks
- **Mobile Friendly** — touch-optimized for mobile devices

## Installation

> **These docs describe the v7 beta**, which is on npm under the `next` tag. For stable 6.0.0, install `react-mentions-ts` without a tag and follow [its README](https://github.com/hbmartin/react-mentions-ts/blob/6.0.0/README.md).

```bash
# npm
npm install react-mentions-ts@next --save

# yarn
yarn add react-mentions-ts@next

# pnpm
pnpm add react-mentions-ts@next
```

### Peer dependencies

The peer dependencies are `react` and `react-dom`, both React 19. `react` must be 19.0.3 or later in 19.0, 19.1.4 or later in 19.1, or 19.2.3 or later: `>=19.0.3 <19.1.0 || >=19.1.4 <19.2.0 || >=19.2.3`. `react-dom` is `>=19.0.0`, and should be the same version as `react`.

The `react` range leaves out the releases published before React's security fixes of December 2025 for React Server Components were complete: 19.0.0 to 19.0.2, 19.1.0 to 19.1.3 and 19.2.0 to 19.2.2. The package has asked for a fixed release since 5.4.8, so that an app is told when it is on one of the others. If your package manager reports the peer as unmet, move to the newest patch of your React minor.

From 7.0.0-next.1 the package no longer needs `class-variance-authority`, `clsx` or `tailwind-merge`. If your app installed them only for this package, you can uninstall them, unless you pass `tailwind-merge` as the [class merger](#overriding-the-default-classes).

Both packages require Node 24 or later (`engines.node: ">=24.0.0"`), for installing them and for code that runs on a server.

### Two packages

| Package                                                                                                       | What it is                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `react-mentions-ts`                                                                                           | The components with default Tailwind classes. Use it if your app uses Tailwind 4.0.15 or later.                                                                                                                                      |
| [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md) | The same components with no classes of their own, plus an optional [base stylesheet](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md#the-base-stylesheet). Use it if you style the input yourself. |

Both export the same API, and `react-mentions-ts` installs the core it is built on, so install one of the two. This README describes `react-mentions-ts`.

The two are published together, and `react-mentions-ts` depends on the core at exactly its own version. If your package manager holds new releases back for a time, as pnpm's `minimumReleaseAge` does, a fresh release of `react-mentions-ts` installs only once both packages have passed that age, or with both names in the rule's exceptions (`minimumReleaseAgeExclude` in pnpm).

## Quick Start

### Basic usage

```tsx
import { useState } from 'react'
import { MentionsInput, Mention } from 'react-mentions-ts'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
  { id: 'gus', display: 'Gustavo "Gus" Fring' },
  { id: 'saul', display: 'Saul Goodman' },
]

function MyComponent() {
  const [value, setValue] = useState('')

  return (
    <MentionsInput value={value} onMentionsChange={({ value: nextValue }) => setValue(nextValue)}>
      <Mention trigger="@" data={users} />
    </MentionsInput>
  )
}
```

### Reading mentions and mixing multiple triggers

Most apps need both the text and the structured list of selected entities. Pass multiple `Mention` children for different triggers and read `mentions` from the change payload:

```tsx
import { useState } from 'react'
import { MentionsInput, Mention } from 'react-mentions-ts'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
]

const tags = [
  { id: 'urgent', display: 'urgent' },
  { id: 'followup', display: 'follow-up' },
]

function CommentBox() {
  const [value, setValue] = useState('')
  const [mentionedIds, setMentionedIds] = useState<string[]>([])

  return (
    <>
      <MentionsInput
        value={value}
        onMentionsChange={({ value: nextValue, mentions }) => {
          setValue(nextValue)
          setMentionedIds(mentions.map((m) => String(m.id)))
        }}
      >
        <Mention trigger="@" data={users} appendSpaceOnAdd />
        <Mention trigger="#" data={tags} appendSpaceOnAdd />
      </MentionsInput>

      <button type="button" onClick={() => submitComment({ body: value, mentionedIds })}>
        Post
      </button>
    </>
  )
}
```

See [Styling](#styling) for the Tailwind setup (optional; the component also works with plain CSS, CSS modules, or inline styles).

## How It Works

`MentionsInput` is the main component that renders the textarea control. It accepts one or multiple `Mention` components as children. Each `Mention` component represents a data source for a specific class of mentionable objects:

- **Users** — `@username` mentions
- **Tags** — `#hashtag` mentions
- **Templates** — `{{variable}}` mentions
- **Emojis** — `:emoji:` mentions
- **Custom** — any pattern you need

**[View more examples](https://github.com/hbmartin/react-mentions-ts/tree/master/demo/src/examples)**

## Configuration

### MentionsInput Props

The `MentionsInput` component supports the following props:

| Prop name                  | Type                                                      | Default value    | Description                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | --------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| value                      | string                                                    | `''`             | The value containing markup for mentions (omit for uncontrolled usage)                                                                                                                                                                                                                                                                           |
| defaultValue               | string                                                    | `''`             | Initial markup value for uncontrolled usage; ignored when `value` is provided                                                                                                                                                                                                                                                                    |
| name                       | string                                                    | `undefined`      | Renders a hidden input with this name carrying the markup value, for native `<form>` submissions and form actions                                                                                                                                                                                                                                |
| onMentionsChange           | function (change: MentionsInputChangeEvent)               | `undefined`      | Synchronous markup proposal for one edit.                                                                                                                                                                                                                                                                                                        |
| onMentionSelectionChange   | function (selection, context)                             | `undefined`      | Called whenever the caret or selection overlaps one or more mentions; receives an ordered array of `MentionSelection` entries and a metadata context containing the current value, plain text, and mention identifiers                                                                                                                           |
| onChange                   | function (event)                                          | `undefined`      | React's change event of the underlying input, after `onMentionsChange`. Its `target.value` is the text as shown; the markup value is in `onMentionsChange`                                                                                                                                                                                       |
| onKeyDown                  | function (event)                                          | empty function   | A callback that is invoked when the user presses a key in the mentions input. The keys that the open suggestions take do not reach it: the arrows, Escape, Tab and Enter. Enter with Ctrl or ⌘ held does reach it, and picks nothing, so an app can send or save with it                                                                         |
| onSelect                   | function (event)                                          | empty function   | A callback that is invoked when the user selects a portion of the text in the input                                                                                                                                                                                                                                                              |
| onBlur                     | function (event)                                          | `undefined`      | A callback that is invoked when the input loses focus                                                                                                                                                                                                                                                                                            |
| onMentionBlur              | function (event, clickedSuggestion)                       | `undefined`      | As `onBlur`, with an extra `clickedSuggestion` flag when focus left via the suggestions list                                                                                                                                                                                                                                                     |
| singleLine                 | boolean                                                   | `false`          | Renders a single line text input instead of a textarea, if set to `true`                                                                                                                                                                                                                                                                         |
| autoResize                 | boolean                                                   | `false`          | When `true`, resizes the textarea to fit its text after each input change (ignored when `singleLine` is `true`). Past a `max-height` of your CSS the textarea scrolls. When `false`, the textarea's `height` and `overflow-y` are left to you                                                                                                    |
| disabled                   | boolean                                                   | `false`          | Disables the input: no editing and no suggestions                                                                                                                                                                                                                                                                                                |
| readOnly                   | boolean                                                   | `false`          | Makes the input read-only: its text can be selected, with no editing and no suggestions                                                                                                                                                                                                                                                          |
| anchorMode                 | `'caret' \| 'left'`                                       | `'caret'`        | Controls whether the overlay follows the caret (`'caret'`) or pins to the control's leading edge (`'left'`)                                                                                                                                                                                                                                      |
| suggestionsPortalHost      | Element, Document, `null`, or a function that returns one | `undefined`      | Where the suggestions render: by default the body of the input's document. `null` leaves them inside the input's own container. A function is called each time the suggestions render, so it can name an element that mounts after the input, such as `() => dialogRef.current`; while it returns `null` or `undefined`, they render in the body |
| inputRef                   | React ref                                                 | undefined        | Accepts a React ref to forward to the underlying input element                                                                                                                                                                                                                                                                                   |
| suggestionsPlacement       | `'auto' \| 'above' \| 'below'`                            | `'below'`        | Controls where the suggestion list renders relative to the caret (`'auto'` flips when space is limited)                                                                                                                                                                                                                                          |
| a11ySuggestionsListLabel   | string                                                    | `''`             | This label would be exposed to screen readers when suggestion popup appears                                                                                                                                                                                                                                                                      |
| customSuggestionsContainer | function(children)                                        | empty function   | Allows customizing the container of the suggestions                                                                                                                                                                                                                                                                                              |
| inputComponent             | React component                                           | undefined        | Allows the use of a custom input component                                                                                                                                                                                                                                                                                                       |
| suggestionsDisplay         | `'overlay' \| 'inline'`                                   | `'overlay'`      | Choose between the traditional suggestions overlay and inline autocomplete hints                                                                                                                                                                                                                                                                 |
| rejectedPickKey            | `'consume' \| 'native'`                                   | `'consume'`      | What Enter, Tab or inline ArrowRight does when its pick can't be stored. `'native'`, or a modifier key held, lets the key act as with no list open. The list stays closed until the text or caret changes                                                                                                                                        |
| onRejectedPick             | function (pick: RejectedPick)                             | `undefined`      | Called when a pick inserts nothing because it can't be stored, with `{ kind, choice, reason, error }`. With it set, the error does not go to `reportError`. See [Picks that can't be stored](#picks-that-cant-be-stored)                                                                                                                         |
| spellCheck                 | boolean                                                   | the browser's    | Controls browser spell checking on the underlying input. Not set by default, so the browser decides; pass `false` to turn it off                                                                                                                                                                                                                 |
| className                  | string                                                    | `undefined`      | Class of the root element                                                                                                                                                                                                                                                                                                                        |
| classNames                 | `MentionsInputClassNames`                                 | `undefined`      | A class for each inner slot, such as the input, the highlighter and the suggestions; see [CSS Class Names](#css-class-names)                                                                                                                                                                                                                     |
| style                      | `CSSProperties`                                           | `undefined`      | Inline style of the root element                                                                                                                                                                                                                                                                                                                 |
| mergeClassNames            | `ClassMerger`                                             | `joinClassNames` | Combines each slot's default classes with the classes you pass (for this input and its `Mention`s); pass `twMerge` from `tailwind-merge` so conflicting overrides win (`react-mentions-ts` only)                                                                                                                                                 |

Any other prop, such as `placeholder`, `rows`, `maxLength` or `aria-label`, goes to the `textarea` or `input`, so the props of a `<textarea>` can be spread onto `MentionsInput`, apart from `value`, `defaultValue` and `children`, which are the markup value and the `Mention`s here.

#### onMentionsChange payload

Each proposed edit calls `onMentionsChange` synchronously once. Accept a controlled edit by returning `change.value` on the next render. If you return another value instead, such as an upper-cased or trimmed one, the caret stays beside the same text: before what followed it, or else after what preceded it, in any letter case. At the end of the text it stays before what you add, such as a `%`, unless that ends in a space, as `, ` does. At the start of the text it stays when you change only what comes later, such as digits grouped anew. When neither is there any more, or when you keep the old value, the browser places the caret, usually at the end. In development the input warns once when a changed value moves it. Perform durable side effects only for accepted changes. The native `onChange` still receives React’s input event.

- `value` and `previousValue` are the proposed and previous markup strings. `plainTextValue` uses the display labels and `idValue` uses decoded IDs.
- `cause.type` is `input`, `paste`, `cut`, `insert-text` or `pick`. On a pick, `cause.choice` is a copy of the item your data supplied: its `id`, the `display` it was listed under, and its other fields, typed by `MentionsInputChangeEvent<Extra>`. It leaves out `highlights`, and what the item only inherits, such as a getter of its class. `cause.mention` is the decoded occurrence in the new value. `nativeEvent` is present when available.
- `replaced` indexes the old markup and `inserted` indexes the new markup, including appended space. Ranges are half-open UTF-16 offsets.
- `mentions` lists all new occurrences. Each has a `kind`, string `id`, `display`, `editing` mode (`atomic` or `text`), and `stored` and `plain` ranges. `removedAtomic` lists removed atomic occurrences in the old value.

#### Imperative API

Attach a ref to `MentionsInput` when you need to programmatically insert text at the current caret position or replace the current selection:

```tsx
import { useRef, useState } from 'react'
import { Mention, MentionsInput, type MentionsInputHandle } from 'react-mentions-ts'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
]

function ImperativeApiExample() {
  const mentionsRef = useRef<MentionsInputHandle>(null)
  const [value, setValue] = useState('')

  const handleInsertText = () => {
    mentionsRef.current?.insertText('anything')
  }

  return (
    <>
      <button type="button" onClick={handleInsertText}>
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

#### onMentionSelectionChange payload

`onMentionSelectionChange(selection, context)` reports the selected occurrences, each with a `selection` field of `inside`, `boundary`, `partial` or `full`. Use `selection.map(item => item.id)` for the selected IDs. The context contains `value`, `plainTextValue`, `idValue` and all `mentions` in the current value.

### Mention Props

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

> Pair each regex trigger with a definition. End the match at the caret. Group 1 spans the text to replace and group 2 captures the search query. The editor strips global and sticky flags.

> Want to allow spaces (or other advanced patterns) after a trigger? Pass a custom `RegExp`—for example `trigger={makeTriggerRegex('@', { allowSpaceInQuery: true })}`—instead of relying on a boolean flag. The `makeTriggerRegex` utility handles the regex construction for you.

### Async Data Loading

If a function is passed as the `data` prop, it receives the current search query plus a [`MentionSearchContext`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/src/types.ts) containing an `AbortSignal`, and should return a promise that resolves with the list of suggestions. When the user keeps typing, the previous request is aborted and its results are ignored automatically.

```tsx
import type { MentionSearchContext } from 'react-mentions-ts'

type User = { id: string; display: string }

const fetchUsers = async (query: string, { signal }: MentionSearchContext): Promise<User[]> => {
  const response = await fetch(`/api/users?search=${query}`, { signal })
  return response.json()
}

;<Mention trigger="@" data={fetchUsers} debounceMs={150} maxSuggestions={8} />
```

While a request is pending, the suggestions show five dots, and screen readers are told "Loading suggestions". `renderLoading` replaces the dots; return `null` from it to show nothing. The message for screen readers stays either way. Inline suggestions have no loading indicator, and `renderLoading` is not called for them. Screen readers are told "Loading suggestions" there too, unless a completion is showing, which is read instead. To show the indicator for data you load yourself and pass as an array, set `isLoading`.

```tsx
<MentionsInput value={value} onMentionsChange={({ value: nextValue }) => setValue(nextValue)}>
  <Mention trigger="@" data={fetchUsers} renderLoading={() => <Spinner />} />
  <Mention trigger="#" data={fetchTags} renderLoading={() => null} />
</MentionsInput>
```

What `renderLoading`, `renderEmpty` and `renderError` return is for display. A press on it moves focus out of the input, which closes the suggestions, so a button there does not get its click.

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

## More Examples

The [live demo](https://hbmartin.github.io/react-mentions-ts/) includes many ready-to-use patterns. Each demo's source is in [`demo/src/examples/`](https://github.com/hbmartin/react-mentions-ts/tree/master/demo/src/examples):

| Demo                      | Description                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| **Multiple Triggers**     | Mention teammates with `@` or type an email address — styling switches based on the trigger |
| **Single Line**           | Compact single-line input for chat composer bars                                            |
| **Multi-Word Queries**    | Use `makeTriggerRegex('@', { allowSpaceInQuery: true })` for multi-word searches            |
| **Regex Trigger**         | Fire suggestions on any alphabetical word with no prefix character required                 |
| **Accent-Insensitive**    | Normalises diacritics before matching so `Lydia` finds `Lydìã`                              |
| **Scrollable Composer**   | Textarea and highlighter stay in sync while scrolling long drafts                           |
| **Auto-Resize**           | Textarea grows to match its content with `autoResize`                                       |
| **Copy & Paste**          | Mentions survive clipboard round-trips, even into plain-text fields                         |
| **Caret Mention States**  | Style mentions based on caret overlap via `data-mention-selection` attributes               |
| **Inline Autocomplete**   | Ghost-text completions accepted with Tab, Enter, or arrow keys                              |
| **Async GitHub Mentions** | Live GitHub API search with debouncing, cancellation, and stale-result suppression          |
| **Emoji Support**         | Mix people mentions with emoji search powered by a JSON data source                         |
| **Suggestions Portal**    | Render suggestions anywhere in the DOM for modals, drawers, or fixed toolbars               |
| **Custom Container**      | Wrap suggestions in bespoke UI chrome — badges, headlines, or analytics                     |
| **Left Anchored**         | Pin the overlay to the input's leading edge instead of following the caret                  |
| **Advanced Formatting**   | Custom markup, programmatic focus, and flipped suggestion lists                             |

## Advanced Usage

### Markup Format and Controlled State

`MentionsInput` is typically used as a **controlled component** — provide a `value` prop and handle updates via `onMentionsChange`. (It can also manage its own state; see [Uncontrolled Mode & Forms](#uncontrolled-mode--forms).) The `value` string uses a markup format to encode mentions inline with plain text.

The default markup template is `@[__display__](__id__)`, so a value containing a mention looks like:

```
Hey @[Walter White](walter), are you there?
```

The `__display__` placeholder stores the visible text and `__id__` stores the mention identifier. When rendered, the user sees plain text (`Hey Walter White, are you there?`) while the underlying value preserves the structured mention data.

For a custom format, create a `MentionDefinition` with a stable kind, serializer and optional `displayTransform`. Reuse the same definition in the editor and when displaying stored values. To change only what a mention shows, a `Mention` can take a definition without a serializer, such as `{ kind: 'person', displayTransform }`, and keep the format its trigger stores.

### Uncontrolled Mode & Forms

When you omit the `value` prop, `MentionsInput` manages its own state. Pass `defaultValue` (in markup format) to set the initial content — `onMentionsChange` still fires on every edit if you want to observe changes:

```tsx
<MentionsInput defaultValue="Hi @[Walter White](walter)!">
  <Mention trigger="@" data={users} />
</MentionsInput>
```

Adding a `name` prop renders a hidden input carrying the **markup value**, so the component works with plain `<form>` submissions, React 19 form actions, and libraries like React Hook Form without a controlled wrapper:

```tsx
<form action={sendMessage}>
  <MentionsInput name="message">
    <Mention trigger="@" data={users} />
  </MentionsInput>
  <button type="submit">Send</button>
</form>

// in sendMessage(formData):
// formData.get('message') → 'Hi @[Walter White](walter)!'
```

Notes:

- The submitted value is the markup value (with mention metadata), not the visible plain text. Use [`MentionsText` or `parseMentionsMarkup`](#rendering-saved-values) to work with it later.
- In uncontrolled mode, a native form reset restores `defaultValue`.
- Providing `value` switches back to fully controlled behavior; `defaultValue` is then ignored (the hidden input still works with `name`).

### Rendering Saved Values

Once a markup value has been stored (in your database, a message feed, etc.), use `MentionsText` to display it with mentions highlighted — the read-only counterpart to `MentionsInput`:

```tsx
import { MentionsText } from 'react-mentions-ts'

// value: 'Hey @[Walter White](walter), are you there?'
;<MentionsText value={message.value} />
// renders: Hey <strong data-mention-id="walter">Walter White</strong>, are you there?
```

`MentionsText` keeps line breaks with its default `whitespace-pre-wrap` class; without Tailwind, set `white-space: pre-wrap` on it yourself. To replace the default with another `white-space` class, also pass a [class merger](#overriding-the-default-classes): `<MentionsText mergeClassNames={twMerge} className="whitespace-nowrap" />`.

Pass your definitions to `MentionsText` in the same order as the editor. `renderMention` can customize each occurrence.

```tsx
<MentionsText
  value={message.value}
  definitions={[
    { kind: '@', serializer: createMarkupSerializer('@[__display__](__id__)') },
    { kind: '#', serializer: createMarkupSerializer('#[__display__](__id__)') },
  ]}
  mentionClassName="text-primary font-medium"
  renderMention={(mention) => <a href={`/users/${mention.id}`}>@{mention.display}</a>}
/>
```

For non-React targets (HTML emails, notifications) or custom rendering pipelines, the lower-level helpers are also exported:

```ts
import { parseMentionsMarkup, renderMentionsToReact } from 'react-mentions-ts'

parseMentionsMarkup('Hey @[Walter White](walter)!')
// [
//   { type: 'text', text: 'Hey ', index: 0, plainTextIndex: 0 },
//   { type: 'mention', id: 'walter', display: 'Walter White', markup: '@[Walter White](walter)', ... },
//   { type: 'text', text: '!', ... },
// ]

renderMentionsToReact(value, { mentionClassName: 'mention' })
// ReactNode[] — the array MentionsText renders internally
```

Code that runs with no React, such as a worker that sends the notifications, imports from the `markup` entry. Neither its code nor its types import `react` or `react-dom`:

```ts
import { createPlainTextSerializer, parseMentionsMarkup } from 'react-mentions-ts/markup'

const member = { kind: 'member', serializer: createPlainTextSerializer('@') }

const mentionedIds = parseMentionsMarkup(message.value, { definitions: [member] })
  .filter((segment) => segment.type === 'mention')
  .map((segment) => segment.id)
```

The entry exports `parseMentionsMarkup`, `createMarkupSerializer`, `createPlainTextSerializer`, `makeTriggerRegex` and `getSubstringIndex`, with their types. `react-mentions-ts-core/markup` is the same entry of the core. `react` and `react-dom` are still peer dependencies of both packages; this entry just never loads them.

### `makeTriggerRegex`

A utility that builds a properly anchored regex from a trigger string. Useful when you need spaces in queries or accent-insensitive matching without hand-rolling a regex.

```ts
import { makeTriggerRegex } from 'react-mentions-ts'

makeTriggerRegex('@')
// default — matches @query at end of string

makeTriggerRegex('@', { allowSpaceInQuery: true })
// allows "@ John Doe" style multi-word queries

makeTriggerRegex('@', { ignoreAccents: true })
// Unicode-aware matching for accented characters
```

**Signature:**

```ts
makeTriggerRegex(
  trigger?: string | RegExp,  // default: '@'
  options?: {
    allowSpaceInQuery?: boolean
    ignoreAccents?: boolean   // enables the Unicode `u` flag
  }
): RegExp
```

When `trigger` is already a `RegExp`, it is returned as-is. Handwritten Unicode regexes retain the legacy accent-insensitive behavior. For regexes built from strings, `ignoreAccents` controls accent folding independently of Unicode mode. An emoji trigger needs Unicode mode even when accent folding is off.

### `createMarkupSerializer`

Converts a markup template string into a `MentionSerializer` object. Use this when you want custom markup formats without manually wiring up insertion and parsing logic.

```ts
import { createMarkupSerializer } from 'react-mentions-ts'

const serializer = createMarkupSerializer(':__id__')
serializer.insert({ id: 'wave', display: 'Wave' }).markup // ':wave'
serializer.findAll('Hello :wave and :smile')
// [
//   { markup: ':wave', index: 6, id: 'wave', display: null },
//   { markup: ':smile', index: 16, id: 'smile', display: null },
// ]
```

A placeholder followed by a character in the template matches everything up to that character: `__id__` in `@[__display__](__id__)` is read up to the first `)`, so an id can't hold one.

A placeholder that stands between `[` and `](` before the other placeholder, as `__display__` does in `@[__display__](__id__)` or `[__display__](email:__id__)`, may hold `[` and `]` in pairs: `Price [USD]`, `items[0]` and `a [b] c [d]` are read whole. Once such a name holds a `]`, each `[` and `]` in it belongs to a pair with no bracket inside, and no pair is followed by `(`, so `a] b`, `[[x]]`, `a [b] [c` and `f[x](y)` can't be stored. Those limits keep a stray `@[x]` in the text from taking in a mention beside it that is stored as `[name](`, of this `Mention` or another. A mention stored in another form, such as `#[__id__]`, can still be taken in where the text around it completes the template, as in `@[see #[news]](x)`. Picking a suggestion that the template can't store inserts nothing; see [Picks that can't be stored](#picks-that-cant-be-stored).

Any other template, such as `[[__display__]](__id__)` or `@[__display__] (__id__)`, reads a name up to the first closing character, so it can't store `Price [USD]`. To let it hold pairs, pass a `displayPattern`:

```ts
createMarkupSerializer('[[__display__]](__id__)', {
  displayPattern: /(?:[^[\]]|\[[^[\]]*\](?!\())+/,
})
```

The `(?!\()` keeps the pattern from taking in a `[name](` mention beside it; for a spaced template such as `@[__display__] (__id__)`, use `(?!(?: )?\()` so it won't take in a spaced mention either. A mention that ends with `]` alone, such as `#[news]`, can still be taken in where surrounding text completes the template (`[[see #[news]]](x)`). Unlike the default `](` rule, the pattern above also refuses an unpaired `[` (as in `a [b`).

If saved names may hold one, and the template doubles its brackets as `[[__display__]](__id__)` does, add a second alternative after the whole group:

```ts
createMarkupSerializer('[[__display__]](__id__)', {
  displayPattern: /(?:[^[\]]|\[[^[\]]*\](?!\())+|[^[\]]+\[[^[\]]*/,
})
```

It reads a name that holds one `[`, not at its start, and no `]`. A stray `[[` before a mention stored as `[[name]](` or `[name](` still doesn't take that mention in. Keep the alternative outside `(?:…)+`: inside it, an unfinished `[[` can take so long to read that the page hangs. Don't add it to a spaced template such as `@[__display__] (__id__)`: there a stray `@[` would take in the next mention, and `@[Price [USD] (net)] (price)` would read as `Price [USD` with the id `net`.

A placeholder at the end of the template matches a whole word in any script: letters, combining marks, Unicode numbers (`7`, `²`, `½`), connector punctuation such as `_`, and the zero-width non-joiner and joiner (U+200C, U+200D). Text typed or pasted right after such a mention joins it: with `#__id__`, typing `x` right after `#news` stores `#newsx`, a mention with the id `newsx`, and `onMentionsChange` reports `#news` in `removedAtomic`. To keep the next word apart, end the template with a closing character, as in `#[__id__]`, or pass an `idPattern` that matches only your ids.

For anything else, such as ids with symbols (`:+1`) or names with `](` in them, pass a pattern. It runs in Unicode mode, must not contain capturing groups (use `(?:...)`), must not match an empty string, and must not use the `i`, `m`, `s` or `v` flags; the serializer throws otherwise. Without the `s` flag a `.` matches no line break, so a pattern such as `/.+?/` skips a name that holds one: write `[\s\S]` where any character may stand. A match where a pattern captures nothing, as a lookahead such as `(?=\.)` can, is not a mention:

```ts
createMarkupSerializer(':__id__', { idPattern: /[a-z0-9+-]+/ }) // :+1, :thumbs-up
createMarkupSerializer('@__display__', { displayPattern: /[A-Z][a-z]+/ })
```

Keep the serializer stable and pass it in the definition.

```tsx
<Mention trigger=":" data={emojis} definition={{ kind: 'emoji', serializer }} />
```

### `createPlainTextSerializer`

Stores a mention as exactly what the person sees, such as `@alice`, with no hidden markup: useful when the value is sent somewhere that expects plain handles. The input shows the stored text as is, and edits it like any other text.

```tsx
import { Mention, createPlainTextSerializer } from 'react-mentions-ts'

const usernames = createPlainTextSerializer('@', { idPattern: /[A-Za-z0-9_]{1,25}/ })

usernames.insert({ id: 'alice', display: 'Alice Liddell' }).markup // '@alice'
usernames.findAll('thanks @alice, mail bob@example.com')
// [{ markup: '@alice', index: 7, id: 'alice', display: '@alice' }]

<Mention trigger="@" data={searchUsers} definition={{ serializer: usernames }} />
```

The definition leaves its `kind` out, so the kind is the trigger, `'@'`. Saved text has no trigger to go by: give `MentionsText` and `parseMentionsMarkup` the kind too, as in `{ kind: '@', serializer: usernames }`.

A mention starts at the start of the text, after white space, or after an opening bracket or quote, as in `(@alice)`; so `bob@example.com` and `bob+@example.com` stay text. Without `idPattern`, an id is a word in any script: letters, combining marks (the vowel signs in `@नीरा`, or `@café` written with a combining accent), Unicode numbers (`7`, `²`, `½`), connector punctuation such as `_`, and the zero-width non-joiner and joiner. `insert` throws for an id that doesn't read back as the same mention, rather than store one that reads back as another: `john doe` reads back as `john`, and with `idPattern: /a|a-b/`, `a-b` reads back as `a`. Picking a suggestion with such an id inserts nothing; see [Picks that can't be stored](#picks-that-cant-be-stored).

Mentions stored this way are edited as ordinary text; see [Mentions stored as shown](#mentions-stored-as-shown).

Suggestions open when the text before the caret matches the `Mention`'s `trigger`, which for a string trigger means after white space or at the start, as for any mention. Editing `(@alice)` in place suggests nothing; pass a `RegExp` trigger to change that. They also open only where a mention can start, so not right after another mention (`Topic@al`, stored as `#[Topic](42)@al`).

### Mentions stored as shown

A mention whose stored text is exactly what the input shows, such as a plain-text `@alice`, is edited as ordinary text. This applies to any serializer that stores a mention as shown, including `createMarkupSerializer('@__id__')` with a `displayTransform` that puts the `@` back:

- The caret can sit inside one, and Backspace removes one character. Picking a suggestion with the caret inside one (`@al|ice`) replaces the whole mention. With `suggestionsDisplay="inline"`, the caret inside one shows the suggestions list rather than a hint, which would cover the rest of the mention.
- Typing and deleting characters report `cause.type === 'input'` with no atomic removal. Picking reports `cause.type === 'pick'`.
- While the caret is inside one, the highlighter draws it as plain text, so its classes and `data-mention-selection` are not applied until the caret leaves. `onMentionSelectionChange` still reports it as `inside`.

### Picks that can't be stored

A pick inserts nothing when its mention can't be stored, rather than store text that reads back as another mention or as none:

- a serializer throws while inserting or parsing the pick, as [`createPlainTextSerializer`](#createplaintextserializer) does for the id `john doe`;
- the markup doesn't read back as that mention on its own: in the default format, an id that holds `)` reads back cut short, and so does a display that holds `](`, and a display with a `]` that closes no `[`, as in `a] b`, isn't read at all;
- the markup reads back on its own but not where it lands, as `#news` doesn't right before `ice`.

The Enter, Tab or inline ArrowRight that made the pick does nothing else. With [`rejectedPickKey="native"`](#mentionsinput-props), or with Shift, Ctrl, Alt or Cmd held, it does what it would with no list open instead, such as add a line break or submit the form. The list stays closed until the text or the caret changes.

By default the error goes to `reportError` (the console, and `window.onerror`). It is what the serializer threw, unchanged, or a `TypeError` that names the mention's kind and what failed, and quotes no value. An error that a serializer throws can quote the id and the display, as the plain-text serializer's does, so what it says, and what your error handler does with it, is up to your app.

To tell the person instead, pass `onRejectedPick`. With it set, nothing goes to `reportError` for a pick:

```tsx
<MentionsInput
  value={value}
  onMentionsChange={(change) => setValue(change.value)}
  onRejectedPick={({ choice, reason }) =>
    setNotice(`${choice.display} can't be mentioned here (${reason})`)
  }
>
  <Mention trigger="@" data={users} />
</MentionsInput>
```

It is called with `{ kind, choice, reason, error }`: the kind of the `Mention`, the suggestion that was picked, why, and the error that `reportError` would have got.

| `reason`            | What happened                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `'serializer'`      | A serializer threw while inserting or parsing the pick                                                              |
| `'id'`, `'display'` | That part reads back cut short (a non-empty prefix of the given value)                                              |
| `'markup'`          | The markup doesn't read back as that mention on its own (for example, a leading delimiter or another parse failure) |
| `'context'`         | The markup reads back on its own, but not where it lands                                                            |

A serializer that throws while a person types or pastes, with no pick, still reports to `reportError`. The type of the argument is exported as `RejectedPick`.

### `MentionSerializer` Interface

For cases where `createMarkupSerializer` is not flexible enough, you can implement the `MentionSerializer` interface directly:

```ts
interface MentionSerializer {
  canStart?: (value: string, storedOffset: number) => boolean
  insert: (input: { id: string | number; display: string }) => {
    markup: string
    mention: { start: number; end: number }
    expectedId: string
  }
  findAll: (value: string) => MentionSerializerMatch[]
}

interface MentionSerializerMatch {
  markup: string // the full matched substring
  index: number // position in the value string
  id: string // extracted mention identifier
  display?: string | null // extracted display text
}
```

- `canStart` optionally checks whether a query can begin at the stored offset.
- `insert` returns the replacement, the occurrence range relative to it and the expected decoded ID. The editor rejects a pick if the candidate value does not contain that exact occurrence.
- **`findAll`** — scans a value string and returns every mention match with its position and extracted fields

### Custom serializer for IDs containing `)`

If your mention IDs can contain characters that would otherwise terminate a template placeholder early, write a custom serializer and encode the `id` before storing it in the markup.

The example below percent-encodes reserved characters so an ID like `team)west` is stored safely and decoded back to its original value when the controlled value is parsed:

```ts
import type { MentionSerializer } from 'react-mentions-ts'

const encodeMentionId = (id: string): string =>
  encodeURIComponent(id).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )

const decodeMentionId = (encoded: string): string => decodeURIComponent(encoded)

export const parenSafeSerializer: MentionSerializer = {
  insert: ({ id, display }) => {
    const markup = `@[${display}](${encodeMentionId(String(id))})`
    return { markup, mention: { start: 0, end: markup.length }, expectedId: String(id) }
  },
  findAll: (value) => {
    const regex = /@\[([^\]]+)]\(([^)]+)\)/g
    const matches = []
    let match: RegExpExecArray | null

    while ((match = regex.exec(value)) !== null) {
      matches.push({
        markup: match[0],
        index: match.index,
        display: match[1],
        id: decodeMentionId(match[2]),
      })
    }

    return matches
  },
}
```

Use it on `Mention` like any other serializer:

```tsx
<Mention
  trigger="@"
  data={users}
  definition={{ kind: 'person', serializer: parenSafeSerializer }}
/>
```

For example, selecting a mention with `id: 'team)west'` stores `@[Team West](team%29west)` in `value`, and `findAll` decodes it back to `team)west`.

### SSR and Next.js

The component is SSR-compatible out of the box. It guards against missing browser globals (`document`) during server rendering, so it works with Next.js, Remix, and other SSR frameworks without extra configuration.

In Next.js App Router, add the `'use client'` directive to any file that renders `MentionsInput`:

```tsx
'use client'

import { MentionsInput, Mention } from 'react-mentions-ts'
```

No dynamic imports or `next/dynamic` wrappers are needed.

Text that someone types into the server-rendered input before React hydrates it is kept. `MentionsInput` reports it as it hydrates, in one `onMentionsChange` call with `cause.type === 'input'` and no `nativeEvent`, so a controlled value catches up with what is on screen. One limit is React's: when it hydrates a `<textarea>` whose server-rendered text is not empty, it first writes that text back, so early typing there is lost, as in any textarea that React hydrates. An empty textarea, which is how a composer starts, keeps it, and so does a `singleLine` input with or without text.

## Package & Tree Shaking

Both packages are published as side-effect free, apart from the stylesheet that `react-mentions-ts` exports, and the release evidence is repeatable:

```bash
pnpm tree-shake:report
```

The report command rebuilds both packages and runs `npx publint --pack npm` in each. It requires `"sideEffects": false` of the core and only the stylesheet in the `sideEffects` of `react-mentions-ts`, inspects `npm pack --dry-run --json`, and bundles small Vite consumer fixtures against each package's `dist/index.js`.

Current verified behavior:

- A fixture that imports only `Mention` and `getSubstringIndex` must not retain `LoadingIndicator`, `SuggestionsOverlay`, or inline-suggestion markers.
- A fixture that imports `MentionsInput` currently retains overlay, loading, and inline-suggestion markers because those branches are statically imported by the orchestration shell.
- The npm pack check prints the tarball filename, packed size, unpacked size, and file count so publish contents stay visible.

The builds are minified, and each ships a source map that includes its sources, so a debugger and an error reporter show the original code. Each package also has a second entry, [`markup`](#rendering-saved-values), with no import of React.

Maintainer follow-up opportunities are `LoadingIndicator`, `SuggestionsOverlay`, and the inline-suggestion UI/selector path. Those can be split or lazy-loaded in a future packaging change for consumers that never use those branches. This is not a consumer setup requirement; apps can keep importing `MentionsInput` normally, including in SSR frameworks, without `next/dynamic` wrappers.

## Styling

`react-mentions-ts` puts default **Tailwind utility classes** on its markup, so your app needs Tailwind in its build to turn them into CSS. If you do not use Tailwind, install [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md) instead: it has the same API and adds no classes, so you style it with `className`, CSS modules or inline styles, and it has an optional stylesheet with a plain look to start from.

### Tailwind CSS

The built-in classes need Tailwind 4.0.15 or later; Tailwind 3 is not supported. A minimal setup looks like:

```css
/* src/index.css (or your global stylesheet) */
@import 'tailwindcss';
@import 'react-mentions-ts/styles/tailwind.css';
```

The helper `react-mentions-ts/styles/tailwind.css` does two things. Its `@source "../dist";` directive lets Tailwind detect the library's utility classes inside `node_modules/react-mentions-ts/dist`. Its `@theme` block defines the colors those classes use, described under [Theme variables](#theme-variables). Import the helper rather than adding an `@source` of your own: without its colors the default classes have no color at all.

Without any stylesheet the input still works: the styles that keep mentions aligned with the text, and the screen-reader-only text, are inline styles. Only the look (colors, borders, spacing) comes from the Tailwind classes.

### Theme variables

The default classes take their colors from nine CSS custom properties, the theme variables. Set one to change that color:

```css
:root {
  --rm-primary: #4f46e5;
  --rm-popover: #fffbeb;
}
```

A variable you do not set falls back to the color of the same name in your Tailwind theme. An app with a shadcn/ui-style theme gets its own colors with nothing to configure, and its dark mode is followed. A color your theme does not have falls back to a neutral one.

| Variable                  | What it colors                                                                           | Your Tailwind theme                     | Neutral color                 |
| ------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------- |
| `--rm-card`               | Background of the control                                                                | `card`, then `background`               | `Field`                       |
| `--rm-foreground`         | Text of the control, input, and inline suggestion                                        | `foreground`                            | `FieldText`                   |
| `--rm-border`             | Borders of the control and the suggestions, and the lines between suggestions            | `border`                                | Translucent gray              |
| `--rm-popover`            | Background of the suggestions                                                            | `popover`, then `background`            | `Canvas`                      |
| `--rm-popover-foreground` | Text in the suggestions                                                                  | `popover-foreground`, then `foreground` | `CanvasText`                  |
| `--rm-muted`              | Background of the suggestion under the pointer                                           | `muted`                                 | Translucent gray              |
| `--rm-muted-foreground`   | Placeholder, suggestions that are not focused, the empty status, inline suggestion text  | `muted-foreground`                      | The text color at 60%         |
| `--rm-primary`            | Tint of mentions and of the focused suggestion, its text, matched text, the loading dots | `primary`, then `foreground`            | `LinkText`                    |
| `--rm-destructive`        | The error status                                                                         | `destructive`                           | Red mixed with the text color |

`Field`, `FieldText`, `Canvas`, `CanvasText` and `LinkText` are CSS system colors. They follow the page's `color-scheme`, so a page that declares `color-scheme: light dark` gets a dark input in dark mode with no variable set.

A theme that has a `background` and a `foreground` but no `card`, `popover` or `primary` lends those two before the neutral colors. If your theme defines only some of the other colors and the mix reads badly, set the variable for the rest.

Before Tailwind 4.0.15, a color from your theme is built in by its value, so a rule that changes it later, such as `.dark { --color-card: … }`, is not followed. A theme that defines its colors with `@theme inline` and variables of its own, as shadcn/ui does, is followed on every Tailwind 4.

The variables are read on the element that uses them and are not declared on `:root`, so you can set one on any ancestor, for example on a `.dark` container. The suggestions are rendered in `document.body` unless you pass `suggestionsPortalHost`, so they read their variables from there: set those on `:root` or `body`, or pass `suggestionsPortalHost={null}` to render the suggestions next to the input.

The [base stylesheet](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md#the-base-stylesheet) of `react-mentions-ts-core` uses the same variables and the same neutral colors.

### CSS Class Names

Assign a `className` prop to `MentionsInput`. All DOM nodes will receive derived class names:

```tsx
<MentionsInput className="mentions">
  <Mention className="mentions__mention" />
</MentionsInput>
```

The `classNames` prop takes a class for each part of the input by slot name: `control`, `input`, `suggestions`, `suggestionItem` and so on. The `MentionsInputClassNames` type lists them all. Three slots also take a function of the slot's state:

```tsx
<MentionsInput
  classNames={{
    input: ({ singleLine }) => (singleLine ? 'h-10' : 'min-h-24'),
    suggestionItem: ({ focused }) => (focused ? 'bg-indigo-50' : undefined),
    suggestionsStatus: ({ type }) => (type === 'error' ? 'text-red-600' : undefined),
  }}
>
  <Mention trigger="@" data={users} />
</MentionsInput>
```

A `Mention`'s `className` also takes a function, of the id and display of each mention it draws. Use it to mark only some mentions, such as the ones your app knows, when mentions are stored as plain text and an `@alice` can be typed by hand. With `react-mentions-ts`, the default mention tint stays when the function returns `undefined`, so pass a class merger such as `twMerge` and clear the background on the mentions you do not want highlighted (in `react-mentions-ts-core`, returning `undefined` leaves no class at all):

```tsx
import { twMerge } from 'tailwind-merge'

const usernames = createPlainTextSerializer('@')

<MentionsInput mergeClassNames={twMerge} value={value} onMentionsChange={handleChange}>
  <Mention
    trigger="@"
    data={users}
    definition={{ serializer: usernames }}
    className={({ id }) => (knownIds.has(id) ? undefined : 'bg-transparent')}
  />
</MentionsInput>
```

### Overriding the default classes

The classes you pass are added after the defaults. When one of yours sets the same property as a default, such as `rounded-sm` against the default `rounded-md` of a mention, or `text-gray-100` against `text-rm-foreground` on `control`, both are on the element, and which one applies depends on the order of the rules in your generated CSS, not on the order of the classes.

To have your class replace the default it conflicts with, pass a class merger once on `MentionsInput` (or set a `--rm-*` theme variable instead). `twMerge` from [tailwind-merge](https://github.com/dcastil/tailwind-merge) fits as it is:

```tsx
import { twMerge } from 'tailwind-merge'

function Editor() {
  return (
    <MentionsInput mergeClassNames={twMerge} classNames={{ control: 'border-2 bg-white' }}>
      <Mention trigger="@" data={users} className="rounded-sm bg-indigo-500/25" />
    </MentionsInput>
  )
}
```

The merger is called with a slot's default classes and then yours, and returns the class to render. It applies to the input and to the `Mention`s inside it. `MentionsText` takes its own `mergeClassNames`. Pass a function that keeps its identity between renders, such as `twMerge` itself, not one created during render.

Versions before 7.0.0-next.1 always merged with tailwind-merge. See [Upgrading to v7](#upgrading-to-v7).

### Inline Styles

```tsx
<MentionsInput style={customStyle}>
  <Mention style={mentionStyle} />
</MentionsInput>
```

### Caret-Driven Styling Hooks

Every rendered mention exposes a `data-mention-selection` attribute whenever the caret or selection overlaps it. The attribute reflects the current coverage (`inside`, `boundary`, `partial`, or `full`), so you can target focus states purely in CSS without extra bookkeeping:

```tsx
<Mention
  trigger="@"
  data={users}
  className="rounded-sm bg-indigo-500/25 transition
             data-[mention-selection=inside]:bg-emerald-500/35
             data-[mention-selection=boundary]:ring-2 data-[mention-selection=boundary]:ring-indigo-300
             data-[mention-selection=partial]:bg-amber-500/35
             data-[mention-selection=full]:bg-indigo-500/60"
/>
```

A mention sits behind the input's own text, so its padding, font and text color are structural styles that always match the input: classes for them have no effect. Style mentions with backgrounds, border radius, rings, outlines and shadows.

A [mention stored as shown](#mentions-stored-as-shown), such as a plain-text `@alice`, is drawn as plain text while the caret is inside it, so it has no `data-mention-selection=inside` state; `onMentionSelectionChange` still reports it.

See the "Caret mention states" demo (`demo/src/examples/MentionSelection.tsx`) for a complete example that combines styling with the `onMentionSelectionChange` callback.

### Inline Autocomplete Styling

When `suggestionsDisplay="inline"` is set, the component renders a ghost-text hint next to the caret instead of a dropdown overlay. The user accepts the suggestion with Tab, Enter, or the right arrow key. With Shift, Ctrl, Alt or Cmd held, the right arrow key accepts nothing: it extends the selection or moves the caret as usual. While the caret is inside a [mention stored as shown](#mentions-stored-as-shown), such as a plain-text `@alice`, a hint would cover the rest of it, so the suggestions list opens there instead, with the list's keys.

```tsx
<MentionsInput
  value={value}
  onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
  suggestionsDisplay="inline"
>
  <Mention trigger="@" data={users} />
</MentionsInput>
```

Customize the inline hint appearance via the `classNames` prop:

| Class name slot          | What it targets                                   |
| ------------------------ | ------------------------------------------------- |
| `inlineSuggestion`       | The absolutely-positioned wrapper around the hint |
| `inlineSuggestionText`   | The visible completion text                       |
| `inlineSuggestionPrefix` | The already-typed portion (visually hidden)       |
| `inlineSuggestionSuffix` | The remaining suggestion shown after the caret    |

Both the input and the inline suggestion inherit their text color from `control` (`--rm-foreground` by default). Set a text color on `control` (with `mergeClassNames={twMerge}` for a conflicting Tailwind `text-*` class) or set `--rm-foreground` to color the typed text, placeholder, and hint together; setting a text color only on `input` does not reach the sibling inline suggestion. To recolor only the hint, style `inlineSuggestion` or set `--rm-muted-foreground`.

See [demo/src/examples/defaultStyle.ts](https://github.com/hbmartin/react-mentions-ts/blob/master/demo/src/examples/defaultStyle.ts) for a full styling example.

## Accessibility

`MentionsInput` implements the [WAI-ARIA editable combobox with list autocomplete pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/):

- The input has `role="combobox"` with `aria-autocomplete="list"` (or `"inline"` when `suggestionsDisplay="inline"`, except while the caret is inside a mention stored as shown, where the list opens instead), `aria-haspopup="listbox"`, and `aria-expanded` reflecting whether suggestions are open.
- The open suggestions overlay is a `role="listbox"` (labeled via `a11ySuggestionsListLabel`) whose focused `role="option"` is referenced by `aria-activedescendant`, so focus never leaves the input while navigating with the arrow keys.
- Inline autocomplete announces the current completion through a visually hidden live region referenced by `aria-describedby`. While a request is pending and there is no completion to show, the region says "Loading suggestions".
- Remember to give the input an accessible name — pass `aria-label` or associate a `<label>` yourself.

Expected screen-reader behavior: typing a trigger announces that a list is available; ArrowUp/ArrowDown announce each suggestion as it becomes active (via `aria-activedescendant`); Enter or Tab inserts the active suggestion, also with Shift or Alt held, except Shift+Tab, which moves focus back; Enter with Ctrl or ⌘ held inserts nothing and goes to your `onKeyDown`, for apps that send or save with it; Escape closes the list. The highlighter, which draws the mentions behind the input, repeats the input's text and is hidden from assistive technology with `aria-hidden`, so the text is read once.

One deliberate deviation: in multiline mode the ARIA-in-HTML spec disallows an explicit role on `<textarea>`, but the combobox role is required for the `aria-expanded`/`aria-controls`/`aria-activedescendant` wiring above and is well supported by screen readers (axe-core rates it minor). Single-line mode (`singleLine`) renders an `<input type="text">` and is fully conformant. These invariants are enforced by the axe-core suite in [`packages/core/tests/MentionsInputA11y.spec.tsx`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/tests/MentionsInputA11y.spec.tsx).

## Testing

Due to React Mentions' internal cursor tracking, use [@testing-library/user-event](https://github.com/testing-library/user-event) for realistic event simulation:

```tsx
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

test('mentions work correctly', async () => {
  const user = userEvent.setup()
  const { getByRole } = render(<MyMentionsComponent />)

  await user.type(getByRole('combobox'), '@john')
  // assertions...
})
```

## FAQ & Gotchas

**My Tailwind classes aren't applying to the library's DOM.**
Tailwind 4 only generates utilities it finds in your source. Import `react-mentions-ts/styles/tailwind.css`, which adds an `@source` pointing at the library's `dist` and defines the colors of the default classes. See [Tailwind CSS](#tailwind-css).

**The caret or highlighted mentions look misaligned inside a scroll container.**
The highlighter behind the textarea copies the textarea's box, font, padding and border widths, and copies them again when the textarea's size, class or style changes. Style the textarea through `classNames.input`; font, padding or border widths set on `classNames.highlighter` are replaced. A style change that reaches the textarea some other way without resizing it, such as a font size set on an ancestor, is picked up at the next edit. The "Scrollable Composer" demo shows a working setup inside a scroll container.

**I'm getting a "document is not defined" error during SSR.**
In Next.js App Router, add `'use client'` to any file that imports `MentionsInput`. The component itself guards against missing browser globals, but the module must only execute on the client for event listeners to attach correctly.

**My custom `trigger` RegExp isn't matching.**
Supply a definition. Anchor the match to the caret with `$`, capture the replacement in group 1 and the search query in group 2. Triggers see visible text after the last atomic mention.

**Can a name or an id hold `]` or `)`?**
With the default template `@[__display__](__id__)`, a name can hold `[` and `]` in pairs, as in `Price [USD]` or `items[0]`, and `(` or `)`. It can't hold `](`, nor brackets that don't pair up once it holds a `]`: `a] b`, `[[x]]` and `a [b] [c` are refused. An id can hold `]`, and is read up to the first `)`, so it can't hold one. Picking a suggestion whose name or id can't be stored inserts nothing, rather than store markup that reads back as something else; pass [`onRejectedPick`](#picks-that-cant-be-stored) to be told, and to tell the person. To store such names and ids, pass a `displayPattern` or an `idPattern` to [`createMarkupSerializer`](#createmarkupserializer), switch to a template that can't collide with them, or write a `MentionSerializer` that encodes the reserved characters, as in [Custom serializer for IDs containing `)`](#custom-serializer-for-ids-containing-).

**Async requests aren't cancelling.**
You must forward the `signal` from `MentionSearchContext` into `fetch` (or your HTTP client's equivalent). Without it, stale responses will race and overwrite the active query's results.

**Does native undo (Ctrl+Z / Cmd+Z) work?**
Partially — and this is a platform limitation of DOM inputs, not something the library can override. Undo works per keystroke for plain typing, but whenever the value is rewritten programmatically (selecting a suggestion, `insertText()`, or an external `value` change), the browser invalidates the textarea's undo stack, so Ctrl+Z right after inserting a mention is a no-op. What the library does guarantee — enforced by the browser suite in [`packages/core/tests/browser/MentionsInputUndo.browser.test.tsx`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/tests/browser/MentionsInputUndo.browser.test.tsx) — is that undo/redo can never desynchronize the markup value from the visible text or leave a partially-deleted mention. If your app needs full undo/redo across mention insertions, keep a history of markup values in your own state and restore them via the `value` prop.

**What happens to mentions on copy & paste?**
Copying or cutting a selection writes three clipboard flavors: `text/plain` (the visible text), `text/react-mentions` (the raw markup), and `text/html` (mentions as `<strong data-mention-id>` elements, with the raw markup carried on a wrapper attribute). Pasting into another `MentionsInput` restores full mention structure — via the custom type when available, or the HTML payload when an app strips custom clipboard types. Pasting into other applications gets the plain text or styled HTML. This also works inside a shadow root.

To handle a copy, cut or paste yourself, call both `event.preventDefault()` and `event.stopPropagation()` in `onCopy`, `onCut` or `onPaste`. Without `stopPropagation()`, `MentionsInput` handles the event after your handler. Inside a shadow root, `MentionsInput` handles the event at the root. Capture listeners run first, and so do React handlers on the editor and its ancestors in the same React tree, also on an ancestor outside the root when the editor is portalled into it. A native listener outside the root that the event bubbles up to runs afterwards, and so does a React handler there from another React root, such as the one that renders the shadow host. It finds `event.defaultPrevented` set when `MentionsInput` handled the event, and can only stop the event from going further. In `onMentionsChange`, the change's `nativeEvent.target` is the input. Keep it from there if you need it later: once the event is over, browsers differ in what the target is.

**`onBlur` isn't firing with the expected signature.**
The native `onBlur` is unchanged. For the library-specific callback that also reports whether focus moved to a suggestion, use `onMentionBlur(event, clickedSuggestion)`.

## Upgrading to v7

Version 6.1.0 was not published separately, so an upgrade from 6.0.0 brings its changes too. Read [its changelog section](https://github.com/hbmartin/react-mentions-ts/blob/master/CHANGELOG.md#610-not-published-separately-included-in-700) as well, above all for two of them. Some classes are no longer emitted, so CSS that targeted them should target `data-slot` attributes. A placeholder at the end of a markup template now reads a whole word, so a trailing id that is a symbol needs an `idPattern`.

The controlled value is still a markup string. Keep the default `<Mention data={people} />` for a single `@` source. Applications using the original `react-mentions` package can first run the [legacy transform](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/react-mentions-ts/codemods/react-mentions-to-react-mentions-ts.cjs) to reach the v6 API.

Install the v7 beta before running the transform. The v6 package does not include it.

Start with representative **saved** values and the old child order. From your application, preview the change on a clean branch. Remove `--dry --print` to write it.

```sh
pnpm dlx jscodeshift -t ./node_modules/react-mentions-ts/codemods/v7.cjs --extensions=tsx,jsx --dry --print src
```

The transform handles named imports, literal templates and direct siblings. It reads a `trigger` or `markup` held in a `const` of the same file, such as `trigger={FORMULA_TRIGGER}`. It hoists serializers and preserves automatic suffixes such as `|0` and `|1`. Each definition becomes a module constant below the imports that open the file, beside its serializer, so its reference is stable and it is set before any code can call the component. A file that opens with other code gets them above that code. One whose `displayTransform` is a `const` of the file goes below that const. A definition stays inline, and its line is reported, when its `displayTransform` is written inline, set inside the component or assigned to again: move that function out of the component, or keep it stable between renders. Review fragments, conditional children, constants imported from another file, dynamic formats, spreads, callback reports and custom writers manually. Keep the exact historical templates in the editor and when rendering saved text. Changing a kind alone cannot distinguish identical stored bytes.

```tsx
import { Mention, MentionsInput, MentionsText, createMarkupSerializer } from 'react-mentions-ts'

const person = { kind: 'person', serializer: createMarkupSerializer('@[__display__](__id__)|0') }
const team = { kind: 'team', serializer: createMarkupSerializer('@[__display__](__id__)|1') }

// Only use the suffixes above if v6 actually wrote them.
function Editor({ value, setValue, people, teams }) {
  return (
    <>
      <MentionsInput value={value} onMentionsChange={(change) => setValue(change.value)}>
        <Mention definition={person} data={people} />
        <Mention definition={team} data={teams} />
      </MentionsInput>
      <MentionsText value={value} definitions={[person, team]} />
    </>
  )
}
```

| v6 usage                                                              | v7 replacement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markup` and `displayTransform` props                                 | Put a serializer and optional transform in `definition`. Use stable references and a unique `kind`. A `Mention` that only had `displayTransform` can leave the serializer out, as in `definition={{ kind: 'person', displayTransform }}`: it keeps the format its trigger stores. `MentionsText` has no trigger, so a definition shared with it needs the serializer.                                                                                                                                                                                                                                                                                                                                                     |
| A `RegExp` trigger without `markup`                                   | Add a `definition`. A regex trigger has no default one in v7: TypeScript reports the missing prop, and in JavaScript the input throws when it renders.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `serializer.id`, `serializerId`, child position                       | Use `mention.kind` for the family and `mention.id` for the decoded ID.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `insert(choice)` returning a string                                   | Return `{ markup, mention: { start: 0, end: markup.length }, expectedId: String(choice.id) }`. Adjust the range for surrounding text and the ID for display-only formats. Direct callers read `.markup`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `onAdd`, `trigger.type`, `mentionId`                                  | Inspect `change.cause` in `onMentionsChange`. A pick includes `choice`, the picked item with its own fields, and the decoded `mention`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `onRemove`                                                            | Iterate `change.removedAtomic`. A single edit may remove several occurrences of the same ID.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A value changed in `onMentionsChange`, such as trimmed or upper-cased | The caret stays beside the same text: before what followed it, or else after what preceded it, in any letter case. At the end of the text it stays before what you add, such as a `%`, unless that ends in a space, as `, ` does. At the start of the text it stays when you change only what comes later, such as digits grouped anew. When neither is there any more, as an input mask can leave it, or when you keep the old value, it stays where the browser puts it, usually at the end. Set the selection yourself after such an update, or store `change.value` as it is and change it on blur or submit. In development the input warns once when a changed value moves the caret, unless the value was emptied. |
| An `interface` item type that extends `Record<string, unknown>`       | Its named fields are now required in `data`, and typed in `renderSuggestion` and on a pick. Add a missing field to the data, or mark it optional in the interface.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Saved-text `markup` options                                           | Pass `definitions` in the same order to `MentionsText`, `parseMentionsMarkup` and `renderMentionsToReact`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Spell checking off unless `spellCheck` is set                         | The browser now decides, as for any textarea. Pass `spellCheck={false}` to keep it off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Ctrl+Enter or ⌘+Enter picking the focused suggestion                  | They now go to `onKeyDown` and pick nothing, so they can send or save while the list is open. Enter and Tab still pick, also with Shift or Alt held, except Shift+Tab, which moves focus back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Node 22                                                               | Both packages now require Node 24 or later (`engines.node: ">=24.0.0"`), for installing them and for code that runs on a server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Regex triggers match the visible control prefix. A single-line input hides line breaks, so rules depending on those breaks need review. Test controlled rejection, paste and picks against your own persisted fixtures before deploying.

### Styling dependencies

From 7.0.0-next.1 the package no longer depends on `class-variance-authority`, `clsx` or `tailwind-merge`. Uninstall them if nothing else in your app uses them.

Before, each class you passed was merged with the defaults by tailwind-merge, so `rounded-sm` on a `Mention` removed the default `rounded-md`. Now your classes are added after the defaults and both stay. If you override defaults that way, keep tailwind-merge and pass it as the [class merger](#overriding-the-default-classes), which gives the same classes as before:

```tsx
<MentionsInput mergeClassNames={twMerge}>...</MentionsInput>
<MentionsText mergeClassNames={twMerge} value={value} definitions={definitions} />
```

Slots you pass no class for no longer render an empty `class` attribute. The `input`, `suggestionItem` and `suggestionsStatus` entries of `MentionsInputClassNames` may now be functions, so code that reads them as strings needs a `typeof` check.

The default classes now take their colors from [theme variables](#theme-variables), and the color classes are renamed for it: `bg-card` is `bg-rm-card`, `border-border` is `border-rm-border`, and so on. `react-mentions-ts/styles/tailwind.css` defines those colors, so import it if you pointed Tailwind at the package with an `@source` of your own. With a theme that has `card`, `border`, `popover`, `primary`, `muted`, `muted-foreground`, `foreground` and `destructive`, the input looks as it did, with two text-color changes: the suggestions now set `text-rm-popover-foreground` (your theme's `popover-foreground`, else `foreground`) instead of inheriting the page's color, and the control now sets `text-rm-foreground` so both the input (`text-inherit`) and inline suggestion inherit it (pass `mergeClassNames={twMerge}` or set `--rm-foreground` if you override `control` with a Tailwind `text-*` color class). Where the theme lacks a color, the input now gets a neutral one in place of none.

6.0.0 shipped `react-mentions-ts/styles/tailwind.css` without listing it in the package's exports map, so a tool that follows exports maps could not load a stylesheet that imports it. `prettier-plugin-tailwindcss` is one, when its `tailwindStylesheet` option names such a stylesheet. In our tests with Tailwind 4.3, its versions 0.6.11 and 0.6.14 then sorted classes as if you had no stylesheet, without a message, and 0.7.0, 0.7.2 and 0.8.1 failed on every file. Now the import resolves, so the first format run after the upgrade can reorder classes across your app: those that only your theme or your `@utility` rules define move from the front of each class list to their sorted places. Run the formatter over the whole project once after upgrading, and commit the result on its own.

If your app does not use Tailwind, switch the import to [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md), which adds no classes and has an optional [base stylesheet](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md#the-base-stylesheet) for a plain look.

## Contributing

Pull requests, bug reports, and feature suggestions are welcome. See [CONTRIBUTING.md](https://github.com/hbmartin/react-mentions-ts/blob/master/CONTRIBUTING.md) for development setup (Node 24.15+, Corepack, `pnpm install`), test instructions, and the PR checklist. All contributors are expected to follow the [Code of Conduct](https://github.com/hbmartin/react-mentions-ts/blob/master/CODE_OF_CONDUCT.md).

## License

[BSD-3-Clause](https://github.com/hbmartin/react-mentions-ts/blob/master/LICENSE)

## Acknowledgments

This project is a TypeScript rewrite and modernization of the original [react-mentions](https://github.com/signavio/react-mentions) library.

<a href="https://github.com/hbmartin/react-mentions-ts/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=hbmartin/react-mentions-ts" alt="Contributors to react-mentions-ts" />
</a>

Made with [contrib.rocks](https://contrib.rocks).

# react-mentions-ts-core

The unstyled core of [react-mentions-ts](https://github.com/hbmartin/react-mentions-ts): `@mentions` and tagging for React textareas and inputs, with no classes of its own and no styling dependencies.

Use this package when your app styles the input itself, with plain CSS, CSS modules or any other system. An optional [base stylesheet](#the-base-stylesheet) gives it a plain look to start from. If your app uses Tailwind and you want a ready-made look, install [`react-mentions-ts`](https://www.npmjs.com/package/react-mentions-ts) instead. It is this package plus default Tailwind classes, and it exports the same API.

## Installation

```bash
npm install react-mentions-ts-core@next
```

The peer dependencies are `react` and `react-dom`, both React 19. `react` must be 19.0.3 or later in 19.0, 19.1.4 or later in 19.1, or 19.2.3 or later: `>=19.0.3 <19.1.0 || >=19.1.4 <19.2.0 || >=19.2.3`. `react-dom` is `>=19.0.0`, and should be the same version as `react`.

The `react` range leaves out the releases published before React's security fixes of December 2025 for React Server Components were complete: 19.0.0 to 19.0.2, 19.1.0 to 19.1.3 and 19.2.0 to 19.2.2. If your package manager reports the peer as unmet, move to the newest patch of your React minor.

This package requires Node 22.12.0 or later. The repository's build and test tooling uses Node 24.

## Usage

```tsx
import { useState } from 'react'
import { Mention, MentionsInput } from 'react-mentions-ts-core'

const users = [
  { id: 'ada', display: 'Ada Lovelace' },
  { id: 'grace', display: 'Grace Hopper' },
]

function Editor() {
  const [value, setValue] = useState('')

  return (
    <MentionsInput
      value={value}
      onMentionsChange={(change) => setValue(change.value)}
      className="editor"
      classNames={{ input: 'editor-input', suggestions: 'editor-suggestions' }}
    >
      <Mention trigger="@" data={users} className="editor-mention" />
    </MentionsInput>
  )
}
```

Serializers, async data, `MentionsText` and the rest of the API are the same as in `react-mentions-ts`. See [its README](https://github.com/hbmartin/react-mentions-ts#readme) and [the docs](https://hbmartin.github.io/react-mentions-ts/docs/), and read `react-mentions-ts-core` where they import from `react-mentions-ts`.

### Mentions stored as plain text

To store a mention as exactly what the person sees, such as `@alice`, give its `Mention` the plain-text serializer. A `definition` of a string trigger needs nothing else:

```tsx
import { Mention, MentionsInput, createPlainTextSerializer } from 'react-mentions-ts-core'

const usernames = createPlainTextSerializer('@', { idPattern: /[A-Za-z0-9_]{1,25}/ })

function Composer({ value, setValue, searchUsers }) {
  return (
    <MentionsInput value={value} onMentionsChange={(change) => setValue(change.value)}>
      <Mention trigger="@" data={searchUsers} definition={{ serializer: usernames }} />
    </MentionsInput>
  )
}
```

The kind of these mentions is the trigger, `'@'`. See [`createPlainTextSerializer`](https://github.com/hbmartin/react-mentions-ts#createplaintextserializer) for what counts as an id.

### Names and ids with `]` or `)`

With the default format `@[__display__](__id__)`, a name can hold `[` and `]` in pairs, as in `Price [USD]`, but not `](` or a `]` that closes no `[`, and an id can't hold `)`. Picking a suggestion that can't be stored inserts nothing, and `onRejectedPick` tells your app which part failed. To store other names and ids, pass a `displayPattern` or an `idPattern` to `createMarkupSerializer`; in a pattern, write `[\s\S]` where a line break may stand, as `.` matches none. See [`createMarkupSerializer`](https://github.com/hbmartin/react-mentions-ts#createmarkupserializer) and [Picks that can't be stored](https://github.com/hbmartin/react-mentions-ts#picks-that-cant-be-stored).

### Without React

Code that runs with no React, such as a server that finds whom a saved text mentions, imports from the `markup` entry. Neither its code nor its types import `react` or `react-dom`:

```ts
import { createPlainTextSerializer, parseMentionsMarkup } from 'react-mentions-ts-core/markup'

const member = { kind: '@', serializer: createPlainTextSerializer('@') }

const mentionedIds = parseMentionsMarkup(message.value, { definitions: [member] })
  .filter((segment) => segment.type === 'mention')
  .map((segment) => segment.id)
```

The entry exports `parseMentionsMarkup`, `createMarkupSerializer`, `createPlainTextSerializer`, `makeTriggerRegex` and `getSubstringIndex`, with their types. `react` and `react-dom` are still peer dependencies of the package; this entry just never loads them.

## Props

### `MentionsInput`

| Prop name                  | Type                                                      | Default value  | Description                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| value                      | string                                                    | `''`           | The value containing markup for mentions (omit for uncontrolled usage)                                                                                                                                                                                                                                                                        |
| defaultValue               | string                                                    | `''`           | Initial markup value for uncontrolled usage; ignored when `value` is provided                                                                                                                                                                                                                                                                 |
| name                       | string                                                    | `undefined`    | Renders a hidden input with this name carrying the markup value, for native `<form>` submissions and form actions                                                                                                                                                                                                                             |
| onMentionsChange           | function (change: MentionsInputChangeEvent)               | `undefined`    | Synchronous markup proposal for one edit.                                                                                                                                                                                                                                                                                                     |
| onMentionSelectionChange   | function (selection, context)                             | `undefined`    | Called whenever the caret or selection overlaps one or more mentions; receives an ordered array of `MentionSelection` entries and a metadata context containing the current value, plain text, and mention identifiers                                                                                                                        |
| onChange                   | function (event)                                          | `undefined`    | React's change event of the underlying input, after `onMentionsChange`. Its `target.value` is the text as shown; the markup value is in `onMentionsChange`                                                                                                                                                                                    |
| onKeyDown                  | function (event)                                          | empty function | A callback that is invoked when the user presses a key in the mentions input. The keys that the open suggestions take do not reach it: the arrows, Escape, Tab and Enter. Enter with Ctrl or ⌘ held does reach it, and picks nothing, so an app can send or save with it                                                                      |
| onSelect                   | function (event)                                          | empty function | A callback that is invoked when the user selects a portion of the text in the input                                                                                                                                                                                                                                                           |
| onBlur                     | function (event)                                          | `undefined`    | A callback that is invoked when the input loses focus                                                                                                                                                                                                                                                                                         |
| onMentionBlur              | function (event, clickedSuggestion)                       | `undefined`    | As `onBlur`, with an extra `clickedSuggestion` flag when focus left via the suggestions list                                                                                                                                                                                                                                                  |
| singleLine                 | boolean                                                   | `false`        | Renders a single line text input instead of a textarea, if set to `true`                                                                                                                                                                                                                                                                      |
| autoResize                 | boolean                                                   | `false`        | When `true`, resizes the textarea to fit its text after each input change (ignored when `singleLine` is `true`). Past a `max-height` of your CSS the textarea scrolls. When `false`, the textarea's `height` and `overflow-y` are left to you                                                                                                 |
| disabled                   | boolean                                                   | `false`        | Disables the input: no editing and no suggestions                                                                                                                                                                                                                                                                                             |
| readOnly                   | boolean                                                   | `false`        | Makes the input read-only: its text can be selected, with no editing and no suggestions                                                                                                                                                                                                                                                       |
| anchorMode                 | `'caret' \| 'left'`                                       | `'caret'`      | Controls whether the overlay follows the caret (`'caret'`) or pins to the control's leading edge (`'left'`)                                                                                                                                                                                                                                   |
| suggestionsPortalHost      | Element, Document, `null`, or a function that returns one | `undefined`    | Where suggestions render. Pass an element, a document, or a function that can supply a host after mount. A `null` prop keeps suggestions in the input's container. With no host, including a callback returning `null` or `undefined`, suggestions use the input document's body or stay in the container inside an open native modal dialog. |
| inputRef                   | React ref                                                 | undefined      | Accepts a React ref to forward to the underlying input element                                                                                                                                                                                                                                                                                |
| suggestionsPlacement       | `'auto' \| 'above' \| 'below'`                            | `'below'`      | Controls where the suggestion list renders relative to the caret (`'auto'` flips when space is limited)                                                                                                                                                                                                                                       |
| a11ySuggestionsListLabel   | string                                                    | `''`           | This label would be exposed to screen readers when suggestion popup appears                                                                                                                                                                                                                                                                   |
| customSuggestionsContainer | function(children)                                        | empty function | Allows customizing the container of the suggestions                                                                                                                                                                                                                                                                                           |
| inputComponent             | React component                                           | undefined      | Allows the use of a custom input component                                                                                                                                                                                                                                                                                                    |
| suggestionsDisplay         | `'overlay' \| 'inline'`                                   | `'overlay'`    | Choose between the traditional suggestions overlay and inline autocomplete hints                                                                                                                                                                                                                                                              |
| rejectedPickKey            | `'consume' \| 'native'`                                   | `'consume'`    | What Enter, Tab or inline ArrowRight does when its pick can't be stored. `'native'`, or a modifier key held, lets the key act as with no list open. The list stays closed until the text or caret changes                                                                                                                                     |
| onRejectedPick             | function (pick: RejectedPick)                             | `undefined`    | Called when a pick inserts nothing because it can't be stored, with `{ kind, choice, reason, error }`. With it set, the error does not go to `reportError`. See [Picks that can't be stored](https://github.com/hbmartin/react-mentions-ts#picks-that-cant-be-stored)                                                                         |
| spellCheck                 | boolean                                                   | the browser's  | Controls browser spell checking on the underlying input. Not set by default, so the browser decides; pass `false` to turn it off                                                                                                                                                                                                              |
| className                  | string                                                    | `undefined`    | Class of the root element                                                                                                                                                                                                                                                                                                                     |
| classNames                 | `MentionsInputClassNames`                                 | `undefined`    | A class for each inner slot, such as the input, the highlighter and the suggestions; see [Slots](#slots)                                                                                                                                                                                                                                      |
| style                      | `CSSProperties`                                           | `undefined`    | Inline style of the root element                                                                                                                                                                                                                                                                                                              |

An explicit host inside the modal can escape clipping by the input's container. If the preferred host mounts later, pass `() => preferredHost.current ?? dialogRef.current` with a ref to the containing dialog.

Any other prop, such as `placeholder`, `rows`, `maxLength` or `aria-label`, goes to the `textarea` or `input`, so the props of a `<textarea>` can be spread onto `MentionsInput`, apart from `value`, `defaultValue` and `children`, which are the markup value and the `Mention`s here.

### `Mention`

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

[Configuration](https://hbmartin.github.io/react-mentions-ts/docs/configuration/) in the docs describes the change payloads, the imperative API and async data.

## Styling

The input works with no stylesheet at all. The styles that keep mentions aligned with the text, and the screen-reader-only text, are inline styles that the components set themselves. Everything else is yours: the box model, fonts, colours, borders and spacing.

### The base stylesheet

For a plain look to start from, import the optional base stylesheet:

```ts
import 'react-mentions-ts-core/styles/base.css'
```

It draws a bordered control, an opaque list of suggestions that scrolls and is at least 16rem wide, a focused row that stands out, tinted mentions, the status line and the loading dots. It sets no font family: the input and the suggestions inherit yours.

Every selector in it is wrapped in `:where()`, so it has no specificity: a single class or rule of yours wins over it, whichever of the two is loaded first. If your own CSS is in cascade layers, import the stylesheet into your first layer, because CSS outside layers wins over CSS inside them:

```css
@import 'react-mentions-ts-core/styles/base.css' layer(base);
```

### Theme variables

The base stylesheet takes its colours from nine CSS custom properties. Set one to change that colour:

```css
:root {
  --rm-primary: #4f46e5;
  --rm-popover: #fffbeb;
}
```

| Variable                  | What it colours                                                                          | Default                        |
| ------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------ |
| `--rm-card`               | Background of the control                                                                | `Field`                        |
| `--rm-foreground`         | Text of the control, input, and inline suggestion                                        | `FieldText`                    |
| `--rm-border`             | Borders of the control and the suggestions, and the lines between suggestions            | Translucent grey               |
| `--rm-popover`            | Background of the suggestions                                                            | `Canvas`                       |
| `--rm-popover-foreground` | Text in the suggestions                                                                  | `CanvasText`                   |
| `--rm-muted`              | Background of the suggestion under the pointer                                           | Translucent grey               |
| `--rm-muted-foreground`   | Placeholder, suggestions that are not focused, the empty status, inline suggestion text  | The text colour at 60%         |
| `--rm-primary`            | Tint of mentions and of the focused suggestion, its text, matched text, the loading dots | `LinkText`                     |
| `--rm-destructive`        | The error status                                                                         | Red mixed with the text colour |

`Field`, `FieldText`, `Canvas`, `CanvasText` and `LinkText` are CSS system colours. They follow the page's `color-scheme`, so a page that declares `color-scheme: light dark` gets a dark input in dark mode with no variable set.

The stylesheet reads each variable on the element that uses it and declares none on `:root`, so you can set one on any ancestor, for example on a `.dark` container. Suggestions normally render in the input document's body, so they read their variables from there. Set shared variables on `:root` or `body`, or pass `suggestionsPortalHost={null}` to render suggestions next to the input. Suggestions also render next to the input when it is inside an open native modal dialog and no host resolves.

In a browser without `color-mix()` (Chrome and Edge 110), the tints of mentions and of the focused suggestion are grey, and muted and error text have the colour of the text around them.

`react-mentions-ts` uses the same variables for its default classes.

### Paged suggestions

One feature depends on CSS: [cursor pages](https://github.com/hbmartin/react-mentions-ts#async-data-loading). The next page is requested when the list of suggestions scrolls near its end, so a list that shows paged data needs a height limit and its own scrolling. The base stylesheet sets both. Without it, set them yourself:

```css
[data-slot='suggestions-list'] {
  max-height: 16rem;
  overflow-y: auto;
}
```

Without them the list grows to fit the first page, never scrolls, and no further page is requested.

### Slots

Each part of the input is a slot. A slot carries a `data-slot` attribute, and takes a class from `className` (the root, and each `Mention`) or from the matching key of `classNames`. A slot you pass no class for renders no `class` attribute.

| `data-slot`                | `classNames` key                              |
| -------------------------- | --------------------------------------------- |
| `root`                     | `className` on `MentionsInput`                |
| `control`                  | `control`                                     |
| `highlighter`              | `highlighter`                                 |
| `input`                    | `input`                                       |
| `mention`                  | `className` on `Mention`                      |
| `suggestions`              | `suggestions`                                 |
| `suggestions-list`         | `suggestionsList`                             |
| `suggestion-item`          | `suggestionItem`, and `suggestionItemFocused` |
| `suggestions-status`       | `suggestionsStatus`                           |
| `suggestion-display`       | `suggestionDisplay`                           |
| `suggestion-highlight`     | `suggestionHighlight`                         |
| `loading-indicator`        | `loadingIndicator`                            |
| `loading-spinner`          | `loadingSpinner`                              |
| `loading-spinner-element`  | `loadingSpinnerElement`                       |
| `inline-suggestion`        | `inlineSuggestion`                            |
| `inline-suggestion-text`   | `inlineSuggestionText`                        |
| `inline-suggestion-prefix` | `inlineSuggestionPrefix`                      |
| `inline-suggestion-suffix` | `inlineSuggestionSuffix`                      |
| `mentions-text`            | `className` on `MentionsText`                 |

The `MentionsInputClassNames` type describes every key. Two keys have no `data-slot`: `highlighterSubstring` and `highlighterCaret`, the runs of text inside the highlighter.

### State attributes

Slots expose their state as attributes, so CSS can follow it without any JavaScript:

| Attribute                                                                     | On                             |
| ----------------------------------------------------------------------------- | ------------------------------ |
| `data-single-line="true"` or `data-multi-line="true"`                         | `root`, `highlighter`, `input` |
| `data-open="true"`                                                            | `suggestions`                  |
| `data-focused="true"`, with `aria-selected`                                   | `suggestion-item`              |
| `data-status-type="empty"` or `"error"`                                       | `suggestions-status`           |
| `data-plain-text="true"`, when the status is text and not an element of yours | `suggestions-status`           |
| `data-mention-selection="inside"`, `"boundary"`, `"partial"` or `"full"`      | `mention`                      |

```css
[data-slot='suggestion-item'][data-focused='true'] {
  background: highlight;
}
```

### Classes that depend on state

Three `classNames` keys also take a function of the slot's state, for systems that choose classes in JavaScript:

```tsx
<MentionsInput
  classNames={{
    input: ({ singleLine }) => (singleLine ? 'field' : 'field field-multiline'),
    suggestionItem: ({ focused }) => (focused ? 'item item-focused' : 'item'),
    suggestionsStatus: ({ type, plainText }) => (plainText ? `status status-${type}` : undefined),
  }}
/>
```

`plainText` is true when the empty or error content is a string or a number, and false when it is an element of your own.

`suggestionItemFocused` is a string that is added after the `suggestionItem` class on the focused row.

### Mentions

A mention sits behind the input's own text. Its padding, font and text colour always match the input, so classes for them have no effect. Style mentions with backgrounds, border radius, rings, outlines and shadows.

### `MentionsText`

`MentionsText` renders a saved value as a `<span>` with only the `className` you pass. To keep the value's line breaks, give it a class that sets `white-space: pre-wrap`, or import the [base stylesheet](#the-base-stylesheet), which sets it.

## License

[BSD-3-Clause](https://github.com/hbmartin/react-mentions-ts/blob/master/LICENSE)

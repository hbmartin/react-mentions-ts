# react-mentions-ts-core

The unstyled core of [react-mentions-ts](https://github.com/hbmartin/react-mentions-ts): `@mentions` and tagging for React textareas and inputs, with no classes of its own and no styling dependencies.

Use this package when your app styles the input itself, with plain CSS, CSS modules or any other system. An optional [base stylesheet](#the-base-stylesheet) gives it a plain look to start from. If your app uses Tailwind and you want a ready-made look, install [`react-mentions-ts`](https://www.npmjs.com/package/react-mentions-ts) instead. It is this package plus default Tailwind classes, and it exports the same API.

## Installation

```bash
npm install react-mentions-ts-core@next
```

The peer dependencies are `react` and `react-dom`.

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

Props, serializers, async data, `MentionsText` and the rest of the API are the same as in `react-mentions-ts`. See [its README](https://github.com/hbmartin/react-mentions-ts#readme) and [the docs](https://hbmartin.github.io/react-mentions-ts/docs/).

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

The stylesheet reads each variable on the element that uses it and declares none on `:root`, so you can set one on any ancestor, for example on a `.dark` container. The suggestions are rendered in `document.body` unless you pass `suggestionsPortalHost`, so they read their variables from there: set those on `:root` or `body`, or pass `suggestionsPortalHost={null}` to render the suggestions next to the input.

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

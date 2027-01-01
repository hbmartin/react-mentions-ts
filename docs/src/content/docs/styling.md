---
title: Styling
description: Tailwind setup, theme variables, class name slots, the class merger, inline styles, and caret-driven mention styling.
---

`react-mentions-ts` puts default **Tailwind utility classes** on its markup, so your app needs Tailwind in its build to turn them into CSS. If you do not use Tailwind, install [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md) instead: it has the same API and adds no classes, so you style it with `className`, CSS modules or inline styles, and it has an optional stylesheet with a plain look to start from.

## Tailwind CSS

The built-in classes need Tailwind 4.0.15 or later; Tailwind 3 is not supported. A minimal setup looks like:

```css
/* src/index.css (or your global stylesheet) */
@import 'tailwindcss';
@import 'react-mentions-ts/styles/tailwind.css';
```

The helper `react-mentions-ts/styles/tailwind.css` does two things. Its `@source "../dist";` directive lets Tailwind detect the library's utility classes inside `node_modules/react-mentions-ts/dist`. Its `@theme` block defines the colors those classes use, described under [Theme variables](#theme-variables). Import the helper rather than adding an `@source` of your own: without its colors the default classes have no color at all.

Without any stylesheet the input still works: the styles that keep mentions aligned with the text, and the screen-reader-only text, are inline styles. Only the look (colors, borders, spacing) comes from the Tailwind classes.

## Theme variables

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

The variables are read on the element that uses them and are not declared on `:root`, so you can set one on any ancestor, for example on a `.dark` container. Suggestions normally render in the input document's body, so they read their variables from there. Set shared variables on `:root` or `body`, or pass `suggestionsPortalHost={null}` to render suggestions next to the input. Suggestions also render next to the input when it is inside an open native modal dialog and no host resolves.

The [base stylesheet](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md#the-base-stylesheet) of `react-mentions-ts-core` uses the same variables and the same neutral colors.

## CSS class names

Assign a `className` prop to `MentionsInput`. All DOM nodes will receive derived class names:

```tsx
<MentionsInput className="mentions">
  <Mention className="mentions__mention" />
</MentionsInput>
```

For fine-grained control, the `classNames` prop exposes a slot for every internal element — `control`, `highlighter`, `input`, `suggestions`, `suggestionsList`, `suggestionItem`, `suggestionItemFocused`, `loadingIndicator`, the inline-suggestion slots, and more. See the `MentionsInputClassNames` type for the full list with descriptions.

Three slots also take a function of the slot's state:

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

## Overriding the default classes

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

Versions before 7.0.0-next.1 always merged with tailwind-merge. See [Migration](../migration/#styling-dependencies).

## Inline styles

```tsx
<MentionsInput style={customStyle}>
  <Mention style={mentionStyle} />
</MentionsInput>
```

## Caret-driven styling hooks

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

A mention stored as shown, such as a plain-text `@alice`, is drawn as plain text while the caret is inside it, so it has no `data-mention-selection=inside` state; `onMentionSelectionChange` still reports it.

See the "Caret mention states" demo (`demo/src/examples/MentionSelection.tsx`) for a complete example that combines styling with the `onMentionSelectionChange` callback.

## Inline autocomplete styling

When `suggestionsDisplay="inline"` is set, the component renders a ghost-text hint next to the caret instead of a dropdown overlay. The user accepts the suggestion with Tab, Enter, or the right arrow key. With Shift, Ctrl, Alt or Cmd held, the right arrow key accepts nothing: it extends the selection or moves the caret as usual. While the caret is inside a mention stored as shown, such as a plain-text `@alice`, a hint would cover the rest of it, so the suggestions list opens there instead, with the list's keys.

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

See [demo/src/examples/MentionSelection.tsx](https://github.com/hbmartin/react-mentions-ts/blob/master/demo/src/examples/MentionSelection.tsx) and [demo/src/examples/mentionsClassNames.ts](https://github.com/hbmartin/react-mentions-ts/blob/master/demo/src/examples/mentionsClassNames.ts) for full styling examples.

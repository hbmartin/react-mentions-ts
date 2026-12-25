---
title: Styling
description: Tailwind setup, class name slots, the class merger, inline styles, and caret-driven mention styling.
---

`react-mentions-ts` puts default **Tailwind utility classes** on its markup, so your app needs Tailwind in its build to turn them into CSS. If you do not use Tailwind, install [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md) instead: it has the same API and adds no classes, so you style it with `className`, CSS modules or inline styles.

## Tailwind CSS

The built-in classes need Tailwind 4; Tailwind 3 is not supported. A minimal setup looks like:

```css
/* src/index.css (or your global stylesheet) */
@import 'tailwindcss';
@import 'react-mentions-ts/styles/tailwind.css';
```

The helper `react-mentions-ts/styles/tailwind.css` only declares an `@source "../dist";` directive so Tailwind can detect the library's utility classes inside `node_modules/react-mentions-ts/dist`.

Without any stylesheet the input still works: the styles that keep mentions aligned with the text, and the screen-reader-only text, are inline styles. Only the look (colors, borders, spacing) comes from the Tailwind classes.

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

## Overriding the default classes

The classes you pass are added after the defaults. When one of yours sets the same property as a default, such as `rounded-sm` against the default `rounded-md` of a mention, both are on the element, and which one applies depends on the order of the rules in your generated CSS, not on the order of the classes.

To have your class replace the default it conflicts with, pass a class merger once on `MentionsInput`. `twMerge` from [tailwind-merge](https://github.com/dcastil/tailwind-merge) fits as it is:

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

See [demo/src/examples/MentionSelection.tsx](https://github.com/hbmartin/react-mentions-ts/blob/master/demo/src/examples/MentionSelection.tsx) and [demo/src/examples/mentionsClassNames.ts](https://github.com/hbmartin/react-mentions-ts/blob/master/demo/src/examples/mentionsClassNames.ts) for full styling examples.

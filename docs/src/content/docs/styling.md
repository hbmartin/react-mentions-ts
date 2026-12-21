---
title: Styling
description: Tailwind setup, class name slots, inline styles, and caret-driven mention styling.
---

react-mentions-ts ships its markup with **Tailwind utility classes**. Consumers should have Tailwind configured in their application build so these classes compile to real CSS. If you do not use Tailwind you can still provide your own styles via `className`, CSS modules, or inline styles.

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

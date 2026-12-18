# Changelog

All notable changes to this project. Versions follow [Semantic Versioning](https://semver.org/).

## 6.1.0

### Added

- `createPlainTextSerializer(trigger, { idPattern })` stores a mention as exactly what the person sees, such as `@alice`, with no hidden markup. A mention starts at the start of the text, after white space, or after an opening bracket or quote, so `bob@example.com` and `bob+@example.com` stay text. `insert` throws for an id that doesn't read back as the same mention (`john doe` reads back as `john`). Suggestions open only where a mention can start. A pick that would not read back as that mention, such as one running into the next word, changes nothing and reports nothing; picking an id the serializer refuses does the same and passes the error to `reportError`. Mentions stored this way are edited as ordinary text:
  - the caret can sit inside them, Backspace removes one character, and editing a handle suggests again;
  - picking a suggestion with the caret inside one replaces the whole mention, and with `suggestionsDisplay="inline"` the caret inside one shows the suggestions list rather than a hint;
  - changing or deleting one reports `trigger.type: 'input'` and does not call `onRemove`; picking still reports `'mention-add'` and calls `onAdd`;
  - while the caret is inside one it is drawn as plain text, without its classes or `data-mention-selection`.
- `createMarkupSerializer(markup, { idPattern, displayPattern })` takes a `RegExp` for what an id or display may contain. The pattern runs in Unicode mode and must not contain capturing groups, match an empty string, or use the `i`, `m`, `s` or `v` flags. A serializer's `id` (and so the `serializerId` in events) includes its patterns when given, as it does for a template that starts with `["`; otherwise it is the template. The id, the template and the plain-text start rule are kept when an app wraps a serializer as `{ ...serializer, insert }`: two `Mention`s may share a template with different patterns, changing a pattern reads the value again, and a default `Mention` that shares the template still gets its `|0` marker. A match where a pattern captures nothing, as a lookahead such as `(?=\.)` can, is not a mention.
- Uncontrolled mode: `MentionsInput` works without `value`, seeded by `defaultValue`. A `name` prop renders a hidden input carrying the markup value, so plain forms, React 19 form actions and form libraries receive it; a form reset restores `defaultValue`.
- `MentionsText` displays a stored markup value read-only, with the `parseMentionsMarkup` and `renderMentionsToReact` helpers behind it.
- Copy and cut also write a `text/html` payload, so mentions survive apps that drop the custom clipboard type.

### Fixed

- `react-mentions-ts/styles/tailwind.css` is in the exports map, with a types condition, so the import in the README resolves where exports maps are enforced. 6.0.0 shipped the file without exporting it.
- A placeholder at the end of a markup template, as in `createMarkupSerializer(':__id__')`, matched only one character (half of an emoji). It now matches a whole word in any script: letters, combining marks, digits and underscores. Serializer patterns run in Unicode mode.
  - **Migration:** a trailing id that is a symbol, such as `:+` or `:★`, matched before and no longer does. Pass a pattern for it: `createMarkupSerializer(':__id__', { idPattern: /[^\s:]+/ })`.
- `makeTriggerRegex(trigger, { ignoreAccents: true })` threw for triggers such as `#` or `,`.
- A pick is kept when what it inserted reads, in the new value, as that `Mention`'s mention with the picked id, or with the id its serializer reads from the inserted text alone (a template without `__id__`), or with any id when the inserted text alone reads as no mention; a pattern may depend on the text after the mention. Otherwise the pick changes nothing. After a pick the caret lands after everything it inserted as the input shows it, including text the serializer's `insert` adds around the markup and the appended space, with line breaks counted as the textarea or input keeps them, also when the serializer shows something other than the suggestion's display (a template without `__display__`, or plain text) and when the pick changes how the text after it reads.
- Pasting mention HTML whose plain-text copy has Windows line endings keeps the mentions.
- Text alignment and screen-reader text no longer depend on Tailwind. The styles that keep the input and its highlighter in line, and the visually hidden text, are inline styles now, so they hold with no stylesheet or with a stylesheet that does not generate the library's classes.
- The highlighter takes the input's border box (its position and size within the control), padding, border widths and `tab-size` along with its typography, and clips its text to that box. So padding, borders, margins or a font set only through `classNames.input` no longer misalign mentions, and without a stylesheet the highlighter wraps lines where the textarea does. The room the input's scrollbars take is added to the highlighter's padding on each side they take it from, including the left in a right-to-left textarea and both sides with `scrollbar-gutter: stable both-edges`. A class change that keeps the input's size, such as a new font, is picked up too.
- The suggestions list opens at the caret of an input with a thick border, and at the caret inside a plain-text mention rather than at its start. It stays at the caret when the `MentionsInput` scrolls or sits in a scaled ancestor, including in a custom portal host inside that ancestor; a portaled list is placed where the browser puts a fixed element in its host, measured with a hidden probe that page CSS can't restyle and that doesn't change the host's scrollbars, so a host that is a query container is no different from any other, and a scale close to 1 is kept. Above a scaled caret it ends one scaled line above it. It is as wide as the input; with `anchorMode="left"` it is pinned to the control's edge, past any input margin, and as wide as the control, in a portal or not.

### Changed

- **Compatibility:** any mention whose stored text equals what the input shows is edited as text, not only plain-text ones. So `createMarkupSerializer('@__id__')` with a `displayTransform` that puts the `@` back now reports deleting one as `trigger.type: 'input'` and no longer calls `onRemove` for it. To keep `onRemove`, store hidden markup around the display, as `@[__display__](__id__)` does.
- Inline styles that alignment depends on now win over the `style` prop: `position: relative` on `MentionsInput`, and on `Mention` its `display`, inherited font, transparent text color and zero padding (padding longhands such as `paddingLeft` are dropped too). A `style` that changed these broke alignment before.
- These classes are no longer emitted, replaced by inline styles: `relative` on the root; `relative block bg-transparent whitespace-pre-wrap break-words` on the input; `box-border w-full overflow-hidden text-start text-transparent pointer-events-none`, the font-inherit classes and the whitespace classes on the highlighter and its parts; `inline text-transparent p-0` and the font-inherit classes on mentions; `absolute inline-block pointer-events-none whitespace-pre z-[2]` on the inline suggestion; `sr-only` on its hidden prefix and the loading text. CSS that targeted them should target `data-slot` attributes instead. New slots: `root` (the `MentionsInput` wrapper), `mention`, `inline-suggestion-text`, `inline-suggestion-prefix` and `inline-suggestion-suffix`, alongside the existing `control`, `highlighter`, `input`, `inline-suggestion` and `suggestions`.
- The size check counts what an import really loads, `class-variance-authority`, `clsx` and `tailwind-merge` included (React excluded): about 32 kB gzipped for `MentionsInput` and `Mention`.

### Documentation

- All five peer dependencies are required. `class-variance-authority`, `clsx` and `tailwind-merge` were described as optional, but every import loads them.
- Tailwind 4 is the supported setup; the Tailwind 3 instructions were removed.

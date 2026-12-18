# Changelog

All notable changes to this project. Versions follow [Semantic Versioning](https://semver.org/).

## 6.1.0

### Added

- `createPlainTextSerializer(trigger, { idPattern })` stores a mention as exactly what the person sees, such as `@alice`, with no hidden markup. A trigger right after a letter, digit or underscore is not a mention, so `bob@example.com` stays text. Mentions stored this way are edited as ordinary text: the caret can sit inside them, Backspace removes one character, and editing a handle suggests again.
- `createMarkupSerializer(markup, { idPattern, displayPattern })` takes a `RegExp` for what an id or display may contain. The pattern must not contain capturing groups.
- Uncontrolled mode: `MentionsInput` works without `value`, seeded by `defaultValue`. A `name` prop renders a hidden input carrying the markup value, so plain forms, React 19 form actions and form libraries receive it; a form reset restores `defaultValue`.
- `MentionsText` displays a stored markup value read-only, with the `parseMentionsMarkup` and `renderMentionsToReact` helpers behind it.
- Copy and cut also write a `text/html` payload, so mentions survive apps that drop the custom clipboard type.

### Fixed

- `react-mentions-ts/styles/tailwind.css` is in the exports map, with a types condition, so the import in the README resolves where exports maps are enforced. 6.0.0 shipped the file without exporting it.
- A placeholder at the end of a markup template, as in `createMarkupSerializer(':__id__')`, matched only one character (half of an emoji). It now matches a whole word: letters, digits and underscores in any script. Serializer patterns run in Unicode mode.
- `makeTriggerRegex(trigger, { ignoreAccents: true })` threw for triggers such as `#` or `,`.
- After picking a suggestion, the caret lands at the end of what the input shows, also when the serializer shows something other than the suggestion's display (a template without `__display__`, or plain text).
- Pasting mention HTML whose plain-text copy has Windows line endings keeps the mentions.
- Text alignment and screen-reader text no longer depend on Tailwind. The styles that keep the input and its highlighter in line, and the visually hidden text, are inline styles now, so they hold with no stylesheet or with a stylesheet that does not generate the library's classes.
- The highlighter copies the input's padding, border widths, `box-sizing` and `tab-size` along with its typography, so padding or a font set only through `classNames.input` no longer misaligns mentions.

### Changed

- Inline styles that alignment depends on now win over the `style` prop: `position: relative` on `MentionsInput`, and on `Mention` its `display`, inherited font, transparent text color and zero padding. A `style` that changed these broke alignment before.
- These classes are no longer emitted, replaced by inline styles: `relative` on the root; `relative block bg-transparent whitespace-pre-wrap break-words` on the input; `text-start text-transparent pointer-events-none` and the whitespace classes on the highlighter and its parts; `inline text-transparent p-0` and the font-inherit classes on mentions; `absolute inline-block pointer-events-none whitespace-pre z-[2]` on the inline suggestion; `sr-only` on its hidden prefix and the loading text; `whitespace-pre-wrap` on `MentionsText`. CSS that targeted them should target `data-slot` attributes instead.
- The size check counts what an import really loads, `class-variance-authority`, `clsx` and `tailwind-merge` included (React excluded): about 31 kB gzipped for `MentionsInput` and `Mention`.

### Documentation

- All five peer dependencies are required. `class-variance-authority`, `clsx` and `tailwind-merge` were described as optional, but every import loads them.
- Tailwind 4 is the supported setup; the Tailwind 3 instructions were removed.

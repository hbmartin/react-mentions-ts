---
title: Accessibility
description: WAI-ARIA combobox semantics, expected screen-reader behavior, and the axe-core test suite.
---

`MentionsInput` implements the [WAI-ARIA editable combobox with list autocomplete pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/):

- The input has `role="combobox"` with `aria-autocomplete="list"` (or `"inline"` when `suggestionsDisplay="inline"`, except while the caret is inside a mention stored as shown, where the list opens instead), `aria-haspopup="listbox"`, and `aria-expanded` reflecting whether suggestions are open.
- The open suggestions overlay is a `role="listbox"` (labeled via `a11ySuggestionsListLabel`) referenced by `aria-controls`, and its focused `role="option"` is referenced by `aria-activedescendant`, so focus never leaves the input while navigating with the arrow keys.
- Inline autocomplete announces the current completion through a visually hidden live region referenced by `aria-describedby`. While a request is pending and there is no completion to show, the region says "Loading suggestions".
- Remember to give the input an accessible name — pass `aria-label` or associate a `<label>` yourself.

## Expected screen-reader behavior

Typing a trigger announces that a list is available; ArrowUp/ArrowDown announce each suggestion as it becomes active (via `aria-activedescendant`); Enter or Tab inserts the active suggestion, also with Shift or Alt held, except Shift+Tab, which moves focus back; Enter with Ctrl or ⌘ held inserts nothing and goes to your `onKeyDown`, for apps that send or save with it; Escape closes the list.

The highlighter, which draws the mentions behind the input, repeats the input's text and is hidden from assistive technology with `aria-hidden`, so the text is read once.

## Known deviation

In multiline mode the ARIA-in-HTML spec disallows an explicit role on `<textarea>`, but the combobox role is required for the `aria-expanded`/`aria-controls`/`aria-activedescendant` wiring above and is well supported by screen readers (axe-core rates it minor). Single-line mode (`singleLine`) renders an `<input type="text">` and is fully conformant.

These invariants are enforced by the axe-core suite in [`packages/core/tests/MentionsInputA11y.spec.tsx`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/tests/MentionsInputA11y.spec.tsx), which validates the closed, open-overlay, inline-autocomplete, and form states.

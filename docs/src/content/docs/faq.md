---
title: FAQ & Gotchas
description: Common issues and how to resolve them.
---

## My Tailwind classes aren't applying to the library's DOM

Tailwind 4 only generates utilities it finds in your source. Import `react-mentions-ts/styles/tailwind.css`, which adds an `@source` pointing at the library's `dist` and defines the colors of the default classes. See [Styling](../styling/).

## The caret or highlighted mentions look misaligned inside a scroll container

The highlighter behind the textarea copies the textarea's box, font, padding and border widths, and copies them again when the textarea's size, class or style changes. Style the textarea through `classNames.input`; font, padding or border widths set on `classNames.highlighter` are replaced. A style change that reaches the textarea some other way without resizing it, such as a font size set on an ancestor, is picked up at the next edit. The "Scrollable Composer" demo shows a working setup inside a scroll container.

## I'm getting a "document is not defined" error during SSR

In Next.js App Router, add `'use client'` to any file that imports `MentionsInput`. The component itself guards against missing browser globals, but the module must only execute on the client for event listeners to attach correctly.

## My custom `trigger` RegExp isn't matching

Three rules: (1) do not include the global `/g` flag — the internal clone shares `lastIndex` and will skip matches; (2) anchor with `$` so it only matches at the cursor position; (3) expose exactly two capture groups — the first for trigger + query (e.g. `@mention`), the second for the query alone (e.g. `mention`). If you just need spaces or accent-insensitivity, use [`makeTriggerRegex`](../advanced/#maketriggerregex) instead of rolling your own.

## Can a name or an id hold `]` or `)`?

With the default template `@[__display__](__id__)`, a name can hold `[` and `]` in pairs, as in `Price [USD]` or `items[0]`, and `(` or `)`. It can't hold `](`, nor brackets that don't pair up once it holds a `]`: `a] b`, `[[x]]` and `a [b] [c` are refused. An id can hold `]`, and is read up to the first `)`, so it can't hold one. Picking a suggestion whose name or id can't be stored inserts nothing, rather than store markup that reads back as something else; pass [`onRejectedPick`](../advanced/#picks-that-cant-be-stored) to be told, and to tell the person. To store such names and ids, pass a `displayPattern` or an `idPattern` to [`createMarkupSerializer`](../advanced/#createmarkupserializer), switch to a template that can't collide with them, or write a `MentionSerializer` that encodes the reserved characters, as in [Custom serializer for IDs containing `)`](../advanced/#custom-serializer-for-ids-containing-).

## Async requests aren't cancelling

You must forward the `signal` from `MentionSearchContext` into `fetch` (or your HTTP client's equivalent). Without it, stale responses will race and overwrite the active query's results.

## Does native undo (Ctrl+Z / Cmd+Z) work?

Partially — and this is a platform limitation of DOM inputs, not something the library can override. Undo works per keystroke for plain typing, but whenever the value is rewritten programmatically (selecting a suggestion, `insertText()`, or an external `value` change), the browser invalidates the textarea's undo stack, so Ctrl+Z right after inserting a mention is a no-op. What the library does guarantee — enforced by the browser test suite — is that undo/redo can never desynchronize the markup value from the visible text or leave a partially-deleted mention. If your app needs full undo/redo across mention insertions, keep a history of markup values in your own state and restore them via the `value` prop.

## What happens to mentions on copy & paste?

Copying or cutting a selection writes three clipboard flavors: `text/plain` (the visible text), `text/react-mentions` (the raw markup), and `text/html` (mentions as `<strong data-mention-id>` elements, with the raw markup carried on a wrapper attribute). Pasting into another `MentionsInput` restores full mention structure — via the custom type when available, or the HTML payload when an app strips custom clipboard types. Pasting into other applications gets the plain text or styled HTML. This also works inside a shadow root.

To handle a copy, cut or paste yourself, call both `event.preventDefault()` and `event.stopPropagation()` in `onCopy`, `onCut` or `onPaste`. Without `stopPropagation()`, `MentionsInput` handles the event after your handler. Inside a shadow root, `MentionsInput` handles the event at the root. Capture listeners run first, and so do React handlers on the editor and its ancestors in the same React tree, also on an ancestor outside the root when the editor is portalled into it. A native listener outside the root that the event bubbles up to runs afterwards, and so does a React handler there from another React root, such as the one that renders the shadow host. It finds `event.defaultPrevented` set when `MentionsInput` handled the event, and can only stop the event from going further. In `onMentionsChange`, the change's `nativeEvent.target` is the input. Keep it from there if you need it later: once the event is over, browsers differ in what the target is.

## Does `MentionsInput` work inside a shadow root?

Yes, in an open or a closed one, also when it's portalled into one. Two cases aren't covered when a listener moves the editor while an event is on its way — move the editor before or after the event instead:

- A capture listener moves the editor out of a closed shadow root during a `beforeinput`, and a listener on the way then stops that event. `MentionsInput` then can't tell what a replacement that doesn't name the text it replaces, such as a spelling correction, replaced, and can lose part of it.
- A capture listener moves the editor into or out of a slot's fallback content during a copy, cut or paste. Moved out, `MentionsInput` can miss the event. Moved in, it can handle the event before a handler that would have stopped it. When a handler of the same event first shows `MentionsInput` in an `<Activity>`, any listener that moves the editor there — or moves it to another root before a bubble listener shows it — can have the same effect.

## `onBlur` isn't firing with the expected signature

The native `onBlur` is unchanged. For the library-specific callback that also reports whether focus moved to a suggestion, use `onMentionBlur(event, clickedSuggestion)`.

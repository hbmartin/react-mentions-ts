# v7 architecture · Editing mentions in a native control

Keep the markup string as the value the app owns. Internally, parse it into an immutable document, project that document into the mounted control, and bind each edit and suggestion to the text and selection it saw. A React render can use those values directly. No second editable copy of the document lives in a store.

**The central v7 change is that triggers see only control text.** A single-line input has one query prefix at the caret, even when the stored string contains a thousand hidden line breaks. Editing still preserves the underlying markup. This lets us retire the hidden-caret search, its 64-step limit and per-child remembered read positions.

The declarations below are compile-checked design sketches. The [engine source](../../../packages/core/src/engine) and [public types](../../../packages/core/src/types.ts) define the implementation. See [the migration guide](migration.md) for breaking changes.

## A map of the internal API

| Contract                         | Owns                                                                              | Takes no responsibility for                |
| -------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------ |
| [document.ts](document.ts)       | `parse`, `project`, offset conversion, `resolveRange`, `selected`                 | User intent, providers, DOM events         |
| [edits.ts](edits.ts)             | `edit`, `accept`, `copy`, native change inference, shared splice, mention removal | React, callback delivery, focus            |
| [suggestions.ts](suggestions.ts) | `readQueries`, `transition`, `present`, `isCurrentRow`                            | Network, timers, DOM nodes                 |
| [adapter.ts](adapter.ts)         | `reconcile`, `eventFor`, measurement inputs and `place`                           | Parsing, query matching, request execution |
| [examples.ts](examples.ts)       | Compile-only call sites and type errors that must stay errors                     | Runtime correctness                        |

```text
                 value + definitions
                         │ parse
                      Document ───────────────────────────► MentionsText
                         │ project(mounted control)
                      Projection ─────────────────────────► Highlighter
                         │ + selection
                       Frame ───────► readQueries ───────► sessions
                         │                                   │
      native / paste / cut / insertText                row + live context
                         │ edit                              │ accept
                         └───────────► apply ◄───────────────┘
                                         │
                                   EditResult
                                         │ changed only
                      onMentionsChange + owner reconciliation
```

The diagram shows dependencies. React keeps the current value owner, selection and suggestion state in their existing branches. No engine object needs to be mounted or exported. Use `pnpm exec tsc -p docs/architecture/v7` to check the contracts without React types or the DOM library.

## 1. A document has two coordinate systems

[Terms in the glossary](../../../GLOSSARY.md#values) apply throughout. Offsets count UTF-16 code units and ranges are half-open. Only `positions` returns an inclusive interval of possible boundaries. The internal `Stored`, `Plain` and `Control` number types prevent accidental cross-use. Validate finite, integral, ordered, in-bounds offsets at the adapter and serializer boundaries. A brand identifies the coordinate system. The owning frame identifies the version.

`parse(value, definitions)` calls each serializer's `findAll` once on the whole string. Validate nonempty, exact slices and IDs. Sort by start, then longest match, then stable kind in code-unit order. Keep the first non-overlapping match and fill the gaps with text spans. For a tie, changing child order must leave stored content unchanged. Duplicate kinds are configuration errors. A malformed custom match is a configuration error at binding time and a rejected operation during editing.

For each accepted occurrence, run its transform once. Compare its stored slice with the transformed display **before** control normalization. Equal strings give character editing, even for a markup serializer. Every other occurrence is atomic, even when its stored and displayed lengths happen to agree. Build the plain-text and ID values during this walk. Store text spans as offsets into the two strings and reuse occurrence objects in `mentions`. Treat an empty document as zero spans with boundary zero.

Here the same document contains a person written with the default template and a name written with a plain-text serializer.

```text
Markup      @[Ada](7) @alice
Plain       Ada @alice
ID value    7 alice
```

| Span       | Stored   | Plain   | Editing |
| ---------- | -------- | ------- | ------- |
| Person 7   | [0, 9)   | [0, 3)  | Atomic  |
| Space      | [9, 10)  | [3, 4)  | Text    |
| Name alice | [10, 16) | [4, 10) | Text    |

Prepare definitions once at the React child boundary. A definition's kind, serializer reference and transform reference determine parse equivalence. Use canonical built-ins for unchanged shorthand. Treat custom definitions as immutable. Separate trigger, provider and visual props so a new rendering callback or data page cannot invalidate this document. Keep at most the committed document and one proposed successor per input. Arbitrary lookarounds and overlapping serializers make a full candidate parse the safe starting point.

## 2. The control adds a third coordinate system

`project(doc, kind)` walks the **whole** plain-text value. A textarea folds CRLF and CR to LF. An input removes CR and LF. The mounted element decides, including custom inputs. Before mount use the declared mode. A change of control kind reprojects without reparsing.

Keep sorted break records only for altered runs. Each record holds the plain and control ranges. Outside them, the difference between the preceding record's endpoints is the cumulative shift. Inside a dropped run, every boundary maps to the same control point. A folded CRLF has one visible unit, assigned to the CR, even across spans. With no breaks, the projection reuses the string. Binary-search the sorted spans and break records for point lookups. For highlighter output, walk them together and slice `view.text` at each projected span boundary.

`resolveRange(view, range, purpose)` is the only operation choosing between ambiguous positions. At a shared boundary, prefer an atomic edge over a point strictly inside that atom. In a textarea, normally choose the boundary after the whole CRLF. When free text ends with CR and a following atomic display starts with LF, the atom's left edge takes precedence over its interior. If LF is its entire display, apply the hidden-atom rule below. In an input, “late” means after the dropped breaks and “early” means before them.

| Purpose   | Collapsed                                               | Nonempty                                                         |
| --------- | ------------------------------------------------------- | ---------------------------------------------------------------- |
| Selection | Last possible point                                     | Start late, end early. Preserve partial coverage for `selected`. |
| Edit      | Last possible point. Inside an atom, replace that atom. | Start late, end early, then widen any partially touched atom.    |
| Query     | Reject a caret inside an atom                           | Start late, end early. Reject any range crossing an atom.        |

For selection the plain range describes actual coverage. The stored range encloses the corresponding whole markup where necessary. For edits both ranges describe the widened operation. An atom with an empty or completely hidden display is a barrier. An insertion at its sole visible point goes after it, a range ending there excludes it, and a range spanning both sides includes it. Never invert a collapsed range. Copy and cut with no selected characters are no-ops. A deletion that leaves an input no text, once widened to whole atoms, takes the whole value with the breaks and hidden atoms it dropped, so an input that shows nothing holds nothing, and a cut puts that whole value on the rich clipboard formats while `text/plain` keeps the visible selection and the HTML body shows it grown to whole atoms, with the breaks it hides inside, as for a copy. Pasting it back restores the value, except that free-text CR and CRLF become LF, as in any paste. An edit that writes text, or a deletion that leaves some, keeps those beside it.

For `@[Ada](7) @a\n\nZ` the input holds `Ada @aZ`. Control offset 6 maps to plain boundaries 6 through 8. A match of `@a` covers control [4, 6) and stored [10, 12). A new insertion at that caret starts at stored offset 14. The matcher never needs to try three prefixes. An edit already knows its precise stored insertion end. Use it directly for the forward mapping.

## 3. One operation changes text

Only the React adapter handles native events and clipboard formats. It captures the **before** frame and calls either `edit(before, intent)` or `accept(current, suggestions, row)`. Both lead to the same private `apply(before, replacement)`. A pick is deliberately absent from `Intent`.

| Source                                   | How it produces a replacement                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typing, deletion, undo, autocorrect, IME | Compare old control text and the new native value. Prefer the replacement implied by the before and after selections and native data when it reconstructs the new text. Otherwise trim equal prefix and suffix around the change, preferring the window nearest the old selection for repeated text. |
| Cut                                      | Copy the resolved selection and replace its edit range with an empty string.                                                                                                                                                                                                                         |
| Paste, `insertText`                      | Use the current DOM selection. Accept the custom clipboard fragment or matching HTML payload, otherwise plain text. Preserve serialized content. Normalize free-text CRLF and CR to LF as in 6.1.                                                                                                    |
| Pick                                     | Resolve a live row, call the definition's serializer, and optionally append a space. Use the validated query's stored replacement range.                                                                                                                                                             |

### Applying a replacement

Capture the DOM selection on `beforeinput` for the current element and projection. Validate the observed ranges, insertion data and resulting string before accepting that history. Rich copy walks the original spans, preserving the context that allowed the serializer to recognize them.

A folded CRLF can enclose empty atomic mentions. One contiguous public replacement still describes the edit. Carry the protected stored slices into the replacement and use their new offsets when accounting for removals. For example, deleting the displayed newline in `x\r@[Hidden](7)\nZ` preserves `x@[Hidden](7)Z` when that mention displays as empty. Use a stored start within one document to distinguish occurrences with the same plain start. Resolve their renderers by kind in the current child order.

1. Validate the target against the before frame. For native text infer the change **before** widening to whole atoms. Allow a no-op. Never reconstruct the entire markup by diffing display labels.
2. Splice the exact stored target. Preserve IDs, templates and transformed displays. At a textarea seam where a surviving free-text CR would consume a newly adjacent LF intended as a second break, insert a guard LF before the second break. An existing pair stays folded across invisible insertions. Count a new guard in the splice. When a folded break contains invisible atoms, carry them in order before the replacement. This uses the same affinity as a collapsed caret and keeps continued typing contiguous. Never add one for a CR in a removed atom or alter a serializer's payload.
3. Parse the complete candidate once. For a pick, require an occurrence of the requested kind at precisely the insertion-relative bounds with the expected decoded ID. A nonmatching or refused pick has no document effects. A serializer exception reaches the adapter as a rejection.
4. Project the candidate. Map the actual stored insertion end through the new document, using the end edge inside an atom and exact offsets in text. Keep the native after-selection if its control text and selection already agree. Otherwise request restoration against this candidate only.
5. Identify surviving atomic occurrences by unchanged stored slices, their positions shifted by the splice, kind and decoded identity. A duplicate elsewhere cannot hide a removal. An occurrence outside the splice can disappear if its surrounding context changed. Mention text edited character by character contributes no atomic removal.
6. Return `changed`, `unchanged` or `rejected`. Only `changed` has an event payload. A validated pick closes suggestions even when the exact same bytes are already stored. This accepts the interaction without emitting a change or trapping the next Tab. Other changes refresh them from the new frame unless composition is active. A stale acceptance leaves native key handling available and cannot affect a newer session.

Copy uses the exact visible selection for `text/plain` and the enclosing stored range for the markup and HTML flavors. Cut writes those same payloads before applying the replacement, with the stored range that it removes as the markup. The HTML wrapper records where the copied text starts in what its markup shows, when that isn't the start. A paste carries the candidate markup only after the adapter has decoded the custom flavor or verified the HTML: under one of the control projections, the plain flavor must be at that offset, with nothing shown beside it but the rest of the atoms its ends are in. The imperative handle reads the mounted selection even when blurred. A missing control, disabled input or read-only input cannot initiate a mutation.

**Worked pick.** At `@al|ice` the ordinary trigger matches [0, 3). The caret is inside the same kind's mention stored as shown and the match begins at its start. Extend the replacement to [0, 6), and show the overlay even in inline mode. Choosing alan writes `@alan`, yields inserted [0, 5), leaves the caret at 5 and reports a pick with no atomic removal. A different kind's match never inherits this extension.

**Worked cut.** Select `d` in `Ada!` stored as `@[Ada](7)!`. The selected range is [1, 2) in the control. The edit covers [0, 9) in storage. The new document contains `!`, the caret is 0, the cause stays cut and `removedAtomic` contains person 7. The old selection start would have incorrectly put the caret after the exclamation point.

## 4. A valid query and a live request are different things

Each active input has one ordered map of sessions keyed by mention kind. Each session owns its query, item list and one of five phases. A page cursor exists only where it can be used. The request object itself is the cancellation and completion token. No global counter, separate results map or read-caret ref is needed.

### Reading a query

1. Return no queries during composition, without a focused caret, or for a range selection. A caret strictly inside an atomic display is ineligible. The effective display mode follows the current frame, including the overlay fallback inside a mention stored as shown.
2. Slice control text from the end of the last preceding atomic occurrence to the caret. Test each prepared trigger once on this prefix in child display order. Compile regex triggers once with the indices flag `d` and without `g` or `y`. Use group 1's actual indices and group 2's query text. Require a match ending at the caret and a nonempty replacement capture within the prefix. Repeated substrings make `indexOf` ambiguous.
3. In inline mode group 1 must end at the caret. In overlay mode it may end earlier, as when punctuation is required but excluded from replacement. Map that capture through `resolveRange(..., 'query')`, check the serializer's optional start rule against storage and apply the same-kind whole-name extension. Store both the matched control range and the final stored range.
4. Bind the resulting queries to this context. Reuse the frame until its document, control kind or selection changes. Normalize rules by kind, trigger source and flags, data-source identity and options. Renderer props do not affect them. A changed source gets a fresh session. A new wrapper object around equivalent rules does not.

### Transition and acceptance

An effect may reenter the editor through a synchronous provider or an abort listener. Check the live request for its kind immediately before starting each effect as well as on completion. Detaching the control ends the active interaction even when the new element has the same tag. Bind reset to the current form, and release a pending press on pointer cancellation or release.

Render the ordered rows directly. A custom container can withhold the list. Only a mounted list can own the combobox's option IDs and receive a keyboard pick. For static search, fold the search keys and map both match edges into the original display for highlighting. Literal Unicode triggers can require Unicode regex matching independently of accent folding.

`transition(state, action)` returns the next state and a list of request starts or cancellations. Install the state before executing effects, outside render and React state updaters. The adapter owns a map from request objects to timers and abort controllers. Normalize arrays, synchronous results, promises and thrown errors at this boundary. Only provider execution is debounced. Abort on cancellation or unmount.

| Action                          | State change                                                                                                                                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Observe a new edit or selection | Cancel disappeared or superseded queries. Reuse unchanged work. When the same source refreshes the same trigger at the same start, carry over its rows and bind them to the **new** query. Do not carry an old page cursor.                                                 |
| Observe an external replacement | A closed state stays closed. For an active input, recompute eligible queries against the new frame. Discard unrelated sessions. A semantically identical query may reuse delivered rows after rebinding its range. Cancel any request tied to a superseded query.           |
| Resolve or fail                 | Accept only the request identical to the current phase's request for that kind. Replace first-page results or append a page. Keep sibling sessions and existing rows on page error. A first-page failure drops that session's retained rows.                                |
| More                            | Only for an overlay with a next cursor or a failed page to retry. A paging session ignores another request for more.                                                                                                                                                        |
| Focus or move                   | Use kind and typed item ID for focus. Deduplicate a page stream by that key, keeping the first position. Until navigation, follow the first eligible row. When a navigated item disappears, focus moves to the first eligible item and stays there if the old item returns. |
| Escape or close                 | In overlay mode cancel everything, including a pending first page with zero rows. Escape in inline mode advances from the actual hint shown. Explicit close always cancels everything.                                                                                      |

`present(current, state)` first checks that the session context still describes the live frame, rules and mode. If any differ it returns closed immediately. This guard also applies before a pending external observation has run. Compute the inline suffix and announcement together. The overlay's actual mounted list and focused row supply the only valid ARIA targets. A loading or error status alone has no active descendant.

`accept(current, state, row)` is shared by Enter, Tab, inline ArrowRight and pointer selection. Shift+Tab, and ArrowRight with any modifier, keep their native meaning. When the serializer refuses the pick, dismiss the query at that caret, so a selection echo cannot reopen it, and only then report the error, whose handler can edit the text and open another. A plain key is then spent, unless `rejectedPickKey` is `native`; a key with a modifier goes on. Call `isCurrentRow` to verify the live context, query object identity and item membership. Inline acceptance requires the shown hint. Keyboard overlay acceptance uses the focused row. A pointer may choose another currently visible row. Preserve the selection and capture the pressed query and item on pointer-down. Validate those identities again on click, including when a keyed element was reused. A focus change alone leaves the gesture valid. Only then call the serializer and the shared edit operation. A stale row cannot cancel a newer request.

| Sequence                                                     | Required result                                                                                               |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `@Al` → Alice visible → parent sets `xyz` → Enter            | The old row fails the context check even though both carets equal 3. No pick. Native Enter remains available. |
| `@` → paste `c\rd` in a textarea → Enter                     | The new prefix ends on the next line. No old query can replace the original `@`.                              |
| `@a` → Escape while loading → late Alice response            | Closed state has no matching request. No rows appear.                                                         |
| `@a` → Alpha visible → `@ab` pending → choose retained Alpha | The newly rendered row replaces [0, 3). A queued click on the old row fails.                                  |

## 5. Ownership at the React boundary

`MentionsInput` prepares children, reads the owner value and composes the existing input and view branches. Keep the DOM element, in-flight requests, composition tracking and proposed selection in refs. Keep the uncontrolled value and user-visible selection, results and geometry in local React state. No broad context or public engine subscription is necessary.

**The synchronous edit path** captures the before frame, runs the operation, and on change records one pending proposal before invoking callbacks. Set the uncontrolled value if applicable. Notify `onMentionsChange` synchronously once via `eventFor`. Native `onChange` still receives the original native-input React event. Never replay callbacks from reconciliation. Hand the query action to the suggestion adapter, which may prepare work for the proposed frame. Results remain subject to the live frame guard.

A synchronous sequence of imperative commands on the same element uses the preceding proposal's projection and caret. Each event reports the immediately preceding string. Only the last proposal survives for comparison with the next owner commit. An external replacement or rejection discards the speculative caret. A nested command supersedes its caller's query observation. A failing `canStart` makes only that rule ineligible and cannot interrupt event delivery.

**The owner path** runs pure `reconcile(previous, pending, incoming)` during render. Use the returned frame for both control and highlighter. In the commit phase publish that frame to event handlers and consume only the proposal observed by that render. Abandoned renders consume nothing.

| Result  | Condition and consequence                                                                                                                                                                                                                                                                                                           |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Echo    | Owner returns the proposed value with equivalent definitions and mounted kind against the same base. Reuse the proposed frame. Write a requested caret once, while the element and selection are still current.                                                                                                                     |
| Reuse   | No pending change and equivalent inputs. Keep the existing frame. A genuine selection event can replace the selection without parsing.                                                                                                                                                                                              |
| Reject  | The next owner commit retained the old value despite a proposal. Drop its caret and queries. Recover the accepted control text.                                                                                                                                                                                                     |
| Replace | Initial mount, transformed value, changed definition or control kind, or a proposal with the wrong base. Reuse the document if possible, reproject if necessary, and read the actual selection at commit. When the owner changed the value of a proposal with the right base, first write the caret beside the same text, as below. |

**A changed value keeps the caret** when one side of it survives. Compare the proposed control text with the new one in any letter case. If what followed the caret still ends the new text, the caret goes before it. Otherwise, if what preceded it still starts the new text, the caret goes after it. Carry both ends of a range, or neither. Write nothing during composition, for a value equal to the proposal or its base, or when the element or selection is no longer current. An owner that sets its own selection in a layout effect runs later and wins. With neither side left, the browser's caret stands and development builds warn once.

A delayed echo after rejection is an external replacement. An uncontrolled form reset restores the default as an external value and closes sessions, even when the string is unchanged. Ignore the native selection echo of a just-applied pick or dismissal until the caret or text actually changes. A real move can query again. An external invalidation may cancel work at commit. It must never leave stale rows actionable during render.

**Composition** uses the same input path synchronously with the tracked composition selection. While composing, suspend queries and leave Enter to the IME. When a widened edit requires caret repair, update the tracked range from the applied splice. On composition end, observe the latest synchronized frame once. Deduplicate a trailing identical input. If the DOM ran ahead of the owner, keep it out of suggestion matching until the two agree. Preserve native undo consistency without introducing a second undo history.

**Layout** consumes projected spans, selection and the active presentation. Keep DOM reads, the portal probe, scroll sync and auto-resize in [the layout layer](../../../packages/core/src/MentionsInputLayout.ts) and [measurement bridge](../../../packages/core/src/MeasurementBridge.tsx). Measure the caret, control, input and viewport in viewport pixels. Perform flip and clipping there, then subtract the target origin and divide by the target scale once. `place` handles the overlay. Inline placement uses the same measured caret and its own typography. Drop queued measurements whose frame, target, content or mode changed. The layout pass reads the committed marker after box and scroll synchronization, in the same pass as placement. A later highlighter sample can invalidate placement if the coordinates moved, but never supplies a cached position for a different frame. Scroll alone does not reset the textarea height. For below-caret placement, changing rows within the same mounted list leaves the anchor unchanged. Above and automatic placement depend on the current list height. A focus-only change with the same row sizes should not remeasure the list.

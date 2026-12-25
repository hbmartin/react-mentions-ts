# Property-based testing of react-mentions-ts 6.0.0: findings

This suite was written against the `6.0.0` tag as a bug-hunt benchmark. 6.1.0 fixed a number of bugs in 6.0.0, and the question was how many of them property-based testing finds without being told where to look. It records what it finds and fixes nothing: no file under `src/` was changed.

The suite has since been ported to master's 7.0.0 API and rerun there. See [On master (7.0.0)](#on-master-700): 21 of the 23 bugs are fixed (4 in 6.1.0, 17 in 7.0.0), one was still present and is now fixed (PBT-009), one became the documented contract (PBT-014), and the port found four new ones (PBT-024 to PBT-027).

To keep the benchmark honest:

- Properties come from the contract (README, types, JSDoc, existing specs), never from the 6.1 diff.
- Generators are generic: full Unicode, graphemes, all ASCII punctuation, CRLF, CR and LF. They do not single out `#`, emoji or any other input a known fix touches.
- An input class is excluded from a general property only after a failure in it was seen, minimised and pinned.
- Documented limitations are out of scope. README's FAQ says IDs containing `)` or `]` corrupt the default markup ("Custom serializer for IDs containing `)`"), so the round-trip generators avoid the template's terminators.

## The four layers

| Layer                 | Where                                                  | Runs in                           | What it checks                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1, pure functions    | `tests/property/*.property.spec.ts`                    | `pnpm test` (jsdom)               | Serializer round trips, trigger regexes, plain text and index mapping, `applyChangeToValue`, editing helpers, query state, the utils. Each is checked against an independent reference.                                           |
| L2, model in jsdom    | `tests/property/model/`                                | `pnpm test`                       | `fc.commands` sequences (type, delete, select, pick, Escape, paste, cut, `insertText`, parent reset) against a pure editor model, with invariants after every step. Also async provider races under `fc.scheduler`.               |
| L3, model in Chromium | `tests/browser/MentionsInput.model.browser.test.tsx`   | `pnpm test:browser:property`      | The same model driven by real keys, IME composition, keyless text (the handle, and CDP `insertText` as dictation sends it) and paste. Adds a layout oracle: a mirror of the textarea that places the caret where Chrome draws it. |
| Bombadil              | `bombadil/mentions.spec.ts`, page `demo/bombadil.html` | `pnpm test:bombadil` (local only) | Black-box exploration of 13 fixtures with temporal properties: the DOM, the ARIA combobox, the values `onMentionsChange` reports, layout, and loading.                                                                            |

## Running and reproducing

| Command                                                   | What it does                                                                                                                                                                                                                                                      |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:property`                                      | L1 and L2 at 100 runs per property (`FC_NUM_RUNS` changes that).                                                                                                                                                                                                  |
| `pnpm test:property:deep`                                 | The same at 5000 runs, on 4 workers, with a 60 s test timeout that `propertyTimeout` never goes below.                                                                                                                                                            |
| `pnpm test:browser:property`                              | L3, at 25 runs (`FC_BROWSER_NUM_RUNS` changes that).                                                                                                                                                                                                              |
| `pnpm test:bombadil [--fixture id]... [--fuzz] [--smoke]` | Bombadil, 2 minutes per fixture or 30 seconds with `--smoke` (`BOMBADIL_TIME` changes that), on port 3033, with its own Vite, or this checkout's (see below). Traces go to `report/bombadil/<time>/`. Open one with `pnpm exec bombadil browser inspect <trace>`. |
| `pnpm typecheck:bombadil`                                 | Typechecks the Bombadil specs and the harness page. The specs import `.ts` files, so they have their own `bombadil/tsconfig.json`.                                                                                                                                |

Bombadil runs on Linux (x64 or arm64) and on Apple Silicon macOS: `@antithesishq/bombadil` 0.9.0 ships binaries for those only, not for Windows or Intel macOS, and the runner says so before it starts. It also needs a Chromium, Playwright's or the one `CHROME` names, and Node 22.18 or later, which runs the fixtures file as TypeScript. The runner reuses a server on port 3033 only when its harness page names this checkout (`demo/vite.config.ts` adds the name in development). Otherwise it starts Vite and stops it afterwards. Anything else on the port is an error, and so is a Vite that exits or never serves the page, with Vite's output.

The server, the runner's check and the browser all use `127.0.0.1`, because `localhost` can be two servers, one on IPv4 and one on IPv6.

A run counts as clean only when its trace says so. It fails when Bombadil reports a violation but no trace names one, when a trace cannot be read or was cut off, when a run of a `--fuzz` campaign failed, when a campaign stopped before its time limit (a browser that did not start leaves no trace), and when the page is not the fixture the runner asked for (`fixtureMounts`). The runner names that fixture in a cookie, because the page picks its own from the URL. `--smoke` first checks that `fixtureMounts` refuses another fixture. It then fails unless the trace shows typed text reaching React, ArrowLeft moving the caret and ArrowDown moving the active option, so a run that never reached the editor, or ended too early, does not pass.

Every known bug is pinned by a `knownBug(...)` test. That is an expected failure (`it.fails`) that replays its minimised counterexample. When a fix lands, the pin turns red and should be deleted.

| Switch                              | Effect                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PBT_SHOW_KNOWN_BUGS=1`             | Runs the pins as ordinary tests, so each shows its failure. Example: `PBT_SHOW_KNOWN_BUGS=1 pnpm test:property -t PBT-024`.                                                                                                                                                                                                                                      |
| `PBT_INCLUDE_KNOWN_BUGS=1`          | Turns off every exclusion, so the general properties search the known bugs' input classes too. It also opens Bombadil's page with `strict=1`, which turns off any known-bug gate (none on 7.0.0).                                                                                                                                                                |
| `FC_SEED`, `FC_PATH`, `FC_NUM_RUNS` | Replay an L1 failure. They apply to every selected property, and a path fits only the one that printed it, so name that one: `FC_SEED=… FC_PATH=… pnpm test:property -t '<failing test>'`. A seed and path replay only with the same run count and the same generators. Some generators changed after a seed below was found, so the pin is the reliable replay. |
| `FC_REPLAY_PATH`                    | Also replays an L2 or L3 failure of an `fc.commands` model with them: copy the replayPath from the `/*replayPath="…"*/` comment after the counterexample's command list. The async suggestions property runs under `fc.scheduler` and has no command path, so its seed and path are enough.                                                                      |
| `FC_VERBOSE=1`, `PBT_STATS=1`       | Print fast-check's run details, and the L2 step mix.                                                                                                                                                                                                                                                                                                             |

An `fc.commands` failure (L2 or L3) replays by seed only with `FC_REPLAY_PATH` as well, and only while the commands and generators stay the same. Each pin calls `replay(fixture, ...commands)`, which runs the steps directly and skips their `check()` guards.

## Findings

| ID      | Bug                                                                                                                        | Found by                 | 6.1.0 / 7.0.0 (master)                                |
| ------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------- |
| PBT-001 | A trailing placeholder reads one UTF-16 code unit                                                                          | L1                       | Fixed in 6.1.0                                        |
| PBT-002 | `$&`, `` $` ``, `$'` and `$$` in an id or display act as `String.replace` patterns                                         | L1, Bombadil             | Fixed in 7.0.0                                        |
| PBT-003 | An id containing `__display__` gets the display substituted in                                                             | L1                       | Fixed in 7.0.0                                        |
| PBT-004 | `makeTriggerRegex(t, { ignoreAccents: true })` throws for `#`, `-`, `,`, …                                                 | L1, Bombadil             | Fixed in 6.1.0                                        |
| PBT-005 | An astral trigger blocks queries that share a surrogate with it                                                            | L1                       | Fixed in 7.0.0                                        |
| PBT-006 | Cut with nothing selected, caret inside a mention, removes the mention                                                     | L1                       | Fixed in 7.0.0                                        |
| PBT-007 | After an edit that removes a mention, the caret can land past the inserted text                                            | L1                       | Fixed in 7.0.0                                        |
| PBT-008 | After cutting from inside a mention, the caret is not where the text was                                                   | L1                       | Fixed in 7.0.0                                        |
| PBT-009 | `mergeDeep` and `omit` drop an own `__proto__` key and set the prototype instead                                           | L1                       | Fixed after 7.0.0                                     |
| PBT-010 | `getSubstringIndex` returns `undefined` with `ignoreAccents` when both texts fold to empty                                 | L1                       | Fixed in 7.0.0                                        |
| PBT-011 | Case-insensitive `getSubstringIndex` counts in the lowercased text, so `İ` shifts a match                                  | L1                       | Fixed in 7.0.0, except PBT-024                        |
| PBT-012 | With `ignoreAccents`, a highlight spans the query's length, not the matched text                                           | L1                       | Fixed in 7.0.0                                        |
| PBT-013 | With no options listed, `aria-controls` and `aria-activedescendant` name missing elements                                  | L2                       | Fixed in 7.0.0                                        |
| PBT-014 | In `singleLine` mode, paste and `insertText` store line breaks the `<input>` cannot show                                   | L2, Bombadil             | The 7.0.0 contract: the input hides kept breaks       |
| PBT-015 | After a pick, the caret moves by the display's length, not by the text the input shows                                     | L2, L3, Bombadil         | Fixed in 6.1.0                                        |
| PBT-016 | When the parent replaces `value`, the open list keeps old suggestions and Enter overwrites the new text                    | L2                       | Fixed in 7.0.0                                        |
| PBT-017 | The highlighter copies the input's font but not its padding and border                                                     | L3, Bombadil             | Fixed in 6.1.0                                        |
| PBT-018 | After keyless text or a click that collapses a range, React's owed select event refreshes the list from the old text       | L3, Bombadil             | Fixed in 7.0.0                                        |
| PBT-019 | A paste leaves an open list as it was                                                                                      | Bombadil, then L3        | Fixed in 7.0.0                                        |
| PBT-020 | When the list opens after a caret move, the overlay is painted at the old caret for a frame or two                         | Bombadil, then L3        | Fixed in 7.0.0                                        |
| PBT-021 | Deleting into a mention from its start or from before it loses the caret, which jumps to the end of the text               | Bombadil, then L2, L3    | Fixed in 7.0.0                                        |
| PBT-022 | Escape does nothing while the list shows only its loading status, so the results open it anyway                            | Contract review, then L2 | Fixed in 7.0.0                                        |
| PBT-023 | After Delete empties the last line of a scrolled textarea, the highlighter sits a line above the input until the next edit | Bombadil, then L3        | Fixed in 7.0.0, the last cases just before its beta   |
| PBT-024 | After a case fold that changes length (`İ`), a query that starts with a combining mark is reported at the base letter      | L1                       | **New in 7.0.0 port**; what is left of PBT-011        |
| PBT-025 | Pasting or `insertText` of the same text over a selection leaves the selection in place                                    | L3, then L2              | **Regression in 7.0.0**; fixed after 7.0.0            |
| PBT-026 | On a single-line input, a hidden line break outlives every visible character, and select-all plus Delete cannot remove it  | Bombadil, then L1        | **New in 7.0.0**; via PBT-014's contract; since fixed |
| PBT-027 | A line break that comes to follow a mention whose display ends with CR folds into it, so the textarea does not show it     | L1                       | **New in 7.0.0**; not a regression                    |

"Fixed in 7.0.0" means the ported pin passes on master and the general property passes with the bug's exclusion turned off. Master's own tests replay several of these counterexamples (`tests/V7Boundaries.spec.tsx`, `tests/browser/V7Boundaries.browser.test.tsx`, `EditorSessions` and `EditorInvariants`), so the 7.0.0 work was aimed at them; the port checks that the fixes hold beyond the exact replays.

### PBT-001 A trailing placeholder reads one code unit

- **Property.** `serializer.property.spec.ts`: "findAll reads back exactly what insert wrote". Found with seed -2083958716, path `1:0:0:0:1:0:0:0:0:0:0:0:0:0:0:0:0:1:1:1`.
- **Counterexample.** With the template `!__display__!__id__`, id `10` and display `a`, `findAll` reads the id back as `1`. A template ending in `:__id__` splits an emoji id.
- **Pins.** "a trailing **id** reads one code unit" and "a trailing **id** splits an emoji".

### PBT-002 Replacement patterns in an id or display

- **Property.** `serializer.property.spec.ts`: "insert places the id and display verbatim". Seed -1906432262, path `3:0:0:0:0:0:1:0:0:2`.
- **Counterexample.** With the template `!__display__!__id__`, id `$'` and display `''`, `insert` returns `!!`. `makeMentionsMarkup` passes the values to `String.replace` as replacement strings.
- **Bombadil.** The `dollar-names` fixture violates `pickInsertsMention`. Its names contain `$&`.
- **Pins.** "a display of $' is read as a pattern" and "a display of $& round-trips".

### PBT-003 `__display__` inside an id

- **Property.** Same as PBT-002. Seed -444090037, path `62:0:0:0:0:2:1:1:3`.
- **Counterexample.** With the template `!__id__!__display__` and id `__display__`, the output is `!!__display__`: the id's text was replaced too.
- **Pin.** "an id containing **display** keeps it".

### PBT-004 Trigger regexes with `ignoreAccents`

- **Property.** `regex.property.spec.ts`: "builds a regex for any trigger and options". Seed 130147398, path `88:0:1`.
- **Counterexample.** `makeTriggerRegex('#', { ignoreAccents: true })` throws `SyntaxError: Invalid escape`. `escapeRegex` writes `\#`, `\-` and `\,`, which the `u` flag rejects. A related counterexample: `escapeRegex('\r')` under `u` (seed 748868058).
- **Bombadil.** The `hash-accents` fixture fails at its first render, under `noUncaughtExceptions`.
- **Pins.** `makeTriggerRegex('#' | '-' | ',', { ignoreAccents })` and "an escaped carriage return under the u flag".

### PBT-005 Astral triggers

- **Property.** `regex.property.spec.ts`: "captures the trigger and query when the trigger starts the text or follows white space". Seed -271963312, path `348:0:5:1:0:4:1:1:2:2`.
- **Counterexample.** With trigger `🐀` and query `😀`, there is no match. Without `ignoreAccents` the regex has no `u` flag, so its character class works on surrogate halves.
- **Pin.** "an emoji trigger with an emoji query".

### PBT-006 Cut without a selection

- **Property.** `editing.property.spec.ts`: "after a cut the caret is where the removed text was". Seed -645682848.
- **Counterexample.** With "Alice" as a mention and a collapsed selection at 1, a cut removes the whole mention. `handleCut` has no guard for a collapsed selection.
- **Pin.** "cut with the caret inside a mention".

### PBT-007 Caret after an edit that removes a mention

- **Property.** `editing.property.spec.ts`: "after typing or deleting, the caret is right after the inserted text". Seed -1283046511, path `9:68`.
- **Counterexample.** With the mention "Alice" and the caret between `c` and `e`, typing `x` removes the mention and leaves the caret at 5, where 1 was expected.
- **Pin.** "typing before the last character of a mention". L2 and L3 leave this input class out while the bug is active.

### PBT-008 Caret after a cut from inside a mention

- **Property.** Same as PBT-006, in the same discovery run.
- **Counterexample.** With "Alice" + " and Bob", cutting `[2, 9]` leaves the caret at 2, where 0 was expected.
- **Pin.** "cut from inside a mention to past its end".

### PBT-009 `__proto__` keys

- **Property.** `helpers.property.spec.ts`: "mergeDeep merges like the reference" (seed 1150030917, path `0:0:1:1`) and "omit …" (seed 441336333, path `41:1:1:1`).
- **Counterexample.** `mergeDeep({}, { ['__proto__']: … })` and `omit({ ['__proto__']: false })` lose the own key and set the result's prototype instead.
- **Pins.** "mergeDeep keeps an own **proto** key from the source" and "omit keeps an own **proto** key".
- **Fix (after 7.0.0).** `omit` writes each kept key with `Object.defineProperty`, so an own `__proto__` stays an own key. Nothing used `mergeDeep`, so it and its properties are gone. The omit pin is an ordinary example now, and the key generator includes `__proto__` again.

### PBT-010 `getSubstringIndex` returns `undefined`

- **Property.** `helpers.property.spec.ts`: "finds the needle". Seed 39028854, path `49`.
- **Counterexample.** `('', '', ignoreAccents)` returns `undefined`, not a number. The default filter then keeps an item whose highlight is `{ start: undefined, end: NaN }`.
- **Pins.** "an empty query in an empty display" and "an empty query in a display of combining marks".

### PBT-011 Case folding changes lengths

- **Property.** Same as PBT-010. Seed 158026226, path `561:27:3:3:3`.
- **Counterexample.** In `İlker Ayşe`, the query `ay` is found one code unit too far right. `'İ'.toLowerCase()` is two code units.
- **Pin.** "a query after İ in the display".

### PBT-012 Accent-insensitive highlights

- **Property.** `dataProvider.property.spec.ts`: "each highlight covers the matched part". Seed -1721124560.
- **Counterexample.** With the display `Franc\u0327ois` (decomposed ç) and the query `ço`, the highlight covers `c` and stops before the combining mark and `o`.
- **Bombadil.** Not found. On the `accents` fixture it takes a keyless query with a combining mark against a composed name, such as `Ce\u0301` against `Céline`. The fixture's names have no combining mark inside a word, and two short runs never typed such a query.
- **Pin.** "a decomposed ç in the display, a composed one in the query".

### PBT-013 ARIA references with no options

- **Property.** The L2 invariant that `aria-controls` and `aria-activedescendant` name existing elements of the right role.
- **Counterexample.** With the value `@zz` and the caret at 3, the list has no options, but the input still names a listbox and an option that are not in the document.
- **Pin.** "a query that matches nothing" (`MentionsInput.model.spec.tsx`). At 6.0.0, Bombadil's `controlsNamesListbox` and `activeDescendantNamesSelectedOption` skipped this case unless `strict=1`; on 7.0.0 they check it.

### PBT-014 Line breaks in a single-line input

- **Property.** The L2 invariant that the input shows `getPlainText(value)`.
- **Counterexample.** On a `singleLine` input, `insertText('\n')` or pasting `x\r\ny` after `a` stores a line break. The `<input>` drops it, so the value and the input disagree.
- **Bombadil.** On the `single-line` fixture, pasting `a\r\nb` violates `changeMatchesInput` and `highlighterShowsInputText`.
- **Pins.** "insertText("\n") into a single-line input" and "pasting two lines into a single-line input".

### PBT-015 Caret after a pick when the input shows something other than the display

- **Property.** The L2 and L3 invariant "after a pick the caret is right after what was inserted". Also Bombadil's `pickInsertsMention` on the `no-display-template` fixture.
- **Counterexample.** With the markup `@<__id__>` (the input shows `@alice`), type `@` and pick Alice Smith with Enter. The caret moves by `Alice Smith`'s length and lands past the end. In Chrome, a click pick does the same: the caret is at 6 where 5 was expected.
- **Pins.** "picking Alice Smith with the markup @<**id**>" (L2) and "a click on Alice Smith with the markup @<**id**>" (L3).

### PBT-016 Stale list after the parent replaces `value`

- **Property.** The L2 invariant that an open list matches the current query, checked after an `ExternalReset` command.
- **Counterexample.** Type `@Al` so the list is open, then have the parent set the value to `xyz`. The list stays open with Alice. Enter then replaces `xyz` with a mention.
- **Pins.** "the list after the parent sets xyz" and "Enter after the parent sets xyz keeps xyz".

### PBT-017 The highlighter ignores the input's padding and border

- **Property.** The L3 layout oracle, on a fixture that styles `classNames.input` with padding 11px 15px, a 7px border and Courier 18/26. Found on the first L3 run (seed 1506272415): `[Fixture(one @ mention, styledInput), Keys("@")]`.
- **Counterexamples.**
  - The caret marker drifts by (−22, −18), which is the padding plus the border.
  - After two Enters, the highlighter scrolls to 4 while the input scrolls to 12.
  - The overlay opens 18px above the caret's line.
- **Not reproduced.** A thick border on the control (`classNames.control`) is clean in L3 and in Bombadil's `control-border` fixture.
- **Bombadil.** The `styled-input` fixture violates `highlighterMirrorsInputBox` from its first state, and `highlighterScrollsWithInput` once the text needs a second line.
- **Pins.** "padding and border on classNames.input", "scrolling two lines down" and "the overlay under a 7px input border".

### PBT-018 An owed select event

React fires `onSelect` at the next keydown, keyup or mouseup after the selection changes. Text that arrives without key events does not trigger it at the time; the event fires later, at the next key press. That covers the `insertText` handle, dictation, emoji pickers and CDP `Input.insertText`, which is what Bombadil's `TypeText` sends. When the owed event arrives, it reaches `syncSelectionFromInput('select')`. That function re-queries even when the selection has not changed, and it reads the DOM before React commits whatever the key just did. Effects:

- **A click that collapses a selected range owes one too.** Chrome collapses the range after `mouseup` and `click`, because a press on a selection might start a drag. React checked the selection at `mouseup` and saw the range. Select `x @` with Shift+Home, then click at the end: the list opens, and the next Escape is undone. A lone Shift press first pays the debt, and Escape then works. Bombadil found this on `control-border` once `escapeClosesList` watched every open list.
- **Escape is undone.** After `insertText('@')`, Escape closes the list and the owed event reopens it.
- **The arrow-key focus resets.** After `insertText('@l')`, ArrowDown and Enter pick the first option (Alice Smith) rather than the second (Céline Jõe).
- **A pick that leaves the caret in place keeps the list open.** Dictate `@Bo`, then press Tab: Bob is inserted, but the list still offers Bob. `@Bo` and `Bob` are the same length, so no `selectionchange` corrects it. The next Enter writes a second mention into the first, and the input shows `Bobob](bob)` where `Bob` and a line break were expected. Typing the same keys works. Bombadil found this with `@李小` → `李小龍` on the `auto-resize` fixture.
- **Under a parent that re-renders on keydown,** dictating ` @` and pressing Enter leaves the caret at 4, inside the new mention, where 14 was expected. The first Bombadil harness recorded keys with a React `onKeyDownCapture` state update and hit exactly this. The harness now records keys with native listeners and stays out of React.

L3 found the first two effects (seed 7). Bombadil found the other two and the click trigger, and L3 then pinned them.

- **Pins.** "Escape right after insertText("@")", "Escape after a click that collapses a selected range", "ArrowDown and Enter right after insertText("@l")", "ArrowDown and Enter right after dictating "@l"", "Tab after dictating "@Bo", then Enter" and "Enter right after dictating " @", under a parent that re-renders on keydown".
- **Gates while the bug was active (6.0.0; all removed on 7.0.0).**
  - L3 skipped arrow picks while an event was owed. It also stopped checking the list after Escape and after a pick that left the caret in place.
  - Bombadil's page recorded the input's selection at each keydown, keyup and mouseup, the moments React checks it. A select event counted as owed after keyless text, or when the selection had moved since that record.
  - Outside strict mode, Bombadil did not press Enter or Tab on an open list while one was owed.
  - Outside strict mode, Bombadil's `arrowKeysMoveActiveOption` and `escapeClosesList` skipped the step while one was owed.

### PBT-019 A paste leaves the list stale

- **Found by.** Bombadil: `optionsMatchQuery` on `default`, after `paste("c\rd")` following ` @`.
- **Counterexample.** In Chrome, type `@`, paste `c\rd`, then press Enter. The value becomes `@[Alice](alice)c\nd`: the pick replaced the old query, not the pasted text. `handlePaste` neither refreshes nor clears the suggestions.
- **Why L2 missed it.** jsdom hides it: the L2 harness's `selectionchange` closes the list after the paste.
- **L3.** The new `PasteCommand` dispatches a real `ClipboardEvent`. It checks nothing about the list after a paste while the bug is active.
- **Pin.** "pasting "c\rd" after "@"" (L3).
- **Bombadil.** At 6.0.0, outside strict mode, it pasted only while the list was closed. On 7.0.0 it pastes either way.

### PBT-020 The overlay lags the caret

- **Found by.** Bombadil: `overlayAtCaret`, after a click collapsed a selection that crossed a line break.
- **Counterexample.** With `ab⏎cd @Al⏎f xyz` and the caret at the end, ArrowUp moves the caret into the query on line 2. The overlay is painted one line low (+24px) for two frames, then moves.
- **Pin.** "the first frame after ArrowUp moves into a query". It samples overlay placement from inside the page, starting at the keydown, because `userEvent` returns after those frames are gone.
- **Bombadil.** At 6.0.0, outside strict mode, `overlayAtCaret` gave the overlay 200 ms to reach the caret. On 7.0.0 it must be there from the first frame.

### PBT-021 Deleting into a mention loses the caret

- **Found by.** Bombadil: `deletingRemovesWholeMention` on `default`. The fixture's text was `Dee 👍🏽vQZhSZ`, with the caret at 0 before the mention. Delete removed the mention as it should, but left the caret at 6 where 0 was expected.
- **Cause.** `applyInputChangeToMentionsValue` (`src/MentionsInputEditing.ts:149-158`) puts the caret back only when the caret after the browser's edit lies strictly inside a mention. A deletion that starts at a mention's start, or in the text before it, still removes the mention. Nothing restores the caret, so React's controlled update moves it to the end of the text.
- **Chrome examples.**
  - Delete before `Bob` in `ab Bobxyz` leaves the caret at 6; 3 was expected.
  - Backspace over `@` and the first letter of the mention after it leaves the caret at the end.
  - Backspace at or inside a mention's end, and Delete inside a mention, are correct.
- **A relaxation that hid it.** L2 and L3 had relaxed the caret for every deletion that touched a mention, under PBT-007. PBT-007 is about typing. Narrowing the deletion relaxation to this bug's exact condition (`deletionLosesCaret` in `tests/property/arbitraries/edits.ts`) passes 600 L2 runs and 2 × 200 L3 runs.
- **Pins.** "Delete with the caret before Bob in "Bobxyz"" and "Backspace over "@" and the first letter of the mention after it" (L2), and "Delete before Bob in "ab Bobxyz"" (L3). A first L2 pin passed by accident: with no text after the mention, the end of the text was also the right place.
- **Bombadil.** At 6.0.0, outside strict mode, `deletingRemovesWholeMention` checked the value after Delete at a mention's start, but not the caret. On 7.0.0 it checks both.

### PBT-022 Escape while loading

- **Found by.** The contract review in Bombadil's guide: a separate reviewer read the README and the example tests, but not the suite. The bug was then confirmed in Chrome, 4 of 4 times, on the `async` fixture: type `@a`, press Escape while the results load, and they appear about 800 ms later.
- **Contract.** README's keyboard support says Escape closes the list. `tests/MentionsInput.spec.tsx:1341` ("keeps suggestions cleared when a late page result resolves after escape") pins the same intent for later pages.
- **Cause.** `handleKeyDown` (`src/MentionsInput.tsx:196`) returns early while no suggestions are listed, so Escape on a list that shows only its loading status never clears the query.
- **L2.** The async race model now presses Escape. With `PBT_INCLUDE_KNOWN_BUGS=1` it finds this bug by itself.
- **Pin.** "Escape while the first results for "@a" load" (`asyncSuggestions.model.spec.tsx`).
- **Bombadil.** `escapeClosesList` watches any open list. At 6.0.0, outside strict mode, it skipped one that showed no options; on 7.0.0 it does not.
- **A pitfall found on the way.** The race model typed with `fireEvent.change` alone. To React that is keyless text, so every Escape met PBT-018's owed select event. It now sends a keyup after each change, as a keyboard does.

### PBT-023 Delete that empties the last line

- **Found by.** Bombadil, as a `highlighterScrollsWithInput` violation on `accents`, in the final all-fixture run. The trace showed the input at scrollTop 20 and the highlighter at 0, right after Delete removed the only character of the last line.
- **Chrome examples.** With three lines, the last one `@`, Home then Delete leaves the input at 20 and the highlighter at 0. With five lines it leaves them at 68 and 48. Both elements still report the same scroll height. The highlighter stays off until the next edit; a keystroke puts it back.
- **Not affected.** Delete that leaves the last line non-empty, Delete on a middle line, and Backspace that empties the last line all keep the two in step.
- **Cause.** While Chrome deletes the text, it scrolls the input up a line, and back to the caret once the `input` event is over. The commit in that event copied the position in between, and dropped the scroll sync that the edit had asked for in the next frame. Nothing copied it again: the input ends where it started, so no scroll event fires, and the caret stays where it was, so the `selectionchange` handler does nothing.
- **Fix.** The pinned case, five lines in a box of three, passed on 7.0.0 because Chrome had put the input back before the commit, so this was listed as fixed. L3 then failed on master with `\n\n@` and Delete before the `@` (seed -1042029868, path `3:0:0:0:6:5:7:8:8`), and four lines in a box of three failed too. Now a commit that copies the scroll position copies it again in the next frame, before it paints.
- **Pin.** "Delete the only character of the last line" (L3). L3 relaxes only the scroll check, only after a forward deletion that runs from a line start to the end of the text.
- **Bombadil.** At 6.0.0, outside strict mode, Delete was not offered while the caret started a last line of one grapheme. On 7.0.0 it is.

### DOC-1 The README's rendering example

README.md:366 says "the user sees plain text (`Hey @Walter White, are you there?`)". With the default markup and display, the input shows `Hey Walter White, are you there?`, without the `@`: the example test at `tests/MentionsInput.spec.tsx:1653` expects `plainTextValue` to be `'Alpha'` for `@[Alpha](alpha)`, and every Bombadil trace agrees. The code matches the tests, so the README is the thing to correct. Corrected after 7.0.0.

### PBT-024 A combining-mark query after a length-changing case fold

- **Property.** `helpers.property.spec.ts`: "finds the needle where it is". With PBT-011's exclusion turned off on 7.0.0.
- **Counterexample.** `getSubstringIndex('İe\u0301', '\u0301')` returns 1, the `e`; the mark is at 2. Without the `İ`, or with a needle that starts with a letter, the index is right.
- **Cause.** `findSubstring` walks clusters (`\P{M}\p{M}*`) to map a folded match back, so a match that starts at a mark snaps to its cluster's base. The walk runs only when folding changed the length.
- **Impact.** Very low: a typed query rarely starts with a combining mark. Not a regression; 6.0 was wrong for any match after `İ` (PBT-011).
- **Pin.** "a combining-mark query after İ is reported at the base letter".

### PBT-025 A same-text paste keeps the selection

- **Found by.** L3 at seeds 7 and 1506272415, then reproduced in L2.
- **Counterexample.** With value `x@y`, select the `@` (`[1, 2]`) and paste `@`, or call `insertText('@')`. The selection stays `[1, 2]`; `[2, 2]` was expected, as for any other text.
- **Cause.** `apply()` in `src/engine/edits.ts` returns `unchanged` when the new value equals the old one. The paste handler has already called `preventDefault()`, and `commit` in `src/useMentionsEditing.ts` does not move the selection for `unchanged`.
- **6.0.0.** `applyInsertTextToMentionsValue` always set a collapsed selection after the inserted text, so this is a regression. Minor: the value is right, only the caret is.
- **Pins.** "pasting "@" over a selected "@"" and "insertText("@") over a selected "@"" (L2). L2 and L3 relax only a non-collapsed selection whose result equals the current value (`sameTextKeepsSelection` in `harness.tsx`).
- **Fix (after 7.0.0).** `apply()` returns `unchanged` with the caret after the inserted text when that differs from the selection, and `commit` puts it there and reads the queries as for any other paste, with no `onMentionsChange`. It does neither when an `onPaste` handler has made an edit of its own, whose caret stands, and it leaves the list closed when the input has lost focus. The pins replay as ordinary tests, and L1, L2 and L3 check the caret after every same-text paste or `insertText` again.

### PBT-026 A hidden line break outlives the text

- **Found by.** Bombadil on `single-line`, then pinned with the engine in L1.
- **Counterexample.** On a single-line input, type `a` and paste `c\rd`: the value is `ac\nd`, the input shows `acd`. Backspace three times: the input is empty, and `onMentionsChange` reports `"\n"`. Further Backspace, Delete, or select-all plus Delete change nothing; typing `x` gives `"\nx"`. Select-all plus Delete on `ab\n` also leaves `"\n"`.
- **Cause.** In single-line mode `boundary()` in `src/engine/document.ts` puts a range's end before a dropped break and its start after it, so a deletion that ends or starts at a hidden break never takes it. Once the control text is empty, every later edit is `unchanged`.
- **Contract.** README "Upgrading to v7" and `docs/architecture/v7/migration.md` say a single-line input hides line breaks. They do not say the person cannot delete them, or that an input that shows nothing submits a value. A composer that checks for an empty value, or a `required` form field, sees content the person cannot see or remove.
- **6.0.0.** Shares PBT-014's root (6.0 stored the breaks too), but the unremovable state comes from 7.0.0's projection.
- **Pins.** "Backspace over every character of "ac\nd"" and "select all and Delete on "ab\n"" (`editing.property.spec.ts`).
- **Fix (after 7.0.0).** In a single-line input, a deletion that leaves no visible text once grown to whole mentions takes the whole value, hidden breaks and hidden mentions included. A first version applied this to any edit, so typing over all the text of `@[Hidden](7)\nold\n` (mention 7 hidden) dropped the mention, and a cut put only the visible text on the clipboard. Now typing, a paste or `insertText` keeps the hidden content, a cut puts what it removes on the rich formats (and records where the copied text starts in it, so the HTML alone restores a cut that grew to a whole mention), and a property writes text over everything the input shows and checks the hidden pieces at either side survive. An edit that leaves some text keeps the hidden breaks beside it, as before, so deleting the `Z` in `@aZ` with `@a\nZ\n` stored still keeps both breaks. Checking before the edit grows was not enough: Backspace into the last visible mention of `\n@[Ada](1)` left `"\n"`. The pins are ordinary examples now. Two properties cover it: deleting everything the input shows, in any order and any ranges, leaves an empty value; and deleting part of it keeps every stored byte outside the grown range.

### PBT-027 A line break folds into a mention's CR

- **Found by.** L1, once the edit properties stopped skipping values with CR: "an edit keeps every stored CR outside its range", and the cut-then-paste round trip.
- **Counterexample.** With `@[a\r](1)` (the default markup, display `a\r`), press Enter right after the mention: the value is `@[a\r](1)\n`, and the textarea shows `a\n`, one break instead of two. Backspace over the `X` in `@[a\r](1)X\nb` does the same: the textarea shows `a\nb`.
- **Cause.** The guard LF (`docs/architecture/v7/README.md` section 3, step 2) is inserted only when the CR before the edit is in free text. A mention's display that ends with CR, followed by a new LF, projects as one CRLF.
- **6.0.0.** The same Enter turns `@[a\r](1)` into `\n\n` and loses the mention; 6.0 had no CR handling. Not a regression.
- **Impact.** Very low: a display that ends with CR is rare. The stored value is what the person typed; only the textarea hides one break.
- **Pins.** "Enter after "@[a\r](1)"" and "Backspace over the "X" in "@[a\r](1)X\nb"" (`editing.property.spec.ts`). The edit properties exclude only an edit that puts an LF right after a mention's CR, which random values never sampled.

## Bombadil fixtures

Each fixture is one URL: `demo/bombadil.html?fixture=<id>`. `expected` in `demo/src/bombadil/fixtures.ts` maps each fixture's known bugs to the properties they violate. The runner reports any other violation as new. On 7.0.0 every fixture is clean, strict mode included, so every `expected` map is empty; the column below is what each showed at 6.0.0.

| Fixture               | Setup                                                             | Known bugs it shows                           |
| --------------------- | ----------------------------------------------------------------- | --------------------------------------------- |
| `default`             | `@` people                                                        | none                                          |
| `multi-trigger`       | `@` people, `#` tags with `appendSpaceOnAdd`                      | none                                          |
| `accents`             | `ignoreAccents`                                                   | PBT-012 can be reached, but has not been seen |
| `hash-accents`        | `#` with `ignoreAccents`                                          | PBT-004 (the page fails to render)            |
| `no-display-template` | markup `@<__id__>`                                                | PBT-015                                       |
| `allow-space`         | `allowSpaceInQuery`                                               | none                                          |
| `single-line`         | `singleLine` with `allowSpaceInQuery`                             | PBT-014                                       |
| `auto-resize`         | `autoResize`                                                      | none                                          |
| `async`               | a provider with 0–600 ms random delays that honours `AbortSignal` | none                                          |
| `inline`              | `suggestionsDisplay="inline"`                                     | none                                          |
| `styled-input`        | padding, border and Courier on `classNames.input`                 | PBT-017                                       |
| `control-border`      | a 9px border on `classNames.control`                              | none                                          |
| `dollar-names`        | names containing `$&`                                             | PBT-002                                       |

The spec types text both ways:

- **With key presses** (`PressKey`): letters, digits, spaces and the triggers. It completes names drawn from the page's own data, so it can reach every option.
- **Keylessly** (`TypeText`): mention queries built from the same names, plus ASCII and Unicode text.

It also sends:

- editing and navigation keys, with and without Shift
- pastes of CRLF, CR and LF
- clicks
- waits
- page reloads

## Scorecard

The 6.0.0 bugs that the 6.1.0 release notes describe, and whether the suite found them without being pointed at them:

| 6.1.0 fix                                                                         | Found?       | By                                                                                           |
| --------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------- |
| `makeTriggerRegex(t, { ignoreAccents: true })` throws for `#`, `,`, `-`           | Yes: PBT-004 | L1, then Bombadil `hash-accents`                                                             |
| A trailing placeholder (`:__id__`) matches one code unit                          | Yes: PBT-001 | L1                                                                                           |
| The caret is wrong after a pick when the shown text differs from the display      | Yes: PBT-015 | L2, L3, then Bombadil `no-display-template`                                                  |
| The highlighter is misaligned under padding, border or font on `classNames.input` | Yes: PBT-017 | L3, then Bombadil `styled-input`                                                             |
| The overlay is off the caret under a thick border                                 | Partly       | L3 found it for a border on the input, as part of PBT-017. A border on the control is clean. |
| CRLF handling on paste                                                            | No           | L1's CRLF/LF equivalence and the paste commands all pass on 6.0.0                            |

That is 4 of 6 fully, plus one partly. The suite also found 19 bugs that are not in the 6.1.0 notes, and one documentation error (DOC-1). Of those bugs, at least 9 are present on master and 5 more are likely present.

Who found what:

| Finder          | Bugs                                                                                                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1              | 12 (PBT-001 to PBT-012), all functions with no DOM                                                                                                                                                                                |
| L2              | 4 (PBT-013 to PBT-016)                                                                                                                                                                                                            |
| L3              | 2 (PBT-017, PBT-018)                                                                                                                                                                                                              |
| Bombadil        | 4 that no fast-check layer had found (PBT-019, PBT-020, PBT-021, PBT-023). It also found the two PBT-018 effects the L3 model had not reached, and from the outside PBT-002, -004, -014, -015 and -017. It did not reach PBT-012. |
| Contract review | 1 (PBT-022), and DOC-1. This is the reviewer that Bombadil's guide asks for, and it worked from the contract alone.                                                                                                               |

## Do the properties have teeth?

Three one-line mutants of `src/utils/applyChangeToValue.ts` were run against `tests/property`. A scratch Vitest config served each mutant at load time, so no file changed.

| Mutant                                                                                 | 100 runs            | 5000 runs    |
| -------------------------------------------------------------------------------------- | ------------------- | ------------ |
| The splice end maps to a mention's start, not its end                                  | Killed by L1 and L2 | Killed       |
| An edit removes a mention only when both of its ends fall inside one (`&&` for `\|\|`) | Killed by L1 and L2 | Killed       |
| A collapsed Delete forgets how much it deleted                                         | Survives            | Killed by L1 |

The third mutant is nearly equivalent. Its splice removes nothing, so the plain text no longer matches the input, and the auto-correction path re-derives the edit by diffing prefixes and suffixes. That diff gives the same answer unless it is ambiguous: when the deleted character equals the next one, as with `a` before a mention whose display starts with `a`, or when the deletion splits a surrogate pair (the counterexample the 5000-run suite found). Run `pnpm test:property:deep` before trusting a change to the editing code.

## Lessons for whoever extends this

- **Harnesses must be neutral.**
  - A parent that updates React state on keydown changes MentionsInput's behaviour (PBT-018's Enter variant). Probes should record with native listeners and DOM attributes.
  - The Bombadil page also reloads when a file changes during a run, instead of hot-patching, which once ran `createRoot` twice.
- **jsdom hides some bugs.**
  - It has no layout (PBT-017, PBT-020).
  - It has no owed select event from real typing (PBT-018). A bare `fireEvent.change`, though, is keyless text and does owe one.
  - Its `selectionchange` timing differs from Chrome's, which hid PBT-019.
- **Synthetic events need their whole sequence.**
  - An IME commit without the final keyup leaves React a select event owed, and that produced a false PBT-018.
  - L3's composition step sends keydown 229, the composition events and keyup.
- **Oracles need mutants.**
  - The overlay check was vacuous until a +3px mutant showed that it searched the container, while the overlay is portaled to the body.
  - `aria-busy` lives on the overlay, not the input.
  - An `<input>` lays text out like `white-space: pre` whatever its computed value.
  - The overlay is a fixed width, shifted to fit its container. So "spans the caret", not "starts at the caret", is the contract.
- **A relaxation must not be wider than its bug.** Relaxing the caret for every deletion that touches a mention, under PBT-007 (a typing bug), hid PBT-021 until the relaxation was narrowed. Write each exclusion as the bug's exact condition.
- **Check a pin on the bug-free path.** Run the same assertion without the bug's trigger and confirm it passes. A pin can fail for a reason unrelated to its bug, or, like PBT-021's first L2 pin, pass by accident.
- **Read the trace before believing a violation.** Bombadil's states record the action that led to each one. `bombadil trace <file> --json` with the extractors' snapshots usually shows whether the harness or the library is at fault.

## On master (7.0.0)

The port to master's 7.0.0 API changed no file under `src/`.

**Results.** L1 and L2: 13 files, 71 passed, 9 expected failures (PBT-009 and PBT-024 to PBT-027), at 100 and at 5000 runs. L3 passes at 25 and 100 runs, and at 200 runs for seeds 7, 11, 42, 2026 and 1506272415. Every Bombadil fixture is clean for one minute each, relaxed and strict. With `PBT_INCLUDE_KNOWN_BUGS=1`, only the still-active bugs' input classes fail, so the exclusions hide nothing else.

**API mapping.**

| 6.0                                                 | 7.0.0                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `markup` prop, `displayTransform` prop              | `definition: { kind, serializer, displayTransform }`; kinds must differ               |
| `serializer.id`                                     | gone: config cases carry their templates                                              |
| `insert()` returns a string                         | `{ markup, mention, expectedId }`                                                     |
| `getMentions`, `getMentionsAndPlainText`            | `parse()`: `occurrences` with `kind`, `stored` and `plain` ranges, and `spans`        |
| `mapPlainTextIndex` START / END                     | `toStored` / `toPlain` with bias `start` / `end`; NULL and the batch API are gone     |
| `applyChangeToValue`, `MentionsInputEditing`        | `edit(frame, intent)` with `input`, `insert-text`, `paste`, `cut`; `copy(frame)`      |
| `MentionsInputQueryState` helpers                   | the `transition(state, action)` reducer in `src/engine/suggestions.ts`                |
| `onMentionsChange(value, plain, mentions, trigger)` | one change event with `cause`, `replaced`, `inserted`, `mentions` and `removedAtomic` |

**Contract changes the generators follow.**

- A placeholder that ends its template reads one word in any script (`\p{L}\p{M}\p{N}\p{Pc}` and the joiners). Generated ids and displays for such placeholders are words, and no word follows such a mention.
- A mention whose markup is exactly what it shows is edited as text (`editing: 'text'`), not removed whole.
- A single-line input hides the line breaks the value keeps (PBT-014). The L2 model still leaves line breaks out of single-line scenarios.
- Children that share a trigger need definitions; the generators give them distinct kinds and 6.0's `|N` serializers, as the v7 codemod does.

**Concerns that are not pinned as bugs.**

- **A trailing placeholder absorbs a following word.** With `#__id__`, typing `x` right after `#news` stores `#newsx`: a different mention, reported in `removedAtomic`. Deleting the space in `:alice bob` gives `:alicebob`. README documents the word rule but not this effect on editing.
- **An unreadable pick fails silently.** `createMarkupSerializer(':__id__').insert({ id: 'a-b' })` writes markup that reads back as `a`. `accept()` rejects the pick (`unreadable-pick`), and `useMentionsEditing` only closes the list: nothing is inserted and nothing is reported. The `idPattern` JSDoc says "letters, digits and underscores", while the code also takes marks and connector punctuation. _Fixed after 7.0.0:_ the rejection carries a `TypeError` that names the kind, markup and id, `commit` passes it to `reportError`, and the JSDoc lists the word class.
- **DOC-1 is still in README** (line 341).
- **The L2 and L3 models never store a CR.** Their pastes fold to LF and their scenarios start without one; teaching their caret logic the textarea projection is left for later. L1 covers CR. The general edit properties also still leave out mentions stored as shown; only native edits of plain-text mentions have a property.

**Gaps closed in the port.** The edit properties no longer skip values with CR: their reference model folds CRLF and CR to one control unit, as the textarea does, without calling the engine's projection, and adds the guard LF. 27% of generated values hold a CR, 12% a lone one. A property checks that every stored CR outside an edit's range survives it byte for byte, and one aims edits right after a lone CR, where 59% need the guard. Only a CRLF split across a mention edge (0.03% of values, a documented ambiguity) and PBT-027's case stay out. `serializerPatterns.property.spec.ts` adds properties for `idPattern` and `displayPattern` (ids holding `)` or `]`, displays holding `]`, and the README's patterns), for invalid patterns, for `createPlainTextSerializer`'s insert, read-back and start rule, and for native edits of mentions stored as shown. Bombadil's gates for the fixed bugs are gone, and the relaxed and strict runs check the same properties.

**Found after the port.** A 5000-run `pnpm test:property:deep` found a gap in the L2 model, not a bug: typing the selected text over itself (`B` over the `B` of the mention `Bob`) changes nothing, because v7 reads a native change before growing it to whole mentions and allows a no-op (`docs/architecture/v7/README.md` section 3, step 1). The L2 model removed the mention. L2 and L3 now model the no-op, and the counterexample replays as an example. The deep script also gets a 60 s test timeout, since its properties came close to Vitest's 5 s default.

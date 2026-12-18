# Property-based testing of react-mentions-ts 6.0.0: findings

This suite was written against the `6.0.0` tag as a bug-hunt benchmark. 6.1.0 fixed a number of bugs in 6.0.0, and the question was how many of them property-based testing finds without being told where to look. It records what it finds and fixes nothing: no file under `src/` was changed.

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

| Command                                                   | What it does                                                                                                                                                                                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm test:property`                                      | L1 and L2 at 100 runs per property (`FC_NUM_RUNS` changes that).                                                                                                                                                                     |
| `pnpm test:property:deep`                                 | The same at 5000 runs.                                                                                                                                                                                                               |
| `pnpm test:browser:property`                              | L3, at 25 runs (`FC_BROWSER_NUM_RUNS` changes that).                                                                                                                                                                                 |
| `pnpm test:bombadil [--fixture id]... [--fuzz] [--smoke]` | Bombadil, 2 minutes per fixture (`BOMBADIL_TIME` changes that). It starts `pnpm demo` unless something already serves port 3033. Traces go to `report/bombadil/<time>/`. Open one with `pnpm exec bombadil browser inspect <trace>`. |
| `pnpm typecheck:bombadil`                                 | Typechecks the Bombadil specs and the harness page. The specs import `.ts` files, so they have their own `bombadil/tsconfig.json`.                                                                                                   |

Every known bug is pinned by a `knownBug(...)` test. That is an expected failure (`it.fails`) that replays its minimised counterexample. When a fix lands, the pin turns red and should be deleted.

| Switch                              | Effect                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PBT_SHOW_KNOWN_BUGS=1`             | Runs the pins as ordinary tests, so each shows its failure. Example: `PBT_SHOW_KNOWN_BUGS=1 pnpm test:property -t PBT-012`.                                                                 |
| `PBT_INCLUDE_KNOWN_BUGS=1`          | Turns off every exclusion, so the general properties search the known bugs' input classes too. It also opens Bombadil's page with `strict=1`, where the spec drops its known-bug gates.     |
| `FC_SEED`, `FC_PATH`, `FC_NUM_RUNS` | Replay an L1 failure. A seed and path replay only with the same run count and the same generators. Some generators changed after a seed below was found, so the pin is the reliable replay. |
| `FC_VERBOSE=1`, `PBT_STATS=1`       | Print fast-check's run details, and the L2 step mix.                                                                                                                                        |

A model-based failure (L2 or L3) replays only as its command list, never by seed. Each such pin calls `replay(fixture, ...commands)`, which runs the steps directly and skips their `check()` guards.

## Findings

| ID      | Bug                                                                                                                        | Found by                 | 6.1.0 / master                                          |
| ------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------- |
| PBT-001 | A trailing placeholder reads one UTF-16 code unit                                                                          | L1                       | Fixed in 6.1.0 (rediscovered)                           |
| PBT-002 | `$&`, `` $` ``, `$'` and `$$` in an id or display act as `String.replace` patterns                                         | L1, Bombadil             | Present on master                                       |
| PBT-003 | An id containing `__display__` gets the display substituted in                                                             | L1                       | Present on master                                       |
| PBT-004 | `makeTriggerRegex(t, { ignoreAccents: true })` throws for `#`, `-`, `,`, …                                                 | L1, Bombadil             | Fixed in 6.1.0 (rediscovered)                           |
| PBT-005 | An astral trigger blocks queries that share a surrogate with it                                                            | L1                       | Present on master                                       |
| PBT-006 | Cut with nothing selected, caret inside a mention, removes the mention                                                     | L1                       | Not checked on master                                   |
| PBT-007 | After an edit that removes a mention, the caret can land past the inserted text                                            | L1                       | Not checked on master                                   |
| PBT-008 | After cutting from inside a mention, the caret is not where the text was                                                   | L1                       | Not checked on master                                   |
| PBT-009 | `mergeDeep` and `omit` drop an own `__proto__` key and set the prototype instead                                           | L1                       | Present on master                                       |
| PBT-010 | `getSubstringIndex` returns `undefined` with `ignoreAccents` when both texts fold to empty                                 | L1                       | Present on master                                       |
| PBT-011 | Case-insensitive `getSubstringIndex` counts in the lowercased text, so `İ` shifts a match                                  | L1                       | Present on master                                       |
| PBT-012 | With `ignoreAccents`, a highlight spans the query's length, not the matched text                                           | L1                       | Present on master                                       |
| PBT-013 | With no options listed, `aria-controls` and `aria-activedescendant` name missing elements                                  | L2                       | Present on master                                       |
| PBT-014 | In `singleLine` mode, paste and `insertText` store line breaks the `<input>` cannot show                                   | L2, Bombadil             | Present on master                                       |
| PBT-015 | After a pick, the caret moves by the display's length, not by the text the input shows                                     | L2, L3, Bombadil         | Fixed in 6.1.0 (rediscovered)                           |
| PBT-016 | When the parent replaces `value`, the open list keeps old suggestions and Enter overwrites the new text                    | L2                       | Likely on master: the code path is unchanged            |
| PBT-017 | The highlighter copies the input's font but not its padding and border                                                     | L3, Bombadil             | Fixed in 6.1.0 (rediscovered)                           |
| PBT-018 | After keyless text or a click that collapses a range, React's owed select event refreshes the list from the old text       | L3, Bombadil             | Likely on master: `syncSelectionFromInput` is unchanged |
| PBT-019 | A paste leaves an open list as it was                                                                                      | Bombadil, then L3        | Likely on master: `handlePaste` is unchanged            |
| PBT-020 | When the list opens after a caret move, the overlay is painted at the old caret for a frame or two                         | Bombadil, then L3        | Not checked on master                                   |
| PBT-021 | Deleting into a mention from its start or from before it loses the caret, which jumps to the end of the text               | Bombadil, then L2, L3    | Likely on master: the restore condition is unchanged    |
| PBT-022 | Escape does nothing while the list shows only its loading status, so the results open it anyway                            | Contract review, then L2 | Likely on master: the early return is unchanged         |
| PBT-023 | After Delete empties the last line of a scrolled textarea, the highlighter sits a line above the input until the next edit | Bombadil, then L3        | Not checked on master                                   |

"Present on master" means the same input was checked against master's source. "Likely" means the code path that causes the bug has the same shape on master, but nobody ran the reproduction there.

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
- **Pin.** "a query that matches nothing" (`MentionsInput.model.spec.tsx`). Bombadil's `controlsNamesListbox` and `activeDescendantNamesSelectedOption` skip this case unless `strict=1`.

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
- **Gates while the bug is active.**
  - L3 skips arrow picks while an event is owed. It also stops checking the list after Escape and after a pick that leaves the caret in place.
  - Bombadil's page records the input's selection at each keydown, keyup and mouseup, the moments React checks it. A select event counts as owed after keyless text, or when the selection has moved since that record.
  - Outside strict mode, Bombadil does not press Enter or Tab on an open list while one is owed.
  - Outside strict mode, Bombadil's `arrowKeysMoveActiveOption` and `escapeClosesList` skip the step while one is owed.

### PBT-019 A paste leaves the list stale

- **Found by.** Bombadil: `optionsMatchQuery` on `default`, after `paste("c\rd")` following ` @`.
- **Counterexample.** In Chrome, type `@`, paste `c\rd`, then press Enter. The value becomes `@[Alice](alice)c\nd`: the pick replaced the old query, not the pasted text. `handlePaste` neither refreshes nor clears the suggestions.
- **Why L2 missed it.** jsdom hides it: the L2 harness's `selectionchange` closes the list after the paste.
- **L3.** The new `PasteCommand` dispatches a real `ClipboardEvent`. It checks nothing about the list after a paste while the bug is active.
- **Pin.** "pasting "c\rd" after "@"" (L3).
- **Bombadil.** Outside strict mode, it pastes only while the list is closed.

### PBT-020 The overlay lags the caret

- **Found by.** Bombadil: `overlayAtCaret`, after a click collapsed a selection that crossed a line break.
- **Counterexample.** With `ab⏎cd @Al⏎f xyz` and the caret at the end, ArrowUp moves the caret into the query on line 2. The overlay is painted one line low (+24px) for two frames, then moves.
- **Pin.** "the first frame after ArrowUp moves into a query". It samples overlay placement from inside the page, starting at the keydown, because `userEvent` returns after those frames are gone.
- **Bombadil.** Outside strict mode, `overlayAtCaret` gives the overlay 200 ms to reach the caret.

### PBT-021 Deleting into a mention loses the caret

- **Found by.** Bombadil: `deletingRemovesWholeMention` on `default`. The fixture's text was `Dee 👍🏽vQZhSZ`, with the caret at 0 before the mention. Delete removed the mention as it should, but left the caret at 6 where 0 was expected.
- **Cause.** `applyInputChangeToMentionsValue` (`src/MentionsInputEditing.ts:149-158`) puts the caret back only when the caret after the browser's edit lies strictly inside a mention. A deletion that starts at a mention's start, or in the text before it, still removes the mention. Nothing restores the caret, so React's controlled update moves it to the end of the text.
- **Chrome examples.**
  - Delete before `Bob` in `ab Bobxyz` leaves the caret at 6; 3 was expected.
  - Backspace over `@` and the first letter of the mention after it leaves the caret at the end.
  - Backspace at or inside a mention's end, and Delete inside a mention, are correct.
- **A relaxation that hid it.** L2 and L3 had relaxed the caret for every deletion that touched a mention, under PBT-007. PBT-007 is about typing. Narrowing the deletion relaxation to this bug's exact condition (`deletionLosesCaret` in `tests/property/arbitraries/edits.ts`) passes 600 L2 runs and 2 × 200 L3 runs.
- **Pins.** "Delete with the caret before Bob in "Bobxyz"" and "Backspace over "@" and the first letter of the mention after it" (L2), and "Delete before Bob in "ab Bobxyz"" (L3). A first L2 pin passed by accident: with no text after the mention, the end of the text was also the right place.
- **Bombadil.** Outside strict mode, `deletingRemovesWholeMention` still checks the value after Delete at a mention's start, but not the caret.

### PBT-022 Escape while loading

- **Found by.** The contract review in Bombadil's guide: a separate reviewer read the README and the example tests, but not the suite. The bug was then confirmed in Chrome, 4 of 4 times, on the `async` fixture: type `@a`, press Escape while the results load, and they appear about 800 ms later.
- **Contract.** README's keyboard support says Escape closes the list. `tests/MentionsInput.spec.tsx:1341` ("keeps suggestions cleared when a late page result resolves after escape") pins the same intent for later pages.
- **Cause.** `handleKeyDown` (`src/MentionsInput.tsx:196`) returns early while no suggestions are listed, so Escape on a list that shows only its loading status never clears the query.
- **L2.** The async race model now presses Escape. With `PBT_INCLUDE_KNOWN_BUGS=1` it finds this bug by itself.
- **Pin.** "Escape while the first results for "@a" load" (`asyncSuggestions.model.spec.tsx`).
- **Bombadil.** `escapeClosesList` now watches any open list. Outside strict mode it skips one that shows no options.
- **A pitfall found on the way.** The race model typed with `fireEvent.change` alone. To React that is keyless text, so every Escape met PBT-018's owed select event. It now sends a keyup after each change, as a keyboard does.

### PBT-023 Delete that empties the last line

- **Found by.** Bombadil, as a `highlighterScrollsWithInput` violation on `accents`, in the final all-fixture run. The trace showed the input at scrollTop 20 and the highlighter at 0, right after Delete removed the only character of the last line.
- **Chrome examples.** With three lines, the last one `@`, Home then Delete leaves the input at 20 and the highlighter at 0. With five lines it leaves them at 68 and 48. Both elements still report the same scroll height. The highlighter stays off until the next edit; a keystroke puts it back.
- **Not affected.** Delete that leaves the last line non-empty, Delete on a middle line, and Backspace that empties the last line all keep the two in step.
- **Cause.** Not established. The input's scroll position does not change, so no scroll event fires, and the highlighter ends up clamped one line lower in its scroll range.
- **Pin.** "Delete the only character of the last line" (L3). L3 relaxes only the scroll check, only after a forward deletion that runs from a line start to the end of the text.
- **Bombadil.** Outside strict mode, Delete is not offered while the caret starts a last line of one grapheme. The view reports that grapheme from the page, because the spec's engine has no `Intl`.

### DOC-1 The README's rendering example

README.md:366 says "the user sees plain text (`Hey @Walter White, are you there?`)". With the default markup and display, the input shows `Hey Walter White, are you there?`, without the `@`: the example test at `tests/MentionsInput.spec.tsx:1653` expects `plainTextValue` to be `'Alpha'` for `@[Alpha](alpha)`, and every Bombadil trace agrees. The code matches the tests, so the README is the thing to correct.

## Bombadil fixtures

Each fixture is one URL: `demo/bombadil.html?fixture=<id>`. `expected` in `demo/src/bombadil/fixtures.ts` maps each fixture's known bugs to the properties they violate. The runner reports any other violation as new.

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

## Porting to master

1. Set `active: false` in `tests/property/knownBugs.ts` for each bug fixed on master (PBT-001, PBT-004, PBT-015, PBT-017 at least), and delete their pins.
2. Run `PBT_SHOW_KNOWN_BUGS=1` to see which of the remaining pins still fail. Any pin that passes is a fixed bug: deactivate it, and remove its fixture's `expected` entry in `demo/src/bombadil/fixtures.ts`.
3. Adapt the serializer generators to 6.1's `idPattern` and the plain-text serializer. Then extend the round-trip property to IDs containing `)` and `]` where the template allows them.
4. Run `PBT_INCLUDE_KNOWN_BUGS=1 pnpm test:property:deep` and `PBT_INCLUDE_KNOWN_BUGS=1 pnpm test:bombadil` once, to confirm the exclusions hide nothing new.

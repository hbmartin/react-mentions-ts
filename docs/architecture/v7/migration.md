# v7 public contract and implementation sequence

This guide describes the v7 [editing engine](README.md) on the draft branch. See [Upgrading to v7](../../../README.md#upgrading-to-v7) for the codemod. The application still owns a markup string. No client needs to hold spans, dispatch actions or adopt a new editor component.

## Keep the common case small

```tsx
<MentionsInput value={value} onMentionsChange={(change) => setValue(change.value)}>
  <Mention trigger="@" data={people} />
</MentionsInput>
```

Keep `defaultValue`, `name`, form reset, `inputComponent`, refs including `insertText`, render callbacks, portal hosts, custom suggestion containers, the styling slots and provider call signature. Keep `onChange` as the native React input event and `onMentionsChange` as the synchronous markup proposal.

When migrating a partially converted group, keep the original sibling order. The codemod counts inline literal markup serializers with legacy numbered suffixes toward the matching automatic writers. If an unknown writer or out-of-order marker makes numbering ambiguous, it leaves the group unchanged and reports the line. Compare the templates with saved values before completing that group manually.

### 1. Share one definition between the input and saved text

The shorthand above implies kind `@` and template `@[__display__](__id__)`. Each unique literal trigger can supply its own default. Use an explicit `definition` for custom formats, transformed labels and regex triggers. Each child needs a distinct kind. Children may share a literal trigger, with at most one using its shorthand kind. Give the others explicit kinds and distinguishable stored formats. A kind identifies a family of mentions, independent of JSX order and provider results.

```tsx
const person = {
  kind: 'person',
  serializer: createMarkupSerializer('@[__display__](__id__)'),
} satisfies MentionDefinition

const team = {
  kind: 'team',
  serializer: createMarkupSerializer('#[__display__](__id__)'),
} satisfies MentionDefinition

const definitions = [person, team]

function Composer({ value, people, teams, setValue }: Props) {
  return (
    <MentionsInput value={value} onMentionsChange={(change) => setValue(change.value)}>
      <Mention definition={person} trigger="@" data={people} />
      <Mention definition={team} trigger="@" data={teams} />
    </MentionsInput>
  )
}

function SavedMessage({ value }: { value: string }) {
  return <MentionsText definitions={definitions} value={value} />
}
```

Both providers answer `@`. A team pick writes the team template. The shared definition keeps the reader, writer and display transform together. Expose [Definition](document.ts) as `MentionDefinition`. Replace per-child `markup` and `displayTransform` with this object. `MentionsText`, `parseMentionsMarkup` and `renderMentionsToReact` take the same definitions with the default person format when omitted. Render functions and providers stay out of the definitions.

**Existing content comes first.** Record the exact v6 templates and old child order before changing any JSX. If duplicate triggers wrote `@[Ada](7)|0` and `@[Ops](8)|1`, bind those literal templates to person and team respectively. Keep the built-in reader for the older `@[Ada](7|0)` form as well. Keep these writers until a separate data migration is intentional. Changing the kind alone cannot distinguish identical bytes. Require distinct patterns for ambiguous formats, and check overlapping historical data against the new deterministic precedence before rollout. Never rewrite a stored string during mount.

### 2. Make a pick verifiable

An optional pure `preview({ id, display })` returns the display a serializer would read back before applying `displayTransform`. Supply it if an inline pick writes different text from the provider label. The built-in plain-text serializer shares the handle formatter between preview and insertion. For a result labeled Alice Liddell with ID `alice`, typing `@ali` offers `ce`. A complete handle has no remaining suffix.

A preview can return a full handle or a label without its trigger. The hint first matches the typed sequence, then the query alone for labels. Both comparisons use the same locale and accent settings as static search. A preview that throws suppresses only that row. If you spread the plain-text serializer and override `insert`, its inherited preview falls back to the provider label. Supply a matching `preview` when the new writer displays something else. The editor only calls `insert` on acceptance.

The serializer keeps `findAll` and may declare `canStart(value, storedOffset)`. The latter is a cheap eligibility check, especially useful for plain-text names. Replace the implicit template metadata and serializer ID with the explicit definition and insertion contract. In this example the writer adds a leading space, and the display determines the decoded ID.

```ts
const tag: MentionSerializer = {
  findAll(value) {
    return Array.from(value.matchAll(/#\[([^\]]+)\]/gu), (match) => ({
      index: match.index,
      markup: match[0],
      id: match[1]!,
      display: match[1]!,
    }))
  },
  insert({ display }) {
    if (!display || display.includes(']')) throw new TypeError('Invalid tag')
    const markup = ` #[${display}]`
    return { markup, mention: { start: 1, end: markup.length }, expectedId: display }
  },
}
```

For ordinary markup, wrap the old result as `{ markup, mention: { start: 0, end: markup.length }, expectedId: String(id) }`. A display-only writer supplies the ID its reader actually returns. Context-dependent matches are validated in the whole candidate. No fallback accepts an arbitrary ID when isolated parsing fails. The application can distinguish the provider's chosen ID from the decoded ID. Update direct factory callers to read `.insert(choice).markup`.

### 3. Match what the control shows

Keep string triggers, two-capture RegExp triggers and `makeTriggerRegex`. Query input is the visible prefix after the last atomic mention. In single-line mode a pattern requiring an invisible LF stops matching. A prefix that used to end before a hidden break may instead span that break. A match across hidden text replaces the stored interval between its endpoints, including interior hidden text. A match ending immediately before hidden breaks leaves them intact. The same rule applies to a textarea's normalized CRLF. Raw markup, callbacks' plain-text values and persisted line endings remain independent of trigger input.

Preserve same-trigger results during refresh. Keep data sources stable when they represent the same provider. Replacing the data function or array changes the source identity and invalidates earlier results. Keep `isLoading` as a visual status only while a query is active. It cannot reopen a dismissed session. Expose provider inputs, page types and render callbacks. Retire the exported `SuggestionQueryState` implementation shape.

### 4. Separate what happened from what it removed

Use [ChangeEvent](adapter.ts) as the new `MentionsInputChangeEvent` shape. Keep the string fields and current occurrences. Replace `trigger.type`, the ambiguous top-level `mentionId`, and the child `onAdd` and `onRemove` callbacks with one proposal event. Move the native event to `change.nativeEvent`. A pick and a removal can coexist. A cut is always a cut.

```tsx
function handleChange(change: MentionsInputChangeEvent) {
  setValue(change.value)
  if (change.cause.type === 'pick') {
    const { choice, mention } = change.cause
    recordPick(mention.kind, choice.id, mention.id)
  }
  for (const old of change.removedAtomic) recordRemoval(old.kind, old.id)
}
```

`replaced` corresponds to v6 pick `startPos` and `endPos` in the old markup. `inserted` is in the new markup, including any appended space. Occurrences expose `kind`, `id`, `display`, `editing`, `stored` and `plain`. `onMentionSelectionChange` uses these same objects plus coverage. The app can still inspect all current mentions stored as shown. Their character edits emit input without atomic removals. Proposal callbacks describe the requested edit. Apps that may reject a proposal should perform durable work only after accepting it.

## Implementation order and exit criteria

Each stage removes an old path as its consumers migrate. Keep differential comparisons in tests. No production dual engine or public migration flag.

| Stage               | Replace or reuse                                                                                                                                                                                                                                                                                                                                                                    | Evidence to require                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Pin behavior     | Adapt the independent model and replay cases from [#317](https://github.com/hbmartin/react-mentions-ts/pull/317). Separate expected v7 differences from accidental regressions.                                                                                                                                                                                                     | Controlled replacement, paste and Escape traces in [the design](README.md) fail against the existing behavior. A retained, valid row still succeeds.                                                     |
| 1. Read             | Extend [the snapshot](../../../packages/core/src/useMentionValueSnapshot.ts) and [parser](../../../packages/core/src/utils/iterateMentionsMarkup.ts). Feed the same spans to [Highlighter](../../../packages/core/src/Highlighter.tsx), [selection](../../../packages/core/src/useMentionSelectionChange.ts) and [saved text](../../../packages/core/src/renderMentionsMarkup.tsx). | Compare all boundaries with a slow independent model. Round-trip old markers, overlapping patterns and transformed displays. Changing only presentation never calls a serializer.                        |
| 2. Edit             | Consolidate [edit helpers and native inference](../../../packages/core/src/engine/edits.ts) and [handler logic](../../../packages/core/src/useMentionsEditing.ts). Start with known ranges, then picks and IME.                                                                                                                                                                     | Replay repeated IDs, partial cuts, transparent text, paste, typing and candidate rejection. Assert markup, selection, one callback and the correct query disposition after each operation.               |
| 3. Suggest          | Replace parallel result maps with [sessions](../../../packages/core/src/engine/suggestions.ts) and [read-caret bookkeeping](../../../packages/core/src/useSuggestionsQuery.ts). Route pointer and keyboard through `accept`.                                                                                                                                                        | Randomize first pages, late pages, errors, provider swaps, child reorder and Escape. Assert visible rows, focus, live ARIA targets and zero stale commits.                                               |
| 4. Bind and measure | Shrink [input state](../../../packages/core/src/MentionsInputState.ts) and keep [layout scheduling](../../../packages/core/src/useCaretLayout.ts) local. Update examples, migration tooling and public declarations.                                                                                                                                                                | Verify the [demo rehearsals](../../modernization/case-studies.md), native undo, IME, first paint, scaled portals and scroll in real browsers. Compare bundle sizes under the same dependency accounting. |

Use the existing [performance fixtures](../../../packages/core/tests/MentionsInput.performance.spec.tsx) and count the actual serializer boundary. In a controlled textarea with one default serializer and either zero or forty preceding mentions, review 15 used eight `findAll` calls to type `a` after `@`, one to move the caret, and four to pick Alice. Target **one full document read per serializer per distinct ordinary candidate and zero on a caret-only move**. Track fragment decoding and validation separately. Keep stable sibling and row render counts, and test long hidden runs with one trigger execution per rule per observation.

The package split and class-merging policy remain separate [packaging decisions](../../adr/0002-two-packages.md). The editor internals stay private to the Core package.

## Follow-up verification

| Stage                         | Invariant                                                                                                                | Verification                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5. Exercise sequences         | Storage, projection, removals and the caret agree after each edit.                                                       | [Independent token model](../../../packages/core/tests/EditorSequence.spec.ts) and [Chromium traces](../../../packages/core/tests/browser/EditorInvariants.browser.test.tsx)                    |
| 6. Bind a frame               | Commands compose before commit. A replacement observes its own caret.                                                    | [Owner tests](../../../packages/core/tests/Owner.spec.tsx)                                                                                                                                      |
| 7. Own the interaction        | Visible rows determine focus, hints, acceptance and live ARIA targets. Late requests cannot reinstate a dismissed query. | [Seeded session schedules](../../../packages/core/src/engine/suggestions.spec.ts) and the Chromium traces                                                                                       |
| 8. Measure the committed view | Placement belongs to one frame, content set, mode and DOM target. The first frame agrees with settled layout.            | [Measurement identity](../../../packages/core/src/MentionsInputLayout.spec.ts), [browser geometry](../../../packages/core/tests/browser/MentionsInput.browser.test.tsx) and the Chromium traces |

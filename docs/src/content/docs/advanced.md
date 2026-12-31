---
title: Advanced Usage
description: Markup format, uncontrolled mode and forms, rendering saved values, custom serializers, and SSR.
---

## Markup format and controlled state

`MentionsInput` is typically used as a **controlled component** — provide a `value` prop and handle updates via `onMentionsChange`. (It can also manage its own state; see [Uncontrolled mode & forms](#uncontrolled-mode--forms).) The `value` string uses a markup format to encode mentions inline with plain text.

The default markup template is `@[__display__](__id__)`, so a value containing a mention looks like:

```
Hey @[Walter White](walter), are you there?
```

The `__display__` placeholder stores the visible text and `__id__` stores the mention identifier. When rendered, the user sees plain text (`Hey @Walter White, are you there?`) while the underlying value preserves the structured mention data.

For a custom format, create a `MentionDefinition` with a stable kind, serializer and optional `displayTransform`. Reuse the same definition in the editor and when displaying stored values. To change only what a mention shows, a `Mention` can take a definition without a serializer, such as `{ kind: 'person', displayTransform }`, and keep the format its trigger stores.

## Uncontrolled mode & forms

When you omit the `value` prop, `MentionsInput` manages its own state. Pass `defaultValue` (in markup format) to set the initial content — `onMentionsChange` still fires on every edit if you want to observe changes:

```tsx
<MentionsInput defaultValue="Hi @[Walter White](walter)!">
  <Mention trigger="@" data={users} />
</MentionsInput>
```

Adding a `name` prop renders a hidden input carrying the **markup value**, so the component works with plain `<form>` submissions, React 19 form actions, and libraries like React Hook Form without a controlled wrapper:

```tsx
<form action={sendMessage}>
  <MentionsInput name="message">
    <Mention trigger="@" data={users} />
  </MentionsInput>
  <button type="submit">Send</button>
</form>

// in sendMessage(formData):
// formData.get('message') → 'Hi @[Walter White](walter)!'
```

Notes:

- The submitted value is the markup value (with mention metadata), not the visible plain text. Use [`MentionsText` or `parseMentionsMarkup`](#rendering-saved-values) to work with it later.
- In uncontrolled mode, a native form reset restores `defaultValue`.
- Providing `value` switches back to fully controlled behavior; `defaultValue` is then ignored (the hidden input still works with `name`).

## Rendering saved values

Once a markup value has been stored (in your database, a message feed, etc.), use `MentionsText` to display it with mentions highlighted — the read-only counterpart to `MentionsInput`:

```tsx
import { MentionsText } from 'react-mentions-ts'

// value: 'Hey @[Walter White](walter), are you there?'
;<MentionsText value={message.value} />
// renders: Hey <strong data-mention-id="walter">Walter White</strong>, are you there?
```

Pass your definitions to `MentionsText` in the same order as the editor. `renderMention` can customize each occurrence.

```tsx
<MentionsText
  value={message.value}
  definitions={[
    { kind: '@', serializer: createMarkupSerializer('@[__display__](__id__)') },
    { kind: '#', serializer: createMarkupSerializer('#[__display__](__id__)') },
  ]}
  mentionClassName="text-primary font-medium"
  renderMention={(mention) => <a href={`/users/${mention.id}`}>@{mention.display}</a>}
/>
```

For non-React targets (HTML emails, notifications) or custom rendering pipelines, the lower-level helpers are also exported:

```ts
import { parseMentionsMarkup, renderMentionsToReact } from 'react-mentions-ts'

parseMentionsMarkup('Hey @[Walter White](walter)!')
// [
//   { type: 'text', text: 'Hey ', index: 0, plainTextIndex: 0 },
//   { type: 'mention', id: 'walter', display: 'Walter White', markup: '@[Walter White](walter)', ... },
//   { type: 'text', text: '!', ... },
// ]

renderMentionsToReact(value, { mentionClassName: 'mention' })
// ReactNode[] — the array MentionsText renders internally
```

Code that runs with no React, such as a worker that sends the notifications, imports from the `markup` entry. Neither its code nor its types import `react` or `react-dom`:

```ts
import { createPlainTextSerializer, parseMentionsMarkup } from 'react-mentions-ts/markup'

const member = { kind: 'member', serializer: createPlainTextSerializer('@') }

const mentionedIds = parseMentionsMarkup(message.value, { definitions: [member] })
  .filter((segment) => segment.type === 'mention')
  .map((segment) => segment.id)
```

The entry exports `parseMentionsMarkup`, `createMarkupSerializer`, `createPlainTextSerializer`, `makeTriggerRegex` and `getSubstringIndex`, with their types. `react-mentions-ts-core/markup` is the same entry of the core. `react` and `react-dom` are still peer dependencies of both packages; this entry just never loads them.

## `makeTriggerRegex`

A utility that builds a properly anchored regex from a trigger string. Useful when you need spaces in queries or accent-insensitive matching without hand-rolling a regex.

```ts
import { makeTriggerRegex } from 'react-mentions-ts'

makeTriggerRegex('@')
// default — matches @query at end of string

makeTriggerRegex('@', { allowSpaceInQuery: true })
// allows "@ John Doe" style multi-word queries

makeTriggerRegex('@', { ignoreAccents: true })
// Unicode-aware matching for accented characters
```

**Signature:**

```ts
makeTriggerRegex(
  trigger?: string | RegExp,  // default: '@'
  options?: {
    allowSpaceInQuery?: boolean
    ignoreAccents?: boolean   // enables the Unicode `u` flag
  }
): RegExp
```

When `trigger` is already a `RegExp`, it is returned as-is.

## `createMarkupSerializer`

Converts a markup template string into a `MentionSerializer` object. Use this when you want custom markup formats without manually wiring up insertion and parsing logic.

```ts
import { createMarkupSerializer } from 'react-mentions-ts'

const serializer = createMarkupSerializer(':__id__')
// serializer.insert({ id: 'wave', display: 'Wave' }).markup  → ':wave'
// serializer.findAll('Hello :wave and :smile')         → [{ id: 'wave', ... }, { id: 'smile', ... }]
```

A placeholder followed by a character in the template matches everything up to that character: `__id__` in `@[__display__](__id__)` is read up to the first `)`, so an id can't hold one.

A placeholder that stands between `[` and `](` before the other placeholder, as `__display__` does in `@[__display__](__id__)` or `[__display__](email:__id__)`, may hold `[` and `]` in pairs: `Price [USD]`, `items[0]` and `a [b] c [d]` are read whole. Once such a name holds a `]`, each `[` and `]` in it belongs to a pair with no bracket inside, and no pair is followed by `(`, so `a] b`, `[[x]]`, `a [b] [c` and `f[x](y)` can't be stored. Those limits keep a stray `@[x]` in the text from taking in a mention beside it that is stored as `[name](`, of this `Mention` or another. A mention stored in another form, such as `#[__id__]`, can still be taken in where the text around it completes the template, as in `@[see #[news]](x)`. Picking a suggestion that the template can't store inserts nothing; see [Picks that can't be stored](#picks-that-cant-be-stored).

Any other template, such as `[[__display__]](__id__)` or `@[__display__] (__id__)`, reads a name up to the first closing character, so it can't store `Price [USD]`. To let it hold pairs, pass a `displayPattern`:

```ts
createMarkupSerializer('[[__display__]](__id__)', {
  displayPattern: /(?:[^[\]]|\[[^[\]]*\](?!\())+/,
})
```

The `(?!\()` keeps the pattern from taking in a `[name](` mention beside it; for a spaced template such as `@[__display__] (__id__)`, use `(?!(?: )?\()` so it won't take in a spaced mention either. A mention that ends with `]` alone, such as `#[news]`, can still be taken in where surrounding text completes the template (`[[see #[news]]](x)`). Unlike the default `](` rule, the pattern above also refuses an unpaired `[` (as in `a [b`).

If saved names may hold one, and the template doubles its brackets as `[[__display__]](__id__)` does, add a second alternative after the whole group:

```ts
createMarkupSerializer('[[__display__]](__id__)', {
  displayPattern: /(?:[^[\]]|\[[^[\]]*\](?!\())+|[^[\]]+\[[^[\]]*/,
})
```

It reads a name that holds one `[`, not at its start, and no `]`. A stray `[[` before a mention stored as `[[name]](` or `[name](` still doesn't take that mention in. Keep the alternative outside `(?:…)+`: inside it, an unfinished `[[` can take so long to read that the page hangs. Don't add it to a spaced template such as `@[__display__] (__id__)`: there a stray `@[` would take in the next mention, and `@[Price [USD] (net)] (price)` would read as `Price [USD` with the id `net`.

A placeholder at the end of the template matches a whole word in any script: letters, combining marks, Unicode numbers (`7`, `²`, `½`), connector punctuation such as `_`, and the zero-width non-joiner and joiner (U+200C, U+200D). Text typed or pasted right after such a mention joins it: with `#__id__`, typing `x` right after `#news` stores `#newsx`, a mention with the id `newsx`, and `onMentionsChange` reports `#news` in `removedAtomic`. To keep the next word apart, end the template with a closing character, as in `#[__id__]`, or pass an `idPattern` that matches only your ids.

For anything else, such as ids with symbols (`:+1`) or names with `](` in them, pass a pattern. It runs in Unicode mode, must not contain capturing groups (use `(?:...)`), must not match an empty string, and must not use the `i`, `m`, `s` or `v` flags; the serializer throws otherwise. Without the `s` flag a `.` matches no line break, so a pattern such as `/.+?/` skips a name that holds one: write `[\s\S]` where any character may stand. A match where a pattern captures nothing, as a lookahead such as `(?=\.)` can, is not a mention:

```ts
createMarkupSerializer(':__id__', { idPattern: /[a-z0-9+-]+/ }) // :+1, :thumbs-up
createMarkupSerializer('@__display__', { displayPattern: /[A-Z][a-z]+/ })
```

Keep the serializer stable and pass it in the definition.

```tsx
<Mention trigger=":" data={emojis} definition={{ kind: 'emoji', serializer }} />
```

## Picks that can't be stored

A pick inserts nothing when its mention can't be stored, rather than store text that reads back as another mention or as none:

- a serializer throws while inserting or parsing the pick, as [`createPlainTextSerializer`](https://github.com/hbmartin/react-mentions-ts#createplaintextserializer) does for the id `john doe`;
- the markup doesn't read back as that mention on its own: in the default format, an id that holds `)` reads back cut short, and so does a display that holds `](`, and a display with a `]` that closes no `[`, as in `a] b`, isn't read at all;
- the markup reads back on its own but not where it lands, as `#news` doesn't right before `ice`.

The Enter, Tab or inline ArrowRight that made the pick does nothing else. With [`rejectedPickKey="native"`](../configuration/#mentionsinput-props), or with Shift, Ctrl, Alt or Cmd held, it does what it would with no list open instead, such as add a line break or submit the form. The list stays closed until the text or the caret changes.

By default the error goes to `reportError` (the console, and `window.onerror`). It is what the serializer threw, unchanged, or a `TypeError` that names the mention's kind and what failed, and quotes no value. An error that a serializer throws can quote the id and the display, as the plain-text serializer's does, so what it says, and what your error handler does with it, is up to your app.

To tell the person instead, pass `onRejectedPick`. With it set, nothing goes to `reportError` for a pick:

```tsx
<MentionsInput
  value={value}
  onMentionsChange={(change) => setValue(change.value)}
  onRejectedPick={({ choice, reason }) =>
    setNotice(`${choice.display} can't be mentioned here (${reason})`)
  }
>
  <Mention trigger="@" data={users} />
</MentionsInput>
```

It is called with `{ kind, choice, reason, error }`: the kind of the `Mention`, the suggestion that was picked, why, and the error that `reportError` would have got.

| `reason`            | What happened                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `'serializer'`      | A serializer threw while inserting or parsing the pick                                                              |
| `'id'`, `'display'` | That part reads back cut short (a non-empty prefix of the given value)                                              |
| `'markup'`          | The markup doesn't read back as that mention on its own (for example, a leading delimiter or another parse failure) |
| `'context'`         | The markup reads back on its own, but not where it lands                                                            |

A serializer that throws while a person types or pastes, with no pick, still reports to `reportError`. The type of the argument is exported as `RejectedPick`.

## `MentionSerializer` interface

For cases where `createMarkupSerializer` is not flexible enough, you can implement the `MentionSerializer` interface directly:

```ts
interface MentionSerializer {
  canStart?: (value: string, storedOffset: number) => boolean
  insert: (input: { id: string | number; display: string }) => {
    markup: string
    mention: { start: number; end: number }
    expectedId: string
  }
  findAll: (value: string) => MentionSerializerMatch[]
}

interface MentionSerializerMatch {
  markup: string // the full matched substring
  index: number // position in the value string
  id: string // extracted mention identifier
  display?: string | null // extracted display text
}
```

- `canStart` optionally checks whether a query can begin at the stored offset.
- `insert` returns the replacement, the occurrence range relative to it and the expected decoded ID. The editor rejects a pick if the candidate value does not contain that exact occurrence.
- **`findAll`** — scans a value string and returns every mention match with its position and extracted fields

### Custom serializer for IDs containing `)`

If your mention IDs can contain characters that would otherwise terminate a template placeholder early, write a custom serializer and encode the `id` before storing it in the markup.

The example below percent-encodes reserved characters so an ID like `team)west` is stored safely and decoded back to its original value when the controlled value is parsed:

```ts
import type { MentionSerializer } from 'react-mentions-ts'

const encodeMentionId = (id: string): string =>
  encodeURIComponent(id).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )

const decodeMentionId = (encoded: string): string => decodeURIComponent(encoded)

export const parenSafeSerializer: MentionSerializer = {
  insert: ({ id, display }) => {
    const markup = `@[${display}](${encodeMentionId(String(id))})`
    return { markup, mention: { start: 0, end: markup.length }, expectedId: String(id) }
  },
  findAll: (value) => {
    const regex = /@\[([^\]]+)]\(([^)]+)\)/g
    const matches = []
    let match: RegExpExecArray | null

    while ((match = regex.exec(value)) !== null) {
      matches.push({
        markup: match[0],
        index: match.index,
        display: match[1],
        id: decodeMentionId(match[2]),
      })
    }

    return matches
  },
}
```

Use it on `Mention` like any other serializer:

```tsx
<Mention
  trigger="@"
  data={users}
  definition={{ kind: 'person', serializer: parenSafeSerializer }}
/>
```

For example, selecting a mention with `id: 'team)west'` stores `@[Team West](team%29west)` in `value`, and `findAll` decodes it back to `team)west`.

## SSR and Next.js

The component is SSR-compatible out of the box. It guards against missing browser globals (`document`) during server rendering, so it works with Next.js, Remix, and other SSR frameworks without extra configuration.

In Next.js App Router, add the `'use client'` directive to any file that renders `MentionsInput`:

```tsx
'use client'

import { MentionsInput, Mention } from 'react-mentions-ts'
```

No dynamic imports or `next/dynamic` wrappers are needed.

Text that someone types into the server-rendered input before React hydrates it is kept. `MentionsInput` reports it as it hydrates, in one `onMentionsChange` call with `cause.type === 'input'` and no `nativeEvent`, so a controlled value catches up with what is on screen. One limit is React's: when it hydrates a `<textarea>` whose server-rendered text is not empty, it first writes that text back, so early typing there is lost, as in any textarea that React hydrates. An empty textarea, which is how a composer starts, keeps it, and so does a `singleLine` input with or without text.

## Package & tree shaking

The package is published as side-effect free, and the release evidence is repeatable:

```bash
pnpm tree-shake:report
```

The report command rebuilds `dist`, runs `npx publint --pack npm`, requires `"sideEffects": false`, inspects `npm pack --dry-run --json`, and bundles small Vite consumer fixtures against `dist/index.js`.

Current verified behavior:

- A fixture that imports only `Mention` and `getSubstringIndex` must not retain `LoadingIndicator`, `SuggestionsOverlay`, or inline-suggestion markers.
- A fixture that imports `MentionsInput` currently retains overlay, loading, and inline-suggestion markers because those branches are statically imported by the orchestration shell.
- The npm pack check prints the tarball filename, packed size, unpacked size, and file count so publish contents stay visible.

The builds are minified, and each ships a source map that includes its sources, so a debugger and an error reporter show the original code. Each package also has a second entry, [`markup`](#rendering-saved-values), with no import of React.

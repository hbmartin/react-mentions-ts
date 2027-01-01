---
title: Getting Started
description: Install react-mentions-ts and render your first mentions input.
---

## Installation

> **These docs describe the v7 beta**, which is on npm under the `next` tag. For stable 6.0.0, install `react-mentions-ts` without a tag and follow [its README](https://github.com/hbmartin/react-mentions-ts/blob/6.0.0/README.md).

```bash
# npm
npm install react-mentions-ts@next --save

# yarn
yarn add react-mentions-ts@next

# pnpm
pnpm add react-mentions-ts@next
```

### Peer dependencies

The peer dependencies are `react` and `react-dom`, both React 19. `react` must be 19.0.3 or later in 19.0, 19.1.4 or later in 19.1, or 19.2.3 or later: `>=19.0.3 <19.1.0 || >=19.1.4 <19.2.0 || >=19.2.3`. `react-dom` is `>=19.0.0`, and should be the same version as `react`.

The `react` range leaves out the releases published before React's security fixes of December 2025 for React Server Components were complete: 19.0.0 to 19.0.2, 19.1.0 to 19.1.3 and 19.2.0 to 19.2.2. The package has asked for a fixed release since 5.4.8, so that an app is told when it is on one of the others. If your package manager reports the peer as unmet, move to the newest patch of your React minor.

From 7.0.0-next.1 the package no longer needs `class-variance-authority`, `clsx` or `tailwind-merge`. If your app installed them only for this package, you can uninstall them, unless you pass `tailwind-merge` as the [class merger](../styling/#overriding-the-default-classes).

Both packages are tested on Node 24. Neither sets `engines.node`, so your package manager does not check the Node version when it installs them.

### Two packages

| Package                                                                                                       | What it is                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `react-mentions-ts`                                                                                           | The components with default Tailwind classes. Use it if your app uses Tailwind 4.0.15 or later.                                                                                                                                      |
| [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md) | The same components with no classes of their own, plus an optional [base stylesheet](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md#the-base-stylesheet). Use it if you style the input yourself. |

Both export the same API, and `react-mentions-ts` installs the core it is built on, so install one of the two. These docs describe `react-mentions-ts`.

The two are published together, and `react-mentions-ts` depends on the core at exactly its own version. If your package manager holds new releases back for a time, as pnpm's `minimumReleaseAge` does, a fresh release of `react-mentions-ts` installs only once both packages have passed that age, or with both names in the rule's exceptions (`minimumReleaseAgeExclude` in pnpm).

## Basic usage

```tsx
import { useState } from 'react'
import { MentionsInput, Mention } from 'react-mentions-ts'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
  { id: 'gus', display: 'Gustavo "Gus" Fring' },
  { id: 'saul', display: 'Saul Goodman' },
]

function MyComponent() {
  const [value, setValue] = useState('')

  return (
    <MentionsInput value={value} onMentionsChange={({ value: nextValue }) => setValue(nextValue)}>
      <Mention trigger="@" data={users} />
    </MentionsInput>
  )
}
```

## Reading mentions and mixing multiple triggers

Most apps need both the text and the structured list of selected entities. Pass multiple `Mention` children for different triggers and read `mentions` from the change payload:

```tsx
import { useState } from 'react'
import { MentionsInput, Mention } from 'react-mentions-ts'

const users = [
  { id: 'walter', display: 'Walter White' },
  { id: 'jesse', display: 'Jesse Pinkman' },
]

const tags = [
  { id: 'urgent', display: 'urgent' },
  { id: 'followup', display: 'follow-up' },
]

function CommentBox() {
  const [value, setValue] = useState('')
  const [mentionedIds, setMentionedIds] = useState<string[]>([])

  return (
    <>
      <MentionsInput
        value={value}
        onMentionsChange={({ value: nextValue, mentions }) => {
          setValue(nextValue)
          setMentionedIds(mentions.map((m) => String(m.id)))
        }}
      >
        <Mention trigger="@" data={users} appendSpaceOnAdd />
        <Mention trigger="#" data={tags} appendSpaceOnAdd />
      </MentionsInput>

      <button type="button" onClick={() => submitComment({ body: value, mentionedIds })}>
        Post
      </button>
    </>
  )
}
```

See [Styling](../styling/) for the Tailwind setup (optional; the component also works with plain CSS, CSS modules, or inline styles).

## How it works

`MentionsInput` is the main component that renders the textarea control. It accepts one or multiple `Mention` components as children. Each `Mention` component represents a data source for a specific class of mentionable objects:

- **Users** — `@username` mentions
- **Tags** — `#hashtag` mentions
- **Templates** — `{{variable}}` mentions
- **Emojis** — `:emoji:` mentions
- **Custom** — any pattern you need

The [live demo](https://hbmartin.github.io/react-mentions-ts/) includes many ready-to-use patterns — multiple triggers, single-line inputs, async GitHub search, inline autocomplete, portals, and more. Each demo's source is in [`demo/src/examples/`](https://github.com/hbmartin/react-mentions-ts/tree/master/demo/src/examples).

---
title: Upgrading to v7
description: Migrate mention definitions, serializers and events while preserving saved markup.
---

## Upgrading to v7

Version 6.1.0 was not published separately, so an upgrade from 6.0.0 brings its changes too. Read [its changelog section](https://github.com/hbmartin/react-mentions-ts/blob/master/CHANGELOG.md#610-not-published-separately-included-in-700) as well, above all for two of them. Some classes are no longer emitted, so CSS that targeted them should target `data-slot` attributes. A placeholder at the end of a markup template now reads a whole word, so a trailing id that is a symbol needs an `idPattern`.

The controlled value is still a markup string. Keep the default `<Mention data={people} />` for a single `@` source. Applications using the original `react-mentions` package can first run the [legacy transform](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/react-mentions-ts/codemods/react-mentions-to-react-mentions-ts.cjs) to reach the v6 API.

Install the v7 beta before running the transform. The v6 package does not include it.

Start with representative **saved** values and the old child order. From your application, preview the change on a clean branch. Remove `--dry --print` to write it.

```sh
pnpm dlx jscodeshift -t ./node_modules/react-mentions-ts/codemods/v7.cjs --extensions=tsx,jsx --dry --print src
```

The transform handles named imports, literal templates and direct siblings. It reads a `trigger` or `markup` held in a `const` of the same file, such as `trigger={FORMULA_TRIGGER}`. It hoists serializers and preserves automatic suffixes such as `|0` and `|1`. Each definition becomes a module constant below the imports that open the file, beside its serializer, so its reference is stable and it is set before any code can call the component. A file that opens with other code gets them above that code. One whose `displayTransform` is a `const` of the file goes below that const. A definition stays inline, and its line is reported, when its `displayTransform` is written inline, set inside the component or assigned to again: move that function out of the component, or keep it stable between renders. Review fragments, conditional children, constants imported from another file, dynamic formats, spreads, callback reports and custom writers manually. Keep the exact historical templates in the editor and when rendering saved text. Changing a kind alone cannot distinguish identical stored bytes.

```tsx
import { Mention, MentionsInput, MentionsText, createMarkupSerializer } from 'react-mentions-ts'

const person = { kind: 'person', serializer: createMarkupSerializer('@[__display__](__id__)|0') }
const team = { kind: 'team', serializer: createMarkupSerializer('@[__display__](__id__)|1') }

// Only use the suffixes above if v6 actually wrote them.
function Editor({ value, setValue, people, teams }) {
  return (
    <>
      <MentionsInput value={value} onMentionsChange={(change) => setValue(change.value)}>
        <Mention definition={person} data={people} />
        <Mention definition={team} data={teams} />
      </MentionsInput>
      <MentionsText value={value} definitions={[person, team]} />
    </>
  )
}
```

| v6 usage                                                              | v7 replacement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markup` and `displayTransform` props                                 | Put a serializer and optional transform in `definition`. Use stable references and a unique `kind`. A `Mention` that only had `displayTransform` can leave the serializer out, as in `definition={{ kind: 'person', displayTransform }}`: it keeps the format its trigger stores. `MentionsText` has no trigger, so a definition shared with it needs the serializer.                                                                                                                                |
| A `RegExp` trigger without `markup`                                   | Add a `definition`. A regex trigger has no default one in v7: TypeScript reports the missing prop, and in JavaScript the input throws when it renders.                                                                                                                                                                                                                                                                                                                                               |
| `serializer.id`, `serializerId`, child position                       | Use `mention.kind` for the family and `mention.id` for the decoded ID.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `insert(choice)` returning a string                                   | Return `{ markup, mention: { start: 0, end: markup.length }, expectedId: String(choice.id) }`. Adjust the range for surrounding text and the ID for display-only formats. Direct callers read `.markup`.                                                                                                                                                                                                                                                                                             |
| `onAdd`, `trigger.type`, `mentionId`                                  | Inspect `change.cause` in `onMentionsChange`. A pick includes `choice`, the picked item with its own fields, and the decoded `mention`.                                                                                                                                                                                                                                                                                                                                                              |
| `onRemove`                                                            | Iterate `change.removedAtomic`. A single edit may remove several occurrences of the same ID.                                                                                                                                                                                                                                                                                                                                                                                                         |
| A value changed in `onMentionsChange`, such as trimmed or upper-cased | The caret stays beside the same text: before what followed it, or else after what preceded it, in any letter case. When neither is there any more, as an input mask can leave it, or when you keep the old value, it stays where the browser puts it, usually at the end. Set the selection yourself after such an update, or store `change.value` as it is and change it on blur or submit. In development the input warns once when a changed value moves the caret, unless the value was emptied. |
| An `interface` item type that extends `Record<string, unknown>`       | Its named fields are now required in `data`, and typed in `renderSuggestion` and on a pick. Add a missing field to the data, or mark it optional in the interface.                                                                                                                                                                                                                                                                                                                                   |
| Saved-text `markup` options                                           | Pass `definitions` in the same order to `MentionsText`, `parseMentionsMarkup` and `renderMentionsToReact`.                                                                                                                                                                                                                                                                                                                                                                                           |
| Spell checking off unless `spellCheck` is set                         | The browser now decides, as for any textarea. Pass `spellCheck={false}` to keep it off.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Ctrl+Enter or ⌘+Enter picking the focused suggestion                  | They now go to `onKeyDown` and pick nothing, so they can send or save while the list is open. Enter and Tab still pick, also with Shift or Alt held, except Shift+Tab, which moves focus back.                                                                                                                                                                                                                                                                                                       |
| Node 22                                                               | Both packages now require Node 24 or later (`engines.node: ">=24.0.0"`), for installing them and for code that runs on a server.                                                                                                                                                                                                                                                                                                                                                                     |

Regex triggers match the visible control prefix. A single-line input hides line breaks, so rules depending on those breaks need review. Test controlled rejection, paste and picks against your own persisted fixtures before deploying.

## Styling dependencies

From 7.0.0-next.1 the package no longer depends on `class-variance-authority`, `clsx` or `tailwind-merge`. Uninstall them if nothing else in your app uses them.

Before, each class you passed was merged with the defaults by tailwind-merge, so `rounded-sm` on a `Mention` removed the default `rounded-md`. Now your classes are added after the defaults and both stay. If you override defaults that way, keep tailwind-merge and pass it as the [class merger](../styling/#overriding-the-default-classes), which gives the same classes as before:

```tsx
<MentionsInput mergeClassNames={twMerge}>...</MentionsInput>
<MentionsText mergeClassNames={twMerge} value={value} definitions={definitions} />
```

Slots you pass no class for no longer render an empty `class` attribute. The `input`, `suggestionItem` and `suggestionsStatus` entries of `MentionsInputClassNames` may now be functions, so code that reads them as strings needs a `typeof` check.

The default classes now take their colors from [theme variables](../styling/#theme-variables), and the color classes are renamed for it: `bg-card` is `bg-rm-card`, `border-border` is `border-rm-border`, and so on. `react-mentions-ts/styles/tailwind.css` defines those colors, so import it if you pointed Tailwind at the package with an `@source` of your own. With a theme that has `card`, `border`, `popover`, `primary`, `muted`, `muted-foreground`, `foreground` and `destructive`, the input looks as it did, with two text-color changes: the suggestions now set `text-rm-popover-foreground` (your theme's `popover-foreground`, else `foreground`) instead of inheriting the page's color, and the control now sets `text-rm-foreground` so both the input (`text-inherit`) and inline suggestion inherit it (pass `mergeClassNames={twMerge}` or set `--rm-foreground` if you override `control` with a Tailwind `text-*` color class). Where the theme lacks a color, the input now gets a neutral one in place of none.

6.0.0 shipped `react-mentions-ts/styles/tailwind.css` without listing it in the package's exports map, so a tool that follows exports maps could not load a stylesheet that imports it. `prettier-plugin-tailwindcss` is one, when its `tailwindStylesheet` option names such a stylesheet. In our tests with Tailwind 4.3, its versions 0.6.11 and 0.6.14 then sorted classes as if you had no stylesheet, without a message, and 0.7.0, 0.7.2 and 0.8.1 failed on every file. Now the import resolves, so the first format run after the upgrade can reorder classes across your app: those that only your theme or your `@utility` rules define move from the front of each class list to their sorted places. Run the formatter over the whole project once after upgrading, and commit the result on its own.

If your app does not use Tailwind, switch the import to [`react-mentions-ts-core`](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md), which adds no classes and has an optional [base stylesheet](https://github.com/hbmartin/react-mentions-ts/blob/master/packages/core/README.md#the-base-stylesheet) for a plain look.

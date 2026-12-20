# react-mentions-ts

A React input that lets people mention users, tags or other entities while typing, and a renderer for the values it stores.

## Packages

**Core package**:
The package that holds every behaviour of the mention input and renderer, with no **Default classes** and no styling dependencies. Published as `react-mentions-ts-core`.
_Avoid_: headless, headless core, unstyled package

**Styled package**:
The `react-mentions-ts` package: the **Core package** plus its **Default classes** and **Theme variables**, for apps built with Tailwind.
_Avoid_: main package, Tailwind package

## Styling

**Slot**:
A named part of the rendered input (such as `input`, `highlighter` or `suggestion-item`) that takes its own class and inline style. Each slot's name is the kebab-case form of its `classNames` key.
_Avoid_: part, element key

**State attribute**:
A `data-*` or `aria-*` attribute on a **Slot** that exposes its current state (focused, open, single-line, error) for styling.
_Avoid_: modifier, variant

**Structural styles**:
The inline styles a **Slot** needs for the input to work at all (overlay alignment, caret measurement, visually hidden text). They always win over styles an app passes.
_Avoid_: mechanics, required inline styles, base styles

**Default classes**:
The Tailwind utility classes the **Styled package** puts on each **Slot** to give it its standard look.
_Avoid_: built-in styles, theme classes

**Theme variables**:
The `--rm-*` CSS custom properties that set the colours used by the **Default classes** and the **Base stylesheet**.
_Avoid_: tokens, design tokens

**Base stylesheet**:
The optional `base.css` that gives the **Core package** a plain, neutral look without Tailwind, at zero specificity.
_Avoid_: default stylesheet, default.css, reset

**Class merger**:
The function that combines a **Slot**'s **Default classes** with the classes an app passes, such as Tailwind's `twMerge`.
_Avoid_: cn, class joiner

## Values

**Markup value**:
The complete string the app stores, including the text written by each **Serializer**.
_Avoid_: raw text, source text

**Plain-text value**:
The **Markup value** with each mention replaced by its display, including any display transformation and line breaks.
_Avoid_: visible value, input text

**Control text**:
The **Plain-text value** as the input or textarea holds it. A single-line input drops line breaks, so several places in the **Plain-text value** can share one caret position.
_Avoid_: plain text, rendered value

**Serializer**:
The rule that writes a chosen mention into the stored value and finds mentions in it again.
_Avoid_: markup parser, formatter

**Mention stored as shown**:
A mention whose stored text exactly equals its display in the **Plain-text value**, such as `@alice`, whichever **Serializer** wrote it. Editing or deleting it character by character counts as ordinary input, and suggestions can appear inside it.
_Avoid_: handle, raw mention

**Atomic mention**:
A mention whose stored text differs from its display in the **Plain-text value**. An edit through part of it replaces the whole mention.
_Avoid_: token, chip

**Plain-text serializer**:
A **Serializer** that writes every mention as a **Mention stored as shown**, with nothing hidden around it.
_Avoid_: raw serializer, handle serializer

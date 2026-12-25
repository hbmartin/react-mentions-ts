// The CSS a Tailwind v4 consumer gets for the layout utilities the library puts
// on its DOM (src/MentionsInput.tsx, Highlighter.tsx, Mention.tsx,
// SuggestionsOverlay.tsx), plus the part of Tailwind's preflight that changes
// box metrics. README "Styling" makes the consumer's Tailwind build responsible
// for these classes, so the browser property tests load the same rules instead
// of a CDN build. Colors and other paint-only utilities are left out.
export const TAILWIND_LAYOUT_CSS = `
*, ::before, ::after { box-sizing: border-box; border: 0 solid; margin: 0; padding: 0; }
html { line-height: 1.5; font-family: Arial, Helvetica, sans-serif; font-size: 16px; }
input, textarea {
  font: inherit;
  font-feature-settings: inherit;
  font-variation-settings: inherit;
  letter-spacing: inherit;
  color: inherit;
  border-radius: 0;
  background-color: transparent;
  opacity: 1;
}
textarea { resize: vertical; }

.relative { position: relative; }
.block { display: block; }
.inline { display: inline; }
.inline-block { display: inline-block; }
.w-full { width: 100%; }
.h-full { height: 100%; }
.w-0 { width: 0; }
.h-0 { height: 0; }
.m-0 { margin: 0; }
.p-0 { padding: 0; }
.px-4 { padding-inline: 1rem; }
.py-2\\.5 { padding-block: 0.625rem; }
.box-border { box-sizing: border-box; }
.border { border-style: solid; border-width: 1px; }
.overflow-hidden { overflow: hidden; }
.overflow-y-visible { overflow-y: visible; }
.overflow-y-auto { overflow-y: auto; }
.resize-none { resize: none; }
.whitespace-pre { white-space: pre; }
.whitespace-pre-wrap { white-space: pre-wrap; }
.break-words { overflow-wrap: break-word; }
.break-normal { overflow-wrap: normal; word-break: normal; }
.text-start { text-align: start; }
.text-left { text-align: left; }
.text-sm { font-size: 0.875rem; line-height: 1.25rem; }
.leading-relaxed { line-height: 1.625; }
.text-transparent { color: transparent; }
.align-baseline { vertical-align: baseline; }
.pointer-events-none { pointer-events: none; }
.list-none { list-style-type: none; }
.max-h-64 { max-height: 16rem; }
.min-w-\\[16rem\\] { min-width: 16rem; }
.z-\\[100\\] { z-index: 100; }
.\\[font-family\\:inherit\\] { font-family: inherit; }
.\\[font-size\\:inherit\\] { font-size: inherit; }
.\\[line-height\\:inherit\\] { line-height: inherit; }
.\\[letter-spacing\\:inherit\\] { letter-spacing: inherit; }
.\\[font-weight\\:inherit\\] { font-weight: inherit; }
.\\[white-space\\:inherit\\] { white-space: inherit; }
`

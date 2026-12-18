import type { CSSProperties } from 'react'

/**
 * Structural styles: the inline styles each slot needs for the input to work at all —
 * overlay alignment, caret measurement and visually hidden text. They are applied inline,
 * after any style an app passes, so no class or style can break them.
 *
 * Everything that is only a look stays in the default classes. So do the input's box-model
 * properties (width, height, margin, box-sizing, overflow, resize) and its font: apps size
 * and style the input through `classNames.input`, and the layout pass gives the
 * highlighter the input's border box, computed typography, padding and border widths, so
 * the two stay aligned whatever sets them.
 */

export const visuallyHiddenStyle: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  border: 0,
  margin: -1,
  clipPath: 'inset(50%)',
  overflow: 'hidden',
  whiteSpace: 'nowrap',
}

export const rootStructuralStyle: CSSProperties = {
  position: 'relative',
}

export const controlStructuralStyle: CSSProperties = {
  position: 'relative',
}

const inputStructuralSingleLine: CSSProperties = {
  position: 'relative',
  display: 'block',
  background: 'transparent',
}

const inputStructuralMultiLine: CSSProperties = {
  ...inputStructuralSingleLine,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'break-word',
}

export const getInputStructuralStyle = (singleLine: boolean): CSSProperties =>
  singleLine ? inputStructuralSingleLine : inputStructuralMultiLine

const highlighterStructuralBase: CSSProperties = {
  // The layout pass replaces this box with the input's measured border box.
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  boxSizing: 'border-box',
  // Clips the mirrored text to the input's box; the layout pass copies the input's scroll.
  overflow: 'hidden',
  zIndex: 0,
  pointerEvents: 'none',
  color: 'transparent',
  // The layout pass copies the input's border widths; a transparent solid border makes them count.
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderWidth: 0,
}

const highlighterStructuralSingleLine: CSSProperties = {
  ...highlighterStructuralBase,
  whiteSpace: 'pre',
  overflowWrap: 'normal',
}

const highlighterStructuralMultiLine: CSSProperties = {
  ...highlighterStructuralBase,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'break-word',
}

export const getHighlighterStructuralStyle = (singleLine: boolean): CSSProperties =>
  singleLine ? highlighterStructuralSingleLine : highlighterStructuralMultiLine

export const highlighterSubstringStructuralStyle: CSSProperties = {
  display: 'inline',
  color: 'transparent',
  whiteSpace: 'inherit',
}

export const highlighterCaretStructuralStyle: CSSProperties = {
  position: 'relative',
  display: 'inline-block',
  height: 0,
  width: 0,
  verticalAlign: 'baseline',
}

export const mentionStructuralStyle: CSSProperties = {
  display: 'inline',
  fontFamily: 'inherit',
  fontSize: 'inherit',
  letterSpacing: 'inherit',
  fontWeight: 'inherit',
  color: 'transparent',
  padding: 0,
}

export const inlineSuggestionStructuralStyle: CSSProperties = {
  position: 'absolute',
  display: 'inline-block',
  pointerEvents: 'none',
  whiteSpace: 'pre',
  zIndex: 2,
  fontFamily: 'inherit',
  fontSize: 'inherit',
  letterSpacing: 'inherit',
}

export const inlineSuggestionTextStructuralStyle: CSSProperties = {
  position: 'relative',
  display: 'inline-block',
}

export const inlineSuggestionSuffixStructuralStyle: CSSProperties = {
  whiteSpace: 'pre',
}

// A structural shorthand must beat the app's longhands of it too: merged as is,
// `{ padding: 3, paddingLeft: 12 }` would still compute a 12px left padding.
const STRUCTURAL_SHORTHAND_LONGHANDS: Readonly<Record<string, RegExp | undefined>> = {
  padding: /^padding[A-Z]/,
  margin: /^margin[A-Z]/,
}

/** Places an app's style first so the structural style always wins. */
export const withStructuralStyle = (
  structural: CSSProperties,
  style: CSSProperties | undefined
): CSSProperties => {
  if (style === undefined) {
    return structural
  }

  const overriddenLonghands = Object.keys(structural).flatMap(
    (property) => STRUCTURAL_SHORTHAND_LONGHANDS[property] ?? []
  )
  const appStyle =
    overriddenLonghands.length === 0
      ? style
      : Object.fromEntries(
          Object.entries(style).filter(
            ([property]) => !overriddenLonghands.some((longhand) => longhand.test(property))
          )
        )

  return { ...appStyle, ...structural }
}

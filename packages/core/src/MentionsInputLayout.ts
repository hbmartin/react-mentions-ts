import type { BoundFrame } from './engine/adapter'
import { place } from './engine/placement'
import type { CSSProperties } from 'react'
import type {
  CaretCoordinates,
  InlineSuggestionPosition,
  InputElement,
  MentionsInputAnchorMode,
  SuggestionsPosition,
} from './types'
import { getInputStructuralStyle } from './structuralStyles'
import { isSingleLineControl } from './utils/controlText'

export interface MeasurementKey {
  readonly frame: BoundFrame
  readonly target: Element | null
  readonly content: object | null
  readonly inline: boolean
  readonly highlighter: HTMLDivElement | null
  readonly overlay: HTMLDivElement | null
}

export const sameMeasurement = (left: MeasurementKey, right: MeasurementKey): boolean =>
  left.frame === right.frame &&
  left.target === right.target &&
  left.content === right.content &&
  left.inline === right.inline &&
  left.highlighter === right.highlighter &&
  left.overlay === right.overlay

export const measureCaretOffset = (caretElement: HTMLSpanElement): CaretCoordinates => {
  const previousElement = caretElement.previousElementSibling as HTMLSpanElement | null

  return {
    left: caretElement.offsetLeft,
    top:
      previousElement === null
        ? caretElement.offsetTop
        : previousElement.offsetTop + previousElement.offsetHeight,
  }
}

export interface PendingViewSync {
  resizeTextarea: boolean
  syncScroll: boolean
  recheckHighlighter: boolean
  measureSuggestions: boolean
  measureInline: boolean
  recomputeHighlighter: boolean
}

export interface ViewSyncCommit {
  view: BoundFrame['view']
  autoResize: boolean | undefined
  singleLine: boolean | undefined
  anchorMode: MentionsInputAnchorMode | undefined
  suggestionsPlacement: 'auto' | 'above' | 'below' | undefined
  suggestionsPortalHost: Element | Document | null | undefined
  isInlineAutocomplete: boolean
  hasInlineSuggestion: boolean
  suggestionsLayoutKey: object | string | null
  selectionStart: number | null
  selectionEnd: number | null
  generatedId: string | null
}

export interface ViewSyncDecision {
  flags: Partial<PendingViewSync>
}

interface SuggestionsPositionArgs {
  caretPosition: CaretCoordinates | null
  suggestionsPlacement: 'auto' | 'above' | 'below'
  anchorMode: MentionsInputAnchorMode
  resolvedPortalHost: Element | null
  suggestions: HTMLDivElement | null
  highlighter: HTMLDivElement | null
  container: HTMLDivElement | null
}

interface InlineSuggestionPositionArgs {
  highlighter: HTMLDivElement | null
}

interface InlineSuggestionMeasurement {
  caretOffset: CaretCoordinates
  position: InlineSuggestionPosition
}

const INLINE_TYPOGRAPHY_STYLE_PROPS = [
  'fontFamily',
  'fontSize',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  'wordSpacing',
] as const

const getLastClientRect = (element: Element | null): DOMRect | undefined => {
  if (element === null) {
    return undefined
  }

  const rects = element.getClientRects()
  if (rects.length > 0) {
    return rects.item(rects.length - 1) ?? undefined
  }

  return element.getBoundingClientRect()
}

interface HighlighterViewPatch {
  scrollLeft: number
  scrollTop: number
  styles: Array<{ property: string; value: string }>
}

interface TextareaResizePatch {
  height: string
  overflowY: string
}

const parseCssNumericValue = (value: string | null | undefined): number =>
  value === null || value === undefined || value.length === 0 ? 0 : Number.parseFloat(value) || 0

const TYPOGRAPHIC_STYLE_PROPS = [
  'font-family',
  'font-size',
  'font-style',
  'font-variant',
  'font-weight',
  'font-stretch',
  'font-feature-settings',
  'font-variation-settings',
  'letter-spacing',
  'line-height',
  'text-transform',
  'text-indent',
  'text-align',
  'word-spacing',
] as const

// The highlighter's box follows the input's, so a font, padding or border set only on the
// input still lines the mirrored text up with what the input shows. The highlighter is
// always border-box, and the layout pass gives it the input's border-box size.
const BOX_STYLE_PROPS = [
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'tab-size',
] as const

const MIRRORED_STYLE_PROPS = [...TYPOGRAPHIC_STYLE_PROPS, ...BOX_STYLE_PROPS]

const EMPTY_TEXTAREA_RESIZE_PATCH: TextareaResizePatch = {
  height: '',
  overflowY: '',
}

export const createPendingViewSync = (): PendingViewSync => ({
  resizeTextarea: false,
  syncScroll: false,
  recheckHighlighter: false,
  measureSuggestions: false,
  measureInline: false,
  recomputeHighlighter: false,
})

export const hasPendingViewSync = (pendingViewSync: Partial<PendingViewSync>): boolean =>
  pendingViewSync.resizeTextarea === true ||
  pendingViewSync.syncScroll === true ||
  pendingViewSync.recheckHighlighter === true ||
  pendingViewSync.measureSuggestions === true ||
  pendingViewSync.measureInline === true ||
  pendingViewSync.recomputeHighlighter === true

export const mergePendingViewSync = (
  current: PendingViewSync,
  next: Partial<PendingViewSync>
): PendingViewSync => ({
  resizeTextarea: current.resizeTextarea || next.resizeTextarea === true,
  syncScroll: current.syncScroll || next.syncScroll === true,
  recheckHighlighter: current.recheckHighlighter || next.recheckHighlighter === true,
  measureSuggestions: current.measureSuggestions || next.measureSuggestions === true,
  measureInline: current.measureInline || next.measureInline === true,
  recomputeHighlighter: current.recomputeHighlighter || next.recomputeHighlighter === true,
})

export const getViewSyncDecision = (
  previousCommit: ViewSyncCommit | null,
  currentCommit: ViewSyncCommit
): ViewSyncDecision => {
  if (previousCommit === null) {
    return {
      flags: {
        resizeTextarea: true,
        syncScroll: true,
        measureSuggestions: true,
        measureInline: true,
      },
    }
  }

  const selectionPositionsChanged =
    currentCommit.selectionStart !== previousCommit.selectionStart ||
    currentCommit.selectionEnd !== previousCommit.selectionEnd
  const suggestionLayoutInputsChanged =
    previousCommit.anchorMode !== currentCommit.anchorMode ||
    previousCommit.suggestionsPlacement !== currentCommit.suggestionsPlacement ||
    previousCommit.suggestionsPortalHost !== currentCommit.suggestionsPortalHost ||
    previousCommit.isInlineAutocomplete !== currentCommit.isInlineAutocomplete
  const suggestionsContentLayoutChanged =
    previousCommit.suggestionsLayoutKey !== currentCommit.suggestionsLayoutKey
  const inlineSuggestionVisibilityChanged =
    currentCommit.isInlineAutocomplete &&
    previousCommit.hasInlineSuggestion !== currentCommit.hasInlineSuggestion
  const flags: Partial<PendingViewSync> = {}

  if (
    previousCommit.view !== currentCommit.view ||
    previousCommit.autoResize !== currentCommit.autoResize ||
    previousCommit.singleLine !== currentCommit.singleLine
  ) {
    flags.resizeTextarea = true
    flags.syncScroll = true
    flags.measureSuggestions = true
    flags.measureInline = true
  }

  if (selectionPositionsChanged) {
    flags.measureSuggestions = true
    flags.measureInline = true
  }

  if (suggestionLayoutInputsChanged) {
    flags.measureSuggestions = true
    flags.measureInline = true
  }

  if (suggestionsContentLayoutChanged) {
    flags.measureSuggestions = true
    if (currentCommit.isInlineAutocomplete) {
      flags.measureInline = true
    }
  }

  if (inlineSuggestionVisibilityChanged) {
    flags.measureInline = true
  }

  if (previousCommit.generatedId !== currentCommit.generatedId) {
    flags.measureSuggestions = true
    flags.measureInline = true
  }

  return { flags }
}

export const isMobileSafari = (): boolean =>
  typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)

// iOS Safari insets textarea text relative to the mirrored overlay, so the textarea is
// moved by this much and the highlighter is not.
const MOBILE_SAFARI_TEXTAREA_SHIFT = { top: 1, left: -3 } as const

export const getInputInlineStyle = (singleLine?: boolean): CSSProperties => {
  const style: CSSProperties = { ...getInputStructuralStyle(singleLine === true) }

  if (singleLine !== true && isMobileSafari()) {
    style.marginTop = MOBILE_SAFARI_TEXTAREA_SHIFT.top
    style.marginLeft = MOBILE_SAFARI_TEXTAREA_SHIFT.left
  }

  return style
}

const getElementComputedStyle = (forElement: Element): CSSStyleDeclaration | null => {
  const view = forElement.ownerDocument.defaultView ?? globalThis
  const readComputedStyle = view.getComputedStyle as
    | ((element: Element, pseudoElement?: string | null) => CSSStyleDeclaration)
    | undefined

  return typeof readComputedStyle === 'function' ? readComputedStyle(forElement, null) : null
}

const getStyleLength = (style: CSSStyleDeclaration | null, propertyName: string): number => {
  const length = Number.parseFloat(style?.getPropertyValue(propertyName) ?? '')
  return Number.isFinite(length) ? length : 0
}

/**
 * Returns the computed length property value for the provided element.
 * Note: According to spec and testing, can count on length values coming back in pixels.
 */
export const getComputedStyleLengthProp = (forElement: Element, propertyName: string): number =>
  getStyleLength(getElementComputedStyle(forElement), propertyName)

// A width limit of the list in pixels, or `none`: a limit also computes to a percentage or a
// keyword, and the list is then placed by the width it is given. Under content-box,
// horizontal padding and borders sit outside the CSS limit.
const getWidthLimit = (
  style: CSSStyleDeclaration | null,
  property: 'min-width' | 'max-width',
  none: number
): number => {
  const raw = style?.getPropertyValue(property).trim() ?? ''
  const limit = raw.endsWith('px') ? Number.parseFloat(raw) : Number.NaN
  if (!(limit > 0)) {
    return none
  }
  if (style?.getPropertyValue('box-sizing') === 'border-box') {
    return limit
  }
  return (
    limit +
    getStyleLength(style, 'padding-left') +
    getStyleLength(style, 'padding-right') +
    getStyleLength(style, 'border-left-width') +
    getStyleLength(style, 'border-right-width')
  )
}

// How much a transformed ancestor scales an element on screen: its rect over its layout
// size. Within a pixel they're the same size, and only rounded differently; an element
// that isn't laid out has no scale to read.
const getScale = (rectSize: number, offsetSize: number): number =>
  rectSize > 0 && offsetSize > 0 && Math.abs(rectSize - offsetSize) >= 1 ? rectSize / offsetSize : 1

/** The pixels the list is positioned in: where its origin is on screen, and their size. */
interface CoordinateSpace {
  readonly left: number
  readonly top: number
  readonly scaleX: number
  readonly scaleY: number
  /** The padding edge, less the scroll: where offset 0 is within the element. */
  readonly originX: number
  readonly originY: number
}

const getElementSpace = (element: Element): CoordinateSpace => {
  const rect = element.getBoundingClientRect()
  return {
    left: rect.left,
    top: rect.top,
    scaleX: getScale(rect.width, (element as HTMLElement).offsetWidth),
    scaleY: getScale(rect.height, (element as HTMLElement).offsetHeight),
    originX: element.clientLeft - element.scrollLeft,
    originY: element.clientTop - element.scrollTop,
  }
}

// Every declaration of the probe is inline and !important, which no stylesheet, cascade layer
// or animation overrides, so page CSS such as `.portal > :empty { display: none }` or
// `.panel * { max-width: 100% }` can't hide, move, resize or transform it. Its zoom is the
// list's own, set apart.
const PROBE_RESET =
  'right:auto;bottom:auto;display:block;margin:0;border:0;padding:0;min-width:0;max-width:none;min-height:0;max-height:none;transform:none;translate:none;scale:none;rotate:none;visibility:hidden;pointer-events:none'
const important = (declarations: string): string => declarations.replaceAll(/;|$/g, '!important;')

// The size of the probe's box in the list's pixels: exactly what it is given, as nothing can
// resize it. Its offset size may be rounded (WebKit reports 101 for it at a zoom of 0.6), so
// its scale is read against this, and a scale near 1 is kept.
const PROBE_SIZE = 100

const getProbeScale = (rectSize: number): number => (rectSize > 0 ? rectSize / PROBE_SIZE : 1)

// A portaled list is fixed: placed in the viewport, unless the host or an ancestor of it is a
// containing block for fixed elements, as a transformed one is. Which styles make one differs
// between browsers, so a hidden fixed probe in the host shows where offset 0 lands and how big
// a pixel is there. The fixed part is 0×0 and clips, so it can't give the host a scrollbar;
// the box inside it is what's measured. The list is the host's child, as the probe is,
// so with the list's zoom the probe measures in the list's pixels, whatever zooms the list.
const getPortalSpace = (host: Element, zoom: number): CoordinateSpace => {
  const probe = host.ownerDocument.createElement('div')
  const box = host.ownerDocument.createElement('div')
  probe.style.cssText = important(
    `position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;zoom:${zoom.toString()};${PROBE_RESET}`
  )
  box.style.cssText = important(
    `position:absolute;left:0;top:0;width:${PROBE_SIZE.toString()}px;height:${PROBE_SIZE.toString()}px;zoom:1;${PROBE_RESET}`
  )
  probe.append(box)
  host.append(probe)
  const rect = box.getBoundingClientRect()
  const space: CoordinateSpace = {
    left: rect.left,
    top: rect.top,
    scaleX: getProbeScale(rect.width),
    scaleY: getProbeScale(rect.height),
    originX: 0,
    originY: 0,
  }
  probe.remove()
  return space
}

// From the bottom of the caret's text, where the caret is measured, up to the top of its line,
// on screen: the text's own height and the half of the line's extra height that is above it. A
// list above the caret ends there, so it covers none of the line. Where the text is not laid
// out, the font size stands in for its height.
const getCaretLineHeight = (highlighter: HTMLDivElement, scaleY: number): number => {
  const marker = highlighter.querySelector('[data-mentions-caret]')
  const style = getElementComputedStyle(highlighter)
  // A rect is in screen pixels, a computed length in the highlighter's own.
  const text =
    (getLastClientRect(marker?.previousElementSibling ?? null)?.height ?? 0) ||
    getStyleLength(style, 'font-size') * scaleY
  return Math.max(text, (text + getStyleLength(style, 'line-height') * scaleY) / 2)
}

export const calculateSuggestionsPosition = ({
  caretPosition,
  suggestionsPlacement,
  anchorMode,
  resolvedPortalHost,
  suggestions,
  highlighter,
  container,
}: SuggestionsPositionArgs): SuggestionsPosition | null => {
  if (!caretPosition || !suggestions || !highlighter || !container) {
    return null
  }

  const anchorToLeft = anchorMode === 'left'
  const control = highlighter.parentElement ?? highlighter
  const highlighterRect = highlighter.getBoundingClientRect()
  const highlighterScaleX = getScale(highlighterRect.width, highlighter.offsetWidth)
  const highlighterScaleY = getScale(highlighterRect.height, highlighter.offsetHeight)
  const controlRect = anchorToLeft ? control.getBoundingClientRect() : highlighterRect
  const portal = resolvedPortalHost !== null
  // Read the list's computed styles once before getPortalSpace mutates the DOM with its probe.
  const style = getElementComputedStyle(suggestions)
  const marginLeft = portal ? getStyleLength(style, 'margin-left') : 0
  const marginTop = portal ? getStyleLength(style, 'margin-top') : 0
  const space = resolvedPortalHost
    ? getPortalSpace(resolvedPortalHost, getStyleLength(style, 'zoom') || 1)
    : getElementSpace(container)
  const { scaleX, scaleY } = space
  const viewport = (resolvedPortalHost ?? highlighter).ownerDocument
  const win = viewport.defaultView
  const left = anchorToLeft
    ? controlRect.left
    : highlighterRect.left +
      (highlighter.clientLeft + caretPosition.left - highlighter.scrollLeft) * highlighterScaleX
  const bottom =
    highlighterRect.top +
    (highlighter.clientTop + caretPosition.top - highlighter.scrollTop) * highlighterScaleY
  return place({
    left,
    bottom,
    marginLeft: marginLeft * scaleX,
    marginTop: marginTop * scaleY,
    caretHeight: getCaretLineHeight(highlighter, highlighterScaleY),
    listHeight: suggestions.offsetHeight * scaleY,
    desiredWidth: anchorToLeft
      ? control.offsetWidth * getScale(controlRect.width, control.offsetWidth)
      : highlighter.offsetWidth * highlighterScaleX,
    minWidth: getWidthLimit(style, 'min-width', 0) * scaleX,
    maxWidth: getWidthLimit(style, 'max-width', Number.POSITIVE_INFINITY) * scaleX,
    viewportWidth:
      viewport.documentElement.clientWidth > 0
        ? viewport.documentElement.clientWidth
        : (win?.innerWidth ?? 0),
    viewportHeight:
      viewport.documentElement.clientHeight > 0
        ? viewport.documentElement.clientHeight
        : (win?.innerHeight ?? 0),
    containerWidth: portal
      ? 0
      : (container.clientWidth > 0 ? container.clientWidth : container.offsetWidth) * scaleX,
    target: {
      x: space.left + space.originX * scaleX,
      y: space.top + space.originY * scaleY,
      scaleX,
      scaleY,
    },
    pinned: anchorToLeft,
    placement: suggestionsPlacement,
    portal,
  })
}

export const calculateInlineSuggestionPosition = ({
  highlighter,
}: InlineSuggestionPositionArgs): InlineSuggestionMeasurement | null => {
  if (!highlighter) {
    return null
  }

  const caretElement = highlighter.querySelector<HTMLSpanElement>('[data-mentions-caret]')
  const controlElement = highlighter.parentElement
  if (!caretElement || !controlElement) {
    return null
  }

  // Compare the highlighter's later sample in layout pixels. The hint itself
  // uses fractional client rects relative to the control's padding edge.
  const caretOffset = measureCaretOffset(caretElement)
  const caretRect = caretElement.getBoundingClientRect()
  const previousInlineBoxRect = getLastClientRect(caretElement.previousElementSibling)
  const space = getElementSpace(controlElement)
  const controlBorderLeft = getComputedStyleLengthProp(controlElement, 'border-left-width')
  const controlBorderTop = getComputedStyleLengthProp(controlElement, 'border-top-width')
  const lineHeight = getComputedStyleLengthProp(highlighter, 'line-height')
  const inlineLeadingOffset = previousInlineBoxRect
    ? Math.max(0, (lineHeight - previousInlineBoxRect.height / space.scaleY) / 2)
    : 0
  const typographyStyle: Pick<
    InlineSuggestionPosition,
    'fontFamily' | 'fontSize' | 'letterSpacing' | 'lineHeight' | 'textTransform' | 'wordSpacing'
  > = {}

  for (const styleProperty of INLINE_TYPOGRAPHY_STYLE_PROPS) {
    const value = highlighter.style[styleProperty]
    if (value.length > 0) {
      typographyStyle[styleProperty] = value
    }
  }

  return {
    caretOffset,
    position: {
      left: (caretRect.left - space.left) / space.scaleX - controlBorderLeft,
      top:
        ((previousInlineBoxRect?.top ?? caretRect.top) - space.top) / space.scaleY -
        controlBorderTop -
        inlineLeadingOffset,
      ...typographyStyle,
    },
  }
}

export const areSuggestionsPositionsEqual = (
  left: SuggestionsPosition,
  right: SuggestionsPosition
): boolean =>
  left.left === right.left &&
  left.right === right.right &&
  left.top === right.top &&
  left.width === right.width &&
  left.position === right.position

export const areInlineSuggestionPositionsEqual = (
  left: InlineSuggestionPosition | null,
  right: InlineSuggestionPosition | null
): boolean =>
  left?.left === right?.left &&
  left?.top === right?.top &&
  left?.fontFamily === right?.fontFamily &&
  left?.fontSize === right?.fontSize &&
  left?.letterSpacing === right?.letterSpacing &&
  left?.lineHeight === right?.lineHeight &&
  left?.textTransform === right?.textTransform &&
  left?.wordSpacing === right?.wordSpacing

const toPx = (value: number): string => `${value.toString()}px`

// Overlay scrollbars take no room, and whole-pixel rounding can make one pixel appear.
const MIN_SCROLLBAR_GUTTER = 2

const getScrollbarGutter = (outerSize: number, clientSize: number, borders: number): number => {
  const gutter = outerSize - clientSize - borders
  return gutter >= MIN_SCROLLBAR_GUTTER ? gutter : 0
}

// Splits the room scrollbars take across the input between its left and right sides. A
// scrollbar on the left (as in a right-to-left textarea) moves the client area, so it shows
// in `clientLeft`; `scrollbar-gutter: stable both-edges` reserves the same room on each side.
const getHorizontalGutters = (
  input: InputElement,
  borderLeft: number,
  borderRight: number,
  scrollbarGutter: string
): { left: number; right: number } => {
  const total = getScrollbarGutter(input.offsetWidth, input.clientWidth, borderLeft + borderRight)
  const measuredLeft = getScrollbarGutter(input.clientLeft, 0, borderLeft)
  let left = Math.min(total, measuredLeft)
  if (left === 0 && scrollbarGutter.includes('both-edges')) {
    left = total / 2
  }
  return { left, right: total - left }
}

// A size measured in a transformed ancestor is scaled; then the whole-pixel layout size is
// the better guess. Otherwise the fractional size keeps the wrapping identical.
const getLayoutSize = (rectSize: number, offsetSize: number): number =>
  Math.abs(rectSize - offsetSize) < 1 ? rectSize : offsetSize

const getInputBoxStyles = (
  input: InputElement,
  highlighter: HTMLDivElement
): Array<{ property: string; value: string }> => {
  const offsetParent = highlighter.offsetParent
  if (offsetParent === null || input.offsetParent === null) {
    return []
  }

  const inputRect = input.getBoundingClientRect()
  let left = input.offsetLeft
  let top = input.offsetTop

  if (input.offsetParent !== offsetParent) {
    const parentRect = offsetParent.getBoundingClientRect()
    left = inputRect.left - parentRect.left - offsetParent.clientLeft
    top = inputRect.top - parentRect.top - offsetParent.clientTop
  }

  if (input instanceof HTMLTextAreaElement && isMobileSafari()) {
    left -= MOBILE_SAFARI_TEXTAREA_SHIFT.left
    top -= MOBILE_SAFARI_TEXTAREA_SHIFT.top
  }

  return [
    { property: 'left', value: toPx(left) },
    { property: 'top', value: toPx(top) },
    { property: 'right', value: 'auto' },
    { property: 'bottom', value: 'auto' },
    { property: 'width', value: toPx(getLayoutSize(inputRect.width, input.offsetWidth)) },
    { property: 'height', value: toPx(getLayoutSize(inputRect.height, input.offsetHeight)) },
  ]
}

/** The input's computed values that the highlighter's typography and box are made from. */
export const readInputStyles = (input: InputElement | null): Record<string, string> => {
  const getComputedStyle = globalThis.getComputedStyle as
    | ((element: Element) => Partial<CSSStyleDeclaration>)
    | undefined
  const computed = input && getComputedStyle?.(input)
  const properties = isSingleLineControl(input)
    ? MIRRORED_STYLE_PROPS
    : [...MIRRORED_STYLE_PROPS, 'scrollbar-gutter']
  return Object.fromEntries(
    properties.map((property) => [property, computed?.getPropertyValue?.(property) ?? ''])
  )
}

/**
 * Reads what the highlighter needs to match the input: its scroll position, its computed
 * typography, padding and border widths, and its border box within the control. The
 * input's scrollbars narrow its text area; the highlighter has none, so the room they take
 * is added to its padding on each side they take it from.
 */
export const getHighlighterViewPatch = (
  input: InputElement | null,
  highlighter: HTMLDivElement | null,
  inputStyles = readInputStyles(input)
): HighlighterViewPatch | null => {
  if (!input || !highlighter) {
    return null
  }

  const styles: Array<{ property: string; value: string }> = []
  // An `<input>` has no scrollbars. Its client size may leave out its padding, as in
  // Chrome 159, which would read as room they take.
  let gutters: Partial<Record<string, number>> = {}
  if (!isSingleLineControl(input)) {
    const getLength = (property: string) => parseCssNumericValue(inputStyles[property])
    const gutterX = getHorizontalGutters(
      input,
      getLength('border-left-width'),
      getLength('border-right-width'),
      inputStyles['scrollbar-gutter'] ?? ''
    )
    gutters = {
      'padding-left': gutterX.left,
      'padding-right': gutterX.right,
      'padding-bottom': getScrollbarGutter(
        input.offsetHeight,
        input.clientHeight,
        getLength('border-top-width') + getLength('border-bottom-width')
      ),
    }
  }

  for (const property of MIRRORED_STYLE_PROPS) {
    const value = inputStyles[property]
    if (!value) {
      continue
    }

    const gutter = gutters[property] ?? 0
    styles.push({
      property,
      value: gutter > 0 ? toPx(parseCssNumericValue(value) + gutter) : value,
    })
  }

  styles.push(...getInputBoxStyles(input, highlighter))

  return {
    scrollLeft: input.scrollLeft,
    scrollTop: input.scrollTop,
    styles,
  }
}

export const applyHighlighterViewPatch = (
  highlighter: HTMLDivElement | null,
  patch: HighlighterViewPatch | null
): boolean => {
  if (!highlighter || !patch) {
    return false
  }

  let didUpdate = false

  // Size first: the scroll range depends on it.
  for (const { property, value } of patch.styles) {
    if (highlighter.style.getPropertyValue(property) !== value) {
      highlighter.style.setProperty(property, value)
      didUpdate = true
    }
  }

  if (highlighter.scrollLeft !== patch.scrollLeft) {
    highlighter.scrollLeft = patch.scrollLeft
    didUpdate = true
  }

  if (highlighter.scrollTop !== patch.scrollTop) {
    highlighter.scrollTop = patch.scrollTop
    didUpdate = true
  }

  return didUpdate
}

export const getTextareaResizePatch = (
  input: InputElement | null,
  options: {
    singleLine?: boolean
    autoResize?: boolean
  },
  // Whether auto-resize set the height the textarea has now.
  resized = false
): TextareaResizePatch | null => {
  if (typeof HTMLTextAreaElement === 'undefined' || !(input instanceof HTMLTextAreaElement)) {
    return null
  }

  // A height the app set stays. Only one that auto-resize set is taken back.
  if (options.singleLine === true || options.autoResize !== true) {
    return resized ? EMPTY_TEXTAREA_RESIZE_PATCH : null
  }

  const element = input
  const previousHeight = element.style.height
  const previousOverflowY = element.style.overflowY
  element.style.height = 'auto'
  element.style.overflowY = 'hidden'
  const getComputedStyle = globalThis.getComputedStyle as
    | ((inputElement: Element) => Partial<CSSStyleDeclaration>)
    | undefined
  const computed = typeof getComputedStyle === 'function' ? getComputedStyle(element) : null
  const borderAdjustment =
    parseCssNumericValue(computed?.borderTopWidth) +
    parseCssNumericValue(computed?.borderBottomWidth)

  const nextHeight = element.scrollHeight + borderAdjustment
  element.style.height = previousHeight
  element.style.overflowY = previousOverflowY
  const maxHeight = computed?.maxHeight ?? ''

  return {
    height: `${nextHeight}px`,
    // Past a maximum height in pixels the text no longer fits, so the textarea's own
    // overflow decides whether it scrolls. A percentage or `none` is no limit here.
    overflowY:
      maxHeight.endsWith('px') && nextHeight > Number.parseFloat(maxHeight) ? '' : 'hidden',
  }
}

export const applyTextareaResizePatch = (
  input: InputElement | null,
  patch: TextareaResizePatch | null
): boolean => {
  const textAreaElementConstructor = globalThis.HTMLTextAreaElement as
    | typeof HTMLTextAreaElement
    | undefined

  if (
    patch === null ||
    textAreaElementConstructor === undefined ||
    !(input instanceof textAreaElementConstructor)
  ) {
    return false
  }

  let didUpdate = false

  if (input.style.height !== patch.height) {
    input.style.height = patch.height
    didUpdate = true
  }

  if (input.style.overflowY !== patch.overflowY) {
    input.style.overflowY = patch.overflowY
    didUpdate = true
  }

  return didUpdate
}

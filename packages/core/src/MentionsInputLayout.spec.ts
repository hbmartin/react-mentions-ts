import { parse, project } from './engine/document'
import { selection } from './engine/edits'
import {
  applyHighlighterViewPatch,
  applyTextareaResizePatch,
  areInlineSuggestionPositionsEqual,
  areSuggestionsPositionsEqual,
  calculateInlineSuggestionPosition,
  calculateSuggestionsPosition,
  createPendingViewSync,
  getComputedStyleLengthProp,
  getHighlighterViewPatch,
  getInputInlineStyle,
  getTextareaResizePatch,
  getViewSyncDecision,
  hasPendingViewSync,
  mergePendingViewSync,
  sameMeasurement,
  type MeasurementKey,
} from './MentionsInputLayout'

describe('MentionsInputLayout', () => {
  it('invalidates queued placement when the frame, portal, content, mode or either DOM node changes', () => {
    const element = () => document.createElement('div')
    const view = project(parse('hi', []), false)
    const original: MeasurementKey = {
      frame: { view, selection: selection(1) },
      target: element(),
      content: {},
      inline: false,
      highlighter: element(),
      overlay: element(),
    }
    expect(sameMeasurement(original, { ...original })).toBe(true)
    for (const change of [
      { frame: { view, selection: selection(2) } },
      { content: {} },
      { target: element() },
      { inline: true },
      { highlighter: element() },
      { overlay: element() },
    ]) {
      expect(sameMeasurement(original, { ...original, ...change })).toBe(false)
    }
  })
  const view = project(parse('Hello', []), false)
  const createViewSyncCommit = (
    overrides: Partial<Parameters<typeof getViewSyncDecision>[1]> = {}
  ): Parameters<typeof getViewSyncDecision>[1] => ({
    view,
    autoResize: false,
    singleLine: false,
    anchorMode: 'caret',
    suggestionsPlacement: 'below',
    suggestionsPortalHost: undefined,
    isInlineAutocomplete: false,
    hasInlineSuggestion: false,
    suggestionsLayoutKey: '0:none',
    selectionStart: 0,
    selectionEnd: 0,
    generatedId: 'mentions-test',
    ...overrides,
  })

  it('derives an initial view-sync decision that flushes layout immediately', () => {
    expect(getViewSyncDecision(null, createViewSyncCommit())).toEqual({
      flags: {
        resizeTextarea: true,
        syncScroll: true,
        measureSuggestions: true,
        measureInline: true,
      },
    })
  })

  it('derives focused view-sync flags for value, selection, and pending selection changes', () => {
    const previousCommit = createViewSyncCommit()

    expect(
      getViewSyncDecision(
        previousCommit,
        createViewSyncCommit({ view: project(parse('Hello world', []), false) })
      )
    ).toEqual({
      flags: {
        resizeTextarea: true,
        syncScroll: true,
        measureSuggestions: true,
        measureInline: true,
      },
    })
    expect(
      getViewSyncDecision(previousCommit, createViewSyncCommit({ selectionStart: 3 }))
    ).toEqual({
      flags: {
        measureSuggestions: true,
        measureInline: true,
      },
    })
  })

  it('remeasures when the same stored text has a new projection', () => {
    const previousCommit = createViewSyncCommit()
    const currentCommit = createViewSyncCommit({ view: project(view.doc, true) })
    expect(getViewSyncDecision(previousCommit, currentCommit)).toEqual({
      flags: {
        resizeTextarea: true,
        syncScroll: true,
        measureSuggestions: true,
        measureInline: true,
      },
    })
  })

  it.each([
    { field: 'anchorMode', overrides: { anchorMode: 'left' } },
    { field: 'suggestionsPlacement', overrides: { suggestionsPlacement: 'above' } },
    { field: 'suggestionsPortalHost', overrides: { suggestionsPortalHost: document.body } },
    { field: 'isInlineAutocomplete', overrides: { isInlineAutocomplete: true } },
  ] as const)('remeasures suggestions and inline layout when $field changes', ({ overrides }) => {
    expect(getViewSyncDecision(createViewSyncCommit(), createViewSyncCommit(overrides))).toEqual({
      flags: {
        measureSuggestions: true,
        measureInline: true,
      },
    })
  })

  it('remeasures overlay layout when the rendered suggestions content shape changes', () => {
    expect(
      getViewSyncDecision(
        createViewSyncCommit(),
        createViewSyncCommit({ suggestionsLayoutKey: '2:none' })
      )
    ).toEqual({
      flags: {
        measureSuggestions: true,
      },
    })
  })

  it('remeasures inline layout when an inline suggestion appears', () => {
    expect(
      getViewSyncDecision(
        createViewSyncCommit({ isInlineAutocomplete: true, suggestionsLayoutKey: null }),
        createViewSyncCommit({
          isInlineAutocomplete: true,
          hasInlineSuggestion: true,
          suggestionsLayoutKey: null,
        })
      )
    ).toEqual({
      flags: {
        measureInline: true,
      },
    })
  })

  it('keeps view sync stable when tracked inputs do not change', () => {
    const previousCommit = createViewSyncCommit()
    const currentCommit = createViewSyncCommit()

    expect(getViewSyncDecision(previousCommit, currentCommit)).toEqual({
      flags: {},
    })
    expect(hasPendingViewSync(getViewSyncDecision(previousCommit, currentCommit).flags)).toBe(false)
  })

  it('detects whether full or partial view-sync flags contain pending work', () => {
    expect(hasPendingViewSync({})).toBe(false)
    expect(hasPendingViewSync(createPendingViewSync())).toBe(false)

    for (const flag of [
      'resizeTextarea',
      'syncScroll',
      'recheckHighlighter',
      'measureSuggestions',
      'measureInline',
      'recomputeHighlighter',
    ] as const) {
      expect(hasPendingViewSync({ [flag]: true })).toBe(true)
      expect(hasPendingViewSync({ [flag]: false })).toBe(false)
    }
  })

  it('syncs scroll and remeasures layout when single-line mode changes', () => {
    expect(
      getViewSyncDecision(createViewSyncCommit(), createViewSyncCommit({ singleLine: true }))
    ).toEqual({
      flags: {
        resizeTextarea: true,
        syncScroll: true,
        measureSuggestions: true,
        measureInline: true,
      },
    })
  })

  it('calculates fixed suggestions positioning when rendered in a portal', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')

    highlighter.style.fontSize = '18px'
    suggestions.style.marginLeft = '0px'
    suggestions.style.marginTop = '7px'

    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 4,
        top: 6,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 20, configurable: true })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 320, configurable: true })

    highlighter.scrollLeft = 5
    highlighter.scrollTop = 3

    const position = calculateSuggestionsPosition({
      caretPosition: { left: 10, top: 12 },
      suggestionsPlacement: 'below',
      anchorMode: 'caret',
      resolvedPortalHost: document.body,
      suggestions,
      highlighter,
      container,
    })

    expect(position).toEqual({
      position: 'fixed',
      left: 9,
      top: 8,
      width: 200,
    })
  })

  it('anchors non-portal suggestions to the control edge in left anchor mode', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')

    highlighter.style.fontSize = '16px'

    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 2,
        top: 8,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    // The highlighter sits at the container's origin.
    Object.defineProperty(container, 'getBoundingClientRect', {
      value: () => ({ left: 2, top: 8, right: 0, bottom: 0, width: 0, height: 0 }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 180, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 40, configurable: true })

    highlighter.scrollLeft = 14
    highlighter.scrollTop = 5

    const position = calculateSuggestionsPosition({
      caretPosition: { left: 32, top: 18 },
      suggestionsPlacement: 'below',
      anchorMode: 'left',
      resolvedPortalHost: null,
      suggestions,
      highlighter,
      container,
    })

    expect(position).toEqual({
      left: 0,
      top: 13,
      width: 180,
    })
  })

  it('places non-portal suggestions above the caret when its offset creates enough viewport space', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')
    const originalInnerHeight = globalThis.innerHeight
    const originalClientHeight = document.documentElement.clientHeight

    highlighter.style.fontSize = '16px'

    Object.defineProperty(globalThis, 'innerHeight', { value: 180, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 180,
      configurable: true,
    })
    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 10,
        top: 40,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    // The highlighter sits at the container's origin.
    Object.defineProperty(container, 'getBoundingClientRect', {
      value: () => ({ left: 10, top: 40, right: 0, bottom: 0, width: 0, height: 0 }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 180, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 80, configurable: true })

    try {
      const position = calculateSuggestionsPosition({
        caretPosition: { left: 32, top: 100 },
        suggestionsPlacement: 'auto',
        anchorMode: 'caret',
        resolvedPortalHost: null,
        suggestions,
        highlighter,
        container,
      })

      expect(position).toEqual({
        left: 32,
        top: 4,
        width: 180,
      })
    } finally {
      Object.defineProperty(globalThis, 'innerHeight', {
        value: originalInnerHeight,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: originalClientHeight,
        configurable: true,
      })
    }
  })

  it('places portal suggestions above the caret when the viewport is constrained', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')
    const originalInnerHeight = globalThis.innerHeight
    const originalInnerWidth = globalThis.innerWidth
    const originalClientHeight = document.documentElement.clientHeight
    const originalClientWidth = document.documentElement.clientWidth

    highlighter.style.fontSize = '16px'
    suggestions.style.marginLeft = '0px'
    suggestions.style.marginTop = '0px'

    Object.defineProperty(globalThis, 'innerHeight', { value: 0, configurable: true })
    Object.defineProperty(globalThis, 'innerWidth', { value: 0, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 120,
      configurable: true,
    })
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 140,
      configurable: true,
    })
    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 4,
        top: 80,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 40, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })

    try {
      const position = calculateSuggestionsPosition({
        caretPosition: { left: 24, top: 32 },
        suggestionsPlacement: 'auto',
        anchorMode: 'caret',
        resolvedPortalHost: document.body,
        suggestions,
        highlighter,
        container,
      })

      expect(position).toEqual({
        left: 0,
        position: 'fixed',
        top: 56,
        width: 140,
      })
    } finally {
      Object.defineProperty(globalThis, 'innerHeight', {
        value: originalInnerHeight,
        configurable: true,
      })
      Object.defineProperty(globalThis, 'innerWidth', {
        value: originalInnerWidth,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: originalClientHeight,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientWidth', {
        value: originalClientWidth,
        configurable: true,
      })
    }
  })

  it('uses the portal host document viewport when the portal host belongs to another document', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')
    const portalDocument = document.implementation.createHTMLDocument('portal')
    const originalInnerHeight = globalThis.innerHeight
    const originalInnerWidth = globalThis.innerWidth
    const originalClientHeight = document.documentElement.clientHeight
    const originalClientWidth = document.documentElement.clientWidth

    highlighter.style.fontSize = '16px'
    suggestions.style.marginLeft = '0px'
    suggestions.style.marginTop = '0px'

    Object.defineProperty(globalThis, 'innerHeight', { value: 600, configurable: true })
    Object.defineProperty(globalThis, 'innerWidth', { value: 600, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 600,
      configurable: true,
    })
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 600,
      configurable: true,
    })
    Object.defineProperty(portalDocument.documentElement, 'clientHeight', {
      value: 120,
      configurable: true,
    })
    Object.defineProperty(portalDocument.documentElement, 'clientWidth', {
      value: 140,
      configurable: true,
    })
    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 130,
        top: 80,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 40, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })

    try {
      const position = calculateSuggestionsPosition({
        caretPosition: { left: 24, top: 32 },
        suggestionsPlacement: 'auto',
        anchorMode: 'caret',
        resolvedPortalHost: portalDocument.body,
        suggestions,
        highlighter,
        container,
      })

      expect(position).toEqual({
        left: 0,
        position: 'fixed',
        top: 56,
        width: 140,
      })
    } finally {
      Object.defineProperty(globalThis, 'innerHeight', {
        value: originalInnerHeight,
        configurable: true,
      })
      Object.defineProperty(globalThis, 'innerWidth', {
        value: originalInnerWidth,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: originalClientHeight,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientWidth', {
        value: originalClientWidth,
        configurable: true,
      })
    }
  })

  it('supports explicit above placement in a portal and prefers laid-out document client dimensions over window inner dimensions', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')
    const originalInnerHeight = globalThis.innerHeight
    const originalInnerWidth = globalThis.innerWidth
    const originalClientHeight = document.documentElement.clientHeight
    const originalClientWidth = document.documentElement.clientWidth

    highlighter.style.fontSize = '16px'
    suggestions.style.marginLeft = '0px'
    suggestions.style.marginTop = '0px'

    Object.defineProperty(globalThis, 'innerHeight', { value: 220, configurable: true })
    Object.defineProperty(globalThis, 'innerWidth', { value: 260, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 120,
      configurable: true,
    })
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 140,
      configurable: true,
    })
    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 30,
        top: 80,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 40, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })

    try {
      // With a laid-out document (clientWidth = 140 < innerWidth = 260, as with a classic
      // vertical scrollbar), the usable viewport width is clientWidth.
      const withClient = calculateSuggestionsPosition({
        caretPosition: { left: 24, top: 30 },
        suggestionsPlacement: 'above',
        anchorMode: 'left',
        resolvedPortalHost: document.body,
        suggestions,
        highlighter,
        container,
      })

      expect(withClient).toEqual({
        left: 0,
        position: 'fixed',
        top: 54,
        width: 140,
      })

      // When client dimensions are unavailable (0), fall back to window.innerWidth/innerHeight.
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: 0,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientWidth', {
        value: 0,
        configurable: true,
      })

      const withInnerFallback = calculateSuggestionsPosition({
        caretPosition: { left: 24, top: 30 },
        suggestionsPlacement: 'above',
        anchorMode: 'left',
        resolvedPortalHost: document.body,
        suggestions,
        highlighter,
        container,
      })

      expect(withInnerFallback).toEqual({
        left: 30,
        position: 'fixed',
        top: 54,
        width: 200,
      })
    } finally {
      Object.defineProperty(globalThis, 'innerHeight', {
        value: originalInnerHeight,
        configurable: true,
      })
      Object.defineProperty(globalThis, 'innerWidth', {
        value: originalInnerWidth,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: originalClientHeight,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientWidth', {
        value: originalClientWidth,
        configurable: true,
      })
    }
  })

  it("ends a list above the caret at the top of the caret's line", () => {
    // jsdom keeps an element's first computed style, so each case lays out its own.
    const topAbove = (lineHeight: string, textHeight: number) => {
      const highlighter = document.createElement('div')
      const suggestions = document.createElement('div')
      const text = document.createElement('span')
      const marker = document.createElement('span')
      marker.dataset.mentionsCaret = ''
      highlighter.append(text, marker)
      highlighter.style.fontSize = '14px'
      highlighter.style.lineHeight = lineHeight
      Object.defineProperty(suggestions, 'offsetHeight', { value: 100, configurable: true })
      const rects = textHeight > 0 ? [{ height: textHeight }] : []
      Object.defineProperty(text, 'getClientRects', {
        configurable: true,
        value: () => ({ length: rects.length, item: (index: number) => rects[index] }),
      })
      return calculateSuggestionsPosition({
        // The bottom of the caret's text.
        caretPosition: { left: 0, top: 300 },
        suggestionsPlacement: 'above',
        anchorMode: 'caret',
        resolvedPortalHost: null,
        suggestions,
        highlighter,
        container: document.createElement('div'),
      })?.top
    }

    // A 14px font draws text about 16px high. With no extra line height, the line is the text.
    expect(topAbove('normal', 16)).toBe(300 - 100 - 16)
    // A taller line has half of its extra height above the text: 3.375px and 12px here.
    expect(topAbove('22.75px', 16)).toBe(300 - 100 - 16 - 3.375)
    expect(topAbove('40px', 16)).toBe(300 - 100 - 16 - 12)
    // A line shorter than its text is no reason to cover the text.
    expect(topAbove('12px', 16)).toBe(300 - 100 - 16)
    // Text that is not laid out has the font size for its height.
    expect(topAbove('normal', 0)).toBe(300 - 100 - 14)
    expect(topAbove('40px', 0)).toBe(300 - 100 - 27)
  })

  it('clamps portal suggestions with document dimensions when they exceed window dimensions', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')
    const originalInnerHeight = globalThis.innerHeight
    const originalInnerWidth = globalThis.innerWidth
    const originalClientHeight = document.documentElement.clientHeight
    const originalClientWidth = document.documentElement.clientWidth

    highlighter.style.fontSize = '16px'
    suggestions.style.marginLeft = '0px'
    suggestions.style.marginTop = '0px'

    Object.defineProperty(globalThis, 'innerHeight', { value: 120, configurable: true })
    Object.defineProperty(globalThis, 'innerWidth', { value: 140, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 220,
      configurable: true,
    })
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 260,
      configurable: true,
    })
    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 240,
        top: 80,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 40, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 220, configurable: true })

    try {
      expect(
        calculateSuggestionsPosition({
          caretPosition: { left: 24, top: 30 },
          suggestionsPlacement: 'below',
          anchorMode: 'caret',
          resolvedPortalHost: document.body,
          suggestions,
          highlighter,
          container,
        })
      ).toEqual({
        left: 60,
        position: 'fixed',
        top: 110,
        width: 200,
      })
    } finally {
      Object.defineProperty(globalThis, 'innerHeight', {
        value: originalInnerHeight,
        configurable: true,
      })
      Object.defineProperty(globalThis, 'innerWidth', {
        value: originalInnerWidth,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: originalClientHeight,
        configurable: true,
      })
      Object.defineProperty(document.documentElement, 'clientWidth', {
        value: originalClientWidth,
        configurable: true,
      })
    }
  })

  it('calculates inline suggestion offsets from the caret marker', () => {
    const control = document.createElement('div')
    const highlighter = document.createElement('div')
    const caret = document.createElement('span')

    caret.dataset.mentionsCaret = 'true'
    highlighter.append(caret)
    control.append(highlighter)

    Object.defineProperty(control, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 10,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(caret, 'getBoundingClientRect', {
      value: () => ({
        left: 42,
        top: 28,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })

    Object.defineProperty(caret, 'offsetLeft', { value: 15 })
    Object.defineProperty(caret, 'offsetTop', { value: 10 })
    expect(calculateInlineSuggestionPosition({ highlighter })).toMatchObject({
      caretOffset: { left: 15, top: 10 },
      position: { left: 22, top: 18 },
    })
    expect(areInlineSuggestionPositionsEqual({ left: 22, top: 18 }, { left: 22, top: 18 })).toBe(
      true
    )
  })

  it('aligns inline suggestion top with the current text line', () => {
    const control = document.createElement('div')
    const highlighter = document.createElement('div')
    const previousText = document.createElement('span')
    const caret = document.createElement('span')

    caret.dataset.mentionsCaret = 'true'
    highlighter.append(previousText, caret)
    control.append(highlighter)

    Object.defineProperty(control, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 10,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(previousText, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 28,
        right: 42,
        bottom: 44,
        width: 22,
        height: 16,
      }),
    })
    Object.defineProperty(caret, 'getBoundingClientRect', {
      value: () => ({
        left: 42,
        top: 44,
        right: 42,
        bottom: 44,
        width: 0,
        height: 0,
      }),
    })

    expect(calculateInlineSuggestionPosition({ highlighter })?.position).toMatchObject({
      left: 22,
      top: 18,
    })
  })

  it('uses the last inline client rect when preceding text wraps', () => {
    const control = document.createElement('div')
    const highlighter = document.createElement('div')
    const previousText = document.createElement('span')
    const caret = document.createElement('span')
    const firstLineRect = {
      left: 20,
      top: 20,
      right: 70,
      bottom: 36,
      width: 50,
      height: 16,
    }
    const lastLineRect = {
      left: 20,
      top: 48,
      right: 74,
      bottom: 64,
      width: 54,
      height: 16,
    }

    caret.dataset.mentionsCaret = 'true'
    highlighter.append(previousText, caret)
    control.append(highlighter)

    Object.defineProperty(control, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 10,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(previousText, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 20,
        right: 74,
        bottom: 64,
        width: 54,
        height: 44,
      }),
    })
    Object.defineProperty(previousText, 'getClientRects', {
      value: () => ({
        length: 2,
        item: (index: number) => (index === 0 ? firstLineRect : lastLineRect),
      }),
    })
    Object.defineProperty(caret, 'getBoundingClientRect', {
      value: () => ({
        left: 74,
        top: 64,
        right: 74,
        bottom: 64,
        width: 0,
        height: 0,
      }),
    })

    expect(calculateInlineSuggestionPosition({ highlighter })?.position).toMatchObject({
      left: 54,
      top: 38,
    })
  })

  it('carries input typography metrics from the synced highlighter to inline suggestions', () => {
    const control = document.createElement('div')
    const highlighter = document.createElement('div')
    const previousText = document.createElement('span')
    const caret = document.createElement('span')

    highlighter.style.fontFamily = 'Inter, sans-serif'
    highlighter.style.fontSize = '16px'
    highlighter.style.letterSpacing = '0.02em'
    highlighter.style.lineHeight = '26px'
    highlighter.style.textTransform = 'uppercase'
    highlighter.style.wordSpacing = '1px'

    caret.dataset.mentionsCaret = 'true'
    highlighter.append(previousText, caret)
    control.append(highlighter)

    Object.defineProperty(control, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 10,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(previousText, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 28,
        right: 42,
        bottom: 44,
        width: 22,
        height: 16,
      }),
    })
    Object.defineProperty(caret, 'getBoundingClientRect', {
      value: () => ({
        left: 42,
        top: 44,
        right: 42,
        bottom: 44,
        width: 0,
        height: 0,
      }),
    })

    expect(calculateInlineSuggestionPosition({ highlighter })?.position).toEqual({
      left: 22,
      top: 13,
      fontFamily: 'Inter, sans-serif',
      fontSize: '16px',
      letterSpacing: '0.02em',
      lineHeight: '26px',
      textTransform: 'uppercase',
      wordSpacing: '1px',
    })
    expect(
      areInlineSuggestionPositionsEqual(
        { left: 22, top: 18, lineHeight: '24px' },
        { left: 22, top: 18, lineHeight: '26px' }
      )
    ).toBe(false)
  })

  it('positions inline suggestions from the control padding edge', () => {
    const control = document.createElement('div')
    const highlighter = document.createElement('div')
    const previousText = document.createElement('span')
    const caret = document.createElement('span')

    control.style.borderLeftWidth = '2px'
    control.style.borderTopWidth = '3px'
    caret.dataset.mentionsCaret = 'true'
    highlighter.append(previousText, caret)
    control.append(highlighter)

    Object.defineProperty(control, 'getBoundingClientRect', {
      value: () => ({
        left: 20,
        top: 10,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(previousText, 'getBoundingClientRect', {
      value: () => ({
        left: 24,
        top: 30,
        right: 42,
        bottom: 44,
        width: 18,
        height: 14,
      }),
    })
    Object.defineProperty(caret, 'getBoundingClientRect', {
      value: () => ({
        left: 42,
        top: 44,
        right: 42,
        bottom: 44,
        width: 0,
        height: 0,
      }),
    })

    expect(calculateInlineSuggestionPosition({ highlighter })?.position).toEqual({
      left: 20,
      top: 17,
    })
  })

  it('merges pending view-sync flags without dropping prior work', () => {
    const pending = mergePendingViewSync(createPendingViewSync(), {
      resizeTextarea: true,
      syncScroll: true,
      measureSuggestions: true,
    })
    const merged = mergePendingViewSync(pending, {
      measureInline: true,
    })

    expect(merged).toMatchObject({
      resizeTextarea: true,
      syncScroll: true,
      measureSuggestions: true,
      measureInline: true,
      recomputeHighlighter: false,
    })
    expect(
      areSuggestionsPositionsEqual({ left: 1, top: 2, width: 3 }, { left: 1, top: 2, width: 3 })
    ).toBe(true)
  })

  it('reads highlighter typography from a single computed style snapshot', () => {
    const input = document.createElement('textarea')
    const highlighter = document.createElement('div')
    const getComputedStyleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue(
      Object.assign(document.createElement('div').style, {
        getPropertyValue: (property: string) =>
          property === 'line-height' ? '24px' : property === 'letter-spacing' ? '0.08em' : '',
      })
    )

    try {
      const patch = getHighlighterViewPatch(input, highlighter)

      expect(getComputedStyleSpy).toHaveBeenCalledTimes(1)
      expect(patch?.styles).toHaveLength(2)
      expect(patch?.styles).toEqual(
        expect.arrayContaining([
          { property: 'line-height', value: '24px' },
          { property: 'letter-spacing', value: '0.08em' },
        ])
      )
    } finally {
      getComputedStyleSpy.mockRestore()
    }
  })

  it('mirrors the input box onto the highlighter so input-only padding and borders align', () => {
    const input = document.createElement('textarea')
    const highlighter = document.createElement('div')
    const inputBox: Record<string, string> = {
      'padding-top': '8px',
      'padding-left': '12px',
      'border-top-width': '2px',
      'border-left-width': '1px',
      'tab-size': '4',
    }
    const getComputedStyleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue(
      Object.assign(document.createElement('div').style, {
        getPropertyValue: (property: string) => inputBox[property] ?? '',
      })
    )

    try {
      const patch = getHighlighterViewPatch(input, highlighter)

      expect(patch?.styles).toEqual(
        Object.entries(inputBox).map(([property, value]) => ({ property, value }))
      )
      expect(applyHighlighterViewPatch(highlighter, patch)).toBe(true)
      expect(highlighter.style.paddingTop).toBe('8px')
      expect(highlighter.style.borderTopWidth).toBe('2px')
    } finally {
      getComputedStyleSpy.mockRestore()
    }
  })

  describe('highlighter box', () => {
    const layOut = (
      element: HTMLElement,
      box: Partial<Record<'offsetLeft' | 'offsetTop' | 'offsetWidth' | 'offsetHeight', number>> &
        Partial<Record<'clientWidth' | 'clientHeight', number>>,
      offsetParent: Element
    ) => {
      Object.defineProperty(element, 'offsetParent', { configurable: true, value: offsetParent })
      for (const [property, value] of Object.entries(box)) {
        Object.defineProperty(element, property, { configurable: true, value })
      }
    }
    const mockComputedStyle = (values: Record<string, string>) =>
      vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue(
        Object.assign(document.createElement('div').style, {
          getPropertyValue: (property: string) => values[property] ?? '',
        })
      )

    const borderedStyle = {
      'padding-left': '12px',
      'padding-right': '12px',
      'padding-bottom': '8px',
      'border-left-width': '1px',
      'border-right-width': '1px',
      'border-top-width': '1px',
      'border-bottom-width': '1px',
    }

    it('gives the highlighter the border box of a laid-out input', () => {
      const control = document.createElement('div')
      const input = document.createElement('textarea')
      const highlighter = document.createElement('div')
      layOut(input, { offsetLeft: 6, offsetTop: 4, offsetWidth: 181, offsetHeight: 48 }, control)
      layOut(highlighter, {}, control)
      // A fractional width is kept, so lines wrap where the input wraps them.
      Object.defineProperty(input, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 180.75, height: 48 }),
      })
      const getComputedStyleSpy = mockComputedStyle({})

      try {
        const patch = getHighlighterViewPatch(input, highlighter)

        expect(patch?.styles).toEqual([
          { property: 'left', value: '6px' },
          { property: 'top', value: '4px' },
          { property: 'right', value: 'auto' },
          { property: 'bottom', value: 'auto' },
          { property: 'width', value: '180.75px' },
          { property: 'height', value: '48px' },
        ])
        expect(applyHighlighterViewPatch(highlighter, patch)).toBe(true)
        expect(highlighter.style.width).toBe('180.75px')
        expect(highlighter.style.right).toBe('auto')
      } finally {
        getComputedStyleSpy.mockRestore()
      }
    })

    it('uses whole-pixel sizes when a transform scales the measured box', () => {
      const control = document.createElement('div')
      const input = document.createElement('textarea')
      const highlighter = document.createElement('div')
      layOut(input, { offsetLeft: 0, offsetTop: 0, offsetWidth: 200, offsetHeight: 40 }, control)
      layOut(highlighter, {}, control)
      Object.defineProperty(input, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 190, height: 38 }),
      })
      const getComputedStyleSpy = mockComputedStyle({})

      try {
        expect(getHighlighterViewPatch(input, highlighter)?.styles).toEqual(
          expect.arrayContaining([
            { property: 'width', value: '200px' },
            { property: 'height', value: '40px' },
          ])
        )
      } finally {
        getComputedStyleSpy.mockRestore()
      }
    })

    it('adds the room each scrollbar takes to the padding on its side', () => {
      const control = document.createElement('div')
      const input = document.createElement('textarea')
      const highlighter = document.createElement('div')
      // 200 wide with 1px borders and a 15px scrollbar leaves 183 inside.
      layOut(
        input,
        {
          offsetLeft: 0,
          offsetTop: 0,
          offsetWidth: 200,
          offsetHeight: 60,
          clientWidth: 183,
          clientHeight: 58,
        },
        control
      )
      layOut(highlighter, {}, control)
      const getComputedStyleSpy = mockComputedStyle(borderedStyle)

      try {
        expect(getHighlighterViewPatch(input, highlighter)?.styles).toEqual(
          expect.arrayContaining([
            { property: 'padding-right', value: '27px' },
            { property: 'padding-left', value: '12px' },
            { property: 'padding-bottom', value: '8px' },
          ])
        )

        // A scrollbar on the left, as in a right-to-left textarea, moves the client area.
        Object.defineProperty(input, 'clientLeft', { value: 16, configurable: true })
        expect(getHighlighterViewPatch(input, highlighter)?.styles).toEqual(
          expect.arrayContaining([
            { property: 'padding-right', value: '12px' },
            { property: 'padding-left', value: '27px' },
          ])
        )

        // `scrollbar-gutter: stable both-edges` reserves 15px on each side.
        getComputedStyleSpy.mockRestore()
        const bothEdgesSpy = mockComputedStyle({
          ...borderedStyle,
          'scrollbar-gutter': 'stable both-edges',
        })
        Object.defineProperty(input, 'clientWidth', { value: 168, configurable: true })
        try {
          for (const clientLeft of [1, 16]) {
            Object.defineProperty(input, 'clientLeft', { value: clientLeft, configurable: true })
            expect(getHighlighterViewPatch(input, highlighter)?.styles).toEqual(
              expect.arrayContaining([
                { property: 'padding-right', value: '27px' },
                { property: 'padding-left', value: '27px' },
              ])
            )
          }
        } finally {
          bothEdgesSpy.mockRestore()
        }
      } finally {
        getComputedStyleSpy.mockRestore()
      }
    })

    it('keeps the padding of an input whose client size leaves it out, as in Chrome 159', () => {
      const input = document.createElement('input')
      // Measured in Chrome 159: 360 wide with 1px borders and 12px of padding on each side.
      const measured = { offsetWidth: 360, offsetHeight: 29, clientWidth: 334, clientHeight: 27 }
      layOut(input, measured, document.body)
      Object.defineProperty(input, 'clientLeft', { value: 13, configurable: true })
      const readProps: string[] = []
      const getComputedStyleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue(
        Object.assign(document.createElement('div').style, {
          getPropertyValue: (property: string) => {
            readProps.push(property)
            return borderedStyle[property as keyof typeof borderedStyle] ?? ''
          },
        })
      )

      try {
        const patch = getHighlighterViewPatch(input, document.createElement('div'))

        const paddings = patch?.styles.filter(({ property }) => property in borderedStyle)
        expect(
          Object.fromEntries(paddings?.map(({ property, value }) => [property, value]) ?? [])
        ).toEqual(borderedStyle)
        expect(readProps).not.toContain('scrollbar-gutter')
      } finally {
        getComputedStyleSpy.mockRestore()
      }
    })

    it('keeps the iOS textarea shift off the highlighter', () => {
      const control = document.createElement('div')
      const input = document.createElement('textarea')
      const highlighter = document.createElement('div')
      // The structural margins (1px down, 3px left) move the textarea by this much.
      layOut(input, { offsetLeft: -3, offsetTop: 1, offsetWidth: 200, offsetHeight: 40 }, control)
      layOut(highlighter, {}, control)
      const userAgentSpy = vi
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')
      const getComputedStyleSpy = mockComputedStyle({})

      try {
        expect(getHighlighterViewPatch(input, highlighter)?.styles).toEqual(
          expect.arrayContaining([
            { property: 'left', value: '0px' },
            { property: 'top', value: '0px' },
          ])
        )
      } finally {
        getComputedStyleSpy.mockRestore()
        userAgentSpy.mockRestore()
      }
    })

    it('leaves the box alone while the input is not laid out', () => {
      const input = document.createElement('textarea')
      const highlighter = document.createElement('div')
      const getComputedStyleSpy = mockComputedStyle({})

      try {
        expect(getHighlighterViewPatch(input, highlighter)?.styles).toEqual([])
      } finally {
        getComputedStyleSpy.mockRestore()
      }
    })
  })

  it('measures the caret inside a bordered highlighter', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')

    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({ left: 100, top: 50, right: 0, bottom: 0, width: 0, height: 0 }),
    })
    Object.defineProperty(container, 'getBoundingClientRect', {
      value: () => ({ left: 90, top: 40, right: 0, bottom: 0, width: 0, height: 0 }),
    })
    Object.defineProperty(highlighter, 'clientLeft', { value: 12, configurable: true })
    Object.defineProperty(highlighter, 'clientTop', { value: 12, configurable: true })
    Object.defineProperty(container, 'clientLeft', { value: 2, configurable: true })
    Object.defineProperty(container, 'clientTop', { value: 2, configurable: true })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 400, configurable: true })

    const at = (resolvedPortalHost: Element | null) =>
      calculateSuggestionsPosition({
        caretPosition: { left: 30, top: 20 },
        suggestionsPlacement: 'below',
        anchorMode: 'caret',
        resolvedPortalHost,
        suggestions,
        highlighter,
        container,
      })

    // Viewport caret: 100 + 12 + 30 = 142 across, 50 + 12 + 20 = 82 down.
    expect(at(document.body)).toMatchObject({ position: 'fixed', left: 142, top: 82 })
    // In the container's padding box: 142 - 90 - 2 = 50 across, 82 - 40 - 2 = 40 down.
    expect(at(null)).toEqual({ left: 50, top: 40, width: 200 })
  })

  describe('suggestions in the container', () => {
    const lay = (
      element: HTMLElement,
      box: { left: number; top: number; width: number; height: number },
      layout: Record<string, number> = {}
    ): void => {
      Object.defineProperty(element, 'getBoundingClientRect', {
        value: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
        configurable: true,
      })
      for (const [property, value] of Object.entries(layout)) {
        Object.defineProperty(element, property, { value, configurable: true })
      }
    }
    const listWithMinimum = (minWidth = '', maxWidth = ''): HTMLDivElement => {
      const suggestions = document.createElement('div')
      suggestions.style.minWidth = minWidth
      suggestions.style.maxWidth = maxWidth
      return suggestions
    }
    const place = (
      highlighter: HTMLDivElement,
      container: HTMLDivElement,
      options: {
        anchorMode?: 'caret' | 'left'
        portal?: boolean
        minWidth?: string
        maxWidth?: string
        caretLeft?: number
      } = {}
    ) =>
      calculateSuggestionsPosition({
        caretPosition: { left: options.caretLeft ?? 30, top: 20 },
        suggestionsPlacement: 'below',
        anchorMode: options.anchorMode ?? 'caret',
        resolvedPortalHost: options.portal === true ? document.body : null,
        suggestions: listWithMinimum(options.minWidth, options.maxWidth),
        highlighter,
        container,
      })

    it('stays at the caret when the container scrolls', () => {
      const highlighter = document.createElement('div')
      const container = document.createElement('div')
      lay(
        container,
        { left: 90, top: 40, width: 400, height: 300 },
        {
          offsetWidth: 400,
          offsetHeight: 300,
          clientLeft: 2,
          clientTop: 2,
        }
      )
      const scrollBy = (scrollTop: number) => {
        container.scrollTop = scrollTop
        lay(
          highlighter,
          { left: 100, top: 50 - scrollTop, width: 200, height: 100 },
          {
            offsetWidth: 200,
            offsetHeight: 100,
            clientLeft: 12,
            clientTop: 12,
          }
        )
        return place(highlighter, container)
      }

      expect(scrollBy(0)).toEqual({ left: 50, top: 40, width: 200 })
      // The list scrolls with the container's content, so its offset stays the same.
      expect(scrollBy(24)).toEqual({ left: 50, top: 40, width: 200 })
    })

    it("places the list in the container's own pixels under a scaled ancestor", () => {
      const highlighter = document.createElement('div')
      const container = document.createElement('div')
      // scale(2): the container's 12px border is 24 screen pixels.
      lay(
        container,
        { left: 0, top: 0, width: 800, height: 600 },
        {
          offsetWidth: 400,
          offsetHeight: 300,
          clientLeft: 12,
          clientTop: 12,
        }
      )
      lay(
        highlighter,
        { left: 24, top: 24, width: 400, height: 200 },
        {
          offsetWidth: 200,
          offsetHeight: 100,
        }
      )

      expect(place(highlighter, container)).toEqual({ left: 30, top: 20, width: 200 })
      expect(place(highlighter, container, { portal: true })).toMatchObject({
        left: 84,
        top: 64,
      })
    })

    it('keeps the input width in caret mode inside a wider control', () => {
      const control = document.createElement('div')
      const highlighter = document.createElement('div')
      const container = document.createElement('div')
      control.append(highlighter)
      lay(container, { left: 0, top: 0, width: 900, height: 100 }, { offsetWidth: 900 })
      lay(control, { left: 0, top: 0, width: 900, height: 100 }, { offsetWidth: 900 })
      lay(
        highlighter,
        { left: 18, top: 0, width: 240, height: 40 },
        {
          offsetWidth: 240,
          offsetHeight: 40,
        }
      )

      // The caret is at 18 + 30 = 48; a list as wide as the control would have to move left.
      expect(place(highlighter, container)).toEqual({ left: 48, top: 20, width: 240 })
      expect(place(highlighter, container, { portal: true })).toMatchObject({
        left: 48,
        width: 240,
      })
    })

    describe('with a maximum width of its own', () => {
      // CSS lets a maximum win over the width the list is given, so the list is placed by the
      // narrower of the two. The input is 340px wide, in a viewport 40px wider than it.
      const viewportWidth = window.innerWidth
      const inputAt = (left: number) => {
        const control = document.createElement('div')
        const highlighter = document.createElement('div')
        const container = document.createElement('div')
        control.append(highlighter)
        const box = { left, top: 0, width: 340, height: 40 }
        lay(control, box, { offsetWidth: 340 })
        lay(container, box, { offsetWidth: 340 })
        lay(highlighter, box, { offsetWidth: 340, offsetHeight: 40 })
        return [highlighter, container] as const
      }
      // As a 340px input on a 380px screen: there is 20px beside it.
      const narrowScreen = inputAt(viewportWidth - 360)
      const caret = { caretLeft: 178 }
      const caretOnScreen = viewportWidth - 360 + 178

      it('opens a portaled list that fits beside the caret there', () => {
        // Placed by the input's 340px, the list starts 158px before the caret.
        expect(place(...narrowScreen, { portal: true, ...caret })).toMatchObject({
          left: caretOnScreen - 158,
          width: 340,
        })
        // It is 200px wide on screen, so it only has to move 18px to stay in view.
        expect(place(...narrowScreen, { portal: true, maxWidth: '200px', ...caret })).toMatchObject(
          {
            left: caretOnScreen - 18,
            width: 340,
          }
        )
        // Where it fits whole, it starts at the caret.
        expect(
          place(...narrowScreen, { portal: true, maxWidth: '200px', caretLeft: 60 })
        ).toMatchObject({ left: viewportWidth - 360 + 60, width: 340 })
      })

      it('ends an inline list at the edge of its container only when it would pass it', () => {
        expect(place(...narrowScreen, { ...caret })).toEqual({ right: 0, top: 20, width: 340 })
        expect(place(...narrowScreen, { maxWidth: '200px', ...caret })).toEqual({
          right: 0,
          top: 20,
          width: 340,
        })
        expect(place(...narrowScreen, { maxWidth: '200px', caretLeft: 60 })).toEqual({
          left: 60,
          top: 20,
          width: 340,
        })
      })

      it('lets a minimum win over a smaller maximum, as CSS does', () => {
        expect(
          place(...narrowScreen, { portal: true, minWidth: '300px', maxWidth: '200px', ...caret })
        ).toMatchObject({ left: viewportWidth - 300 })
      })

      it('adds padding and borders to a content-box maximum', () => {
        const [highlighter, container] = narrowScreen
        const suggestions = listWithMinimum('', '180px')
        suggestions.style.padding = '0 8px'
        suggestions.style.border = '2px solid'
        const position = calculateSuggestionsPosition({
          caretPosition: { left: 178, top: 20 },
          suggestionsPlacement: 'below',
          anchorMode: 'caret',
          resolvedPortalHost: document.body,
          suggestions,
          highlighter,
          container,
        })
        // 180 + 2 * 8 + 2 * 2 = 200px on screen.
        expect(position).toMatchObject({ left: caretOnScreen - 18 })
      })

      it('places a list by the width it is given when its maximum is not in pixels', () => {
        for (const nonPixel of ['none', '50%', 'fit-content', '0px']) {
          expect(
            place(...narrowScreen, { portal: true, maxWidth: nonPixel, ...caret })
          ).toMatchObject({ left: caretOnScreen - 158 })
        }
      })
    })

    describe('with a minimum width of its own', () => {
      // CSS lets a minimum win over the width the list is given, so the list is placed by
      // the wider of the two. The input is 200px wide and the caret is 30px into it.
      const inputAt = (left: number, containerWidth = 200) => {
        const control = document.createElement('div')
        const highlighter = document.createElement('div')
        const container = document.createElement('div')
        control.append(highlighter)
        lay(control, { left, top: 0, width: 200, height: 40 }, { offsetWidth: 200 })
        lay(
          container,
          { left, top: 0, width: containerWidth, height: 100 },
          { offsetWidth: containerWidth }
        )
        lay(
          highlighter,
          { left, top: 0, width: 200, height: 40 },
          { offsetWidth: 200, offsetHeight: 40 }
        )
        return [highlighter, container] as const
      }
      const viewportWidth = window.innerWidth

      it('keeps a portaled list inside the viewport', () => {
        const atRightEdge = inputAt(viewportWidth - 220)

        // Placed by the input's 200px, the list ends at the viewport's edge.
        expect(place(...atRightEdge, { portal: true })).toMatchObject({
          left: viewportWidth - 200,
          width: 200,
        })
        // It is 256px wide on screen, whatever width it is given.
        expect(place(...atRightEdge, { portal: true, minWidth: '256px' })).toMatchObject({
          left: viewportWidth - 256,
          width: 200,
        })
      })

      it('leaves a list that fits at the caret', () => {
        expect(place(...inputAt(100), { portal: true, minWidth: '256px' })).toMatchObject({
          left: 130,
          width: 200,
        })
        expect(place(...inputAt(0, 300), { minWidth: '256px' })).toEqual({
          left: 30,
          top: 20,
          width: 200,
        })
      })

      it('keeps the start of a portaled list in view when no place fits it', () => {
        const wider = `${(viewportWidth + 500).toString()}px`

        expect(
          place(...inputAt(viewportWidth - 220), { portal: true, minWidth: wider })
        ).toMatchObject({ left: 0 })
      })

      it('ends a list in the container at its edge when the minimum would pass it', () => {
        // 30 + 200 stays inside the 300px container; 30 + 280 does not.
        expect(place(...inputAt(0, 300))).toEqual({ left: 30, top: 20, width: 200 })
        expect(place(...inputAt(0, 300), { minWidth: '280px' })).toEqual({
          right: 0,
          top: 20,
          width: 200,
        })
      })

      // No place in a 200px container fits 256px. The list is placed as one that fits, and
      // only moved when that place is outside the viewport.
      it('ends a list wider than its container at the edge where that is in the viewport', () => {
        // It starts 56px before the container, as a list with a wider minimum always has.
        // Beside the caret it would be cut off by a panel that ends where the input does.
        const flush = { right: 0, top: 20, width: 200 }

        expect(place(...inputAt(400), { minWidth: '256px' })).toEqual(flush)
        expect(place(...inputAt(viewportWidth - 220), { minWidth: '256px' })).toEqual(flush)
      })

      it('moves a list wider than its container back into the viewport', () => {
        // Ending at the edge of a container at 8px to 208px, the list would start at -48px.
        expect(place(...inputAt(8), { minWidth: '256px' })).toEqual({
          left: -8,
          top: 20,
          width: 200,
        })

        // Pinned to a control at the right edge, it would end 36px past the viewport.
        const containerLeft = viewportWidth - 220
        expect(place(...inputAt(containerLeft), { anchorMode: 'left', minWidth: '256px' })).toEqual(
          { left: viewportWidth - 256 - containerLeft, top: 20, width: 200 }
        )
        // With room, it stays pinned.
        expect(place(...inputAt(8), { anchorMode: 'left', minWidth: '256px' })).toEqual({
          left: 0,
          top: 20,
          width: 200,
        })
      })

      it('places a list by the width it is given when its minimum is not in pixels', () => {
        // A percentage or keyword is not resolved in pixels here.
        for (const nonPixel of ['300%', 'auto', 'fit-content', 'max-content', '0px']) {
          expect(
            place(...inputAt(viewportWidth - 220), { portal: true, minWidth: nonPixel })
          ).toMatchObject({ left: viewportWidth - 200 })
          expect(place(...inputAt(0, 300), { minWidth: nonPixel })).toMatchObject({ left: 30 })
        }
      })

      it('ignores malformed or negative pixel minimum widths instead of producing NaN', () => {
        const originalGetComputedStyle = globalThis.getComputedStyle
        const atRightEdge = inputAt(viewportWidth - 220)

        for (const raw of ['px', 'NaNpx', '-20px']) {
          Object.defineProperty(globalThis, 'getComputedStyle', {
            configurable: true,
            writable: true,
            value: () =>
              Object.assign(document.createElement('div').style, {
                getPropertyValue: (prop: string) => (prop === 'min-width' ? raw : ''),
              }),
          })
          try {
            expect(place(...atRightEdge, { portal: true })).toMatchObject({
              left: viewportWidth - 200,
              width: 200,
            })
          } finally {
            Object.defineProperty(globalThis, 'getComputedStyle', {
              configurable: true,
              writable: true,
              value: originalGetComputedStyle,
            })
          }
        }
      })

      it('keeps the start of an inline list wider than the viewport in view', () => {
        const wider = `${(viewportWidth + 100).toString()}px`
        expect(place(...inputAt(24, 200), { minWidth: wider })).toEqual({
          left: -24,
          top: 20,
          width: 200,
        })
      })

      it('clamps a portaled left-anchored list with a minimum width inside the viewport', () => {
        expect(
          place(...inputAt(viewportWidth - 200, 200), {
            portal: true,
            anchorMode: 'left',
            minWidth: '256px',
          })
        ).toMatchObject({
          position: 'fixed',
          left: viewportWidth - 256,
          width: 200,
        })
      })

      it('scales an inline list minimum width under a scaled container', () => {
        const highlighter = document.createElement('div')
        const container = document.createElement('div')
        // scale(2): 300 layout px container is 600 screen px; 280 layout px minWidth is 560 screen px.
        lay(
          container,
          { left: 0, top: 0, width: 600, height: 200 },
          { offsetWidth: 300, offsetHeight: 100 }
        )
        lay(
          highlighter,
          { left: 0, top: 0, width: 400, height: 80 },
          { offsetWidth: 200, offsetHeight: 40 }
        )
        // Caret at 30 * 2 = 60 screen px; 60 + 560 = 620 > 600, while 560 <= 600 -> right: 0.
        expect(place(highlighter, container, { minWidth: '280px' })).toEqual({
          right: 0,
          top: 20,
          width: 200,
        })
      })

      it('accounts for horizontal padding and borders on a content-box minimum width, and not on border-box', () => {
        const atRightEdge = inputAt(viewportWidth - 220)
        const makeStyledList = (boxSizing: string) => {
          const suggestions = document.createElement('div')
          suggestions.style.minWidth = '256px'
          suggestions.style.boxSizing = boxSizing
          suggestions.style.paddingLeft = '8px'
          suggestions.style.paddingRight = '8px'
          suggestions.style.borderLeftWidth = '1px'
          suggestions.style.borderRightWidth = '1px'
          return suggestions
        }

        // content-box: rendered width is 256 + 16 + 2 = 274px.
        expect(
          calculateSuggestionsPosition({
            caretPosition: { left: 30, top: 20 },
            suggestionsPlacement: 'below',
            anchorMode: 'caret',
            resolvedPortalHost: document.body,
            suggestions: makeStyledList('content-box'),
            highlighter: atRightEdge[0],
            container: atRightEdge[1],
          })
        ).toMatchObject({
          left: viewportWidth - 274,
          width: 200,
        })

        // border-box: rendered width stays 256px.
        expect(
          calculateSuggestionsPosition({
            caretPosition: { left: 30, top: 20 },
            suggestionsPlacement: 'below',
            anchorMode: 'caret',
            resolvedPortalHost: document.body,
            suggestions: makeStyledList('border-box'),
            highlighter: atRightEdge[0],
            container: atRightEdge[1],
          })
        ).toMatchObject({
          left: viewportWidth - 256,
          width: 200,
        })
      })

      it('applies portaled CSS margins after clamping visual edges to the viewport', () => {
        const atRightEdge = inputAt(viewportWidth - 220)
        const suggestions = document.createElement('div')
        suggestions.style.minWidth = '256px'
        suggestions.style.marginLeft = '8px'
        suggestions.style.marginTop = '6px'
        Object.defineProperty(suggestions, 'offsetHeight', { value: 60, configurable: true })

        // Right edge clamps visual left to viewportWidth - 256; subtracting 8px margin puts CSS
        // left at viewportWidth - 264 so the rendered box spans [viewportWidth - 256, viewportWidth].
        expect(
          calculateSuggestionsPosition({
            caretPosition: { left: 30, top: 20 },
            suggestionsPlacement: 'above',
            anchorMode: 'caret',
            resolvedPortalHost: document.body,
            suggestions,
            highlighter: atRightEdge[0],
            container: atRightEdge[1],
          })
        ).toEqual({
          position: 'fixed',
          left: viewportWidth - 264,
          // Above clamps visual top to 0; subtracting 6px margin yields -6 so visual top stays 0.
          top: -6,
          width: 200,
        })
      })

      it('uses the container padding-box clientWidth when available for inline overflow checks', () => {
        const highlighter = document.createElement('div')
        const container = document.createElement('div')
        // 300px border-box with 10px borders -> 280px padding-box (clientWidth).
        lay(
          container,
          { left: 0, top: 0, width: 300, height: 100 },
          { offsetWidth: 300, clientWidth: 280, clientLeft: 10 }
        )
        lay(
          highlighter,
          { left: 10, top: 0, width: 200, height: 40 },
          { offsetWidth: 200, offsetHeight: 40 }
        )
        // Caret at 10 + 30 = 40; target.x = 10; padding right edge = 290.
        // 40 + 256 = 296 > 290 (while 296 <= 310 border-box overshoot) -> right: 0.
        expect(place(highlighter, container, { minWidth: '256px' })).toEqual({
          right: 0,
          top: 20,
          width: 200,
        })
      })

      it('reads computed styles from the suggestions element once during portal placement', () => {
        const spy = vi.spyOn(globalThis, 'getComputedStyle')
        const [highlighter, container] = inputAt(100)
        const suggestions = listWithMinimum('256px')

        try {
          calculateSuggestionsPosition({
            caretPosition: { left: 30, top: 20 },
            suggestionsPlacement: 'below',
            anchorMode: 'caret',
            resolvedPortalHost: document.body,
            suggestions,
            highlighter,
            container,
          })
          const suggestionCalls = spy.mock.calls.filter(([element]) => element === suggestions)
          expect(suggestionCalls).toHaveLength(1)
        } finally {
          spy.mockRestore()
        }
      })
    })

    describe('pinned to its control', () => {
      const viewportWidth = window.innerWidth
      const pinTo = (
        control: { left: number; width: number },
        root: { left: number; width: number } = control,
        minWidth = ''
      ) => {
        const controlElement = document.createElement('div')
        const highlighter = document.createElement('div')
        const container = document.createElement('div')
        controlElement.append(highlighter)
        for (const [element, { left, width }] of [
          [controlElement, control],
          [highlighter, control],
          [container, root],
        ] as const) {
          lay(element, { left, top: 0, width, height: 40 }, { offsetWidth: width })
        }
        const position = place(highlighter, container, { anchorMode: 'left', minWidth })
        // Where the list starts on screen, to compare with the control.
        return { ...position, screenLeft: root.left + (position?.left ?? Number.NaN) }
      }

      it('starts where a control that runs past the viewport starts', () => {
        // Such as an 800px editor in a 600px panel that scrolls: moved left to end inside the
        // viewport, the list would start before the panel, which clips it.
        expect(pinTo({ left: viewportWidth - 624, width: 800 })).toMatchObject({
          left: 0,
          width: 800,
        })

        // A control wider than the viewport, before and after the page scrolls.
        const wide = viewportWidth + 376
        expect(pinTo({ left: 24, width: wide })).toMatchObject({ left: 0, width: wide })
        expect(pinTo({ left: -276, width: wide })).toMatchObject({ left: 0, width: wide })

        // Room beside the control in its container, such as padding, does not move the list.
        expect(pinTo({ left: 40, width: wide }, { left: 24, width: wide + 32 })).toMatchObject({
          left: 16,
          width: wide,
        })
      })

      it('moves back into the viewport when it is wider than its control', () => {
        const control = { left: viewportWidth - 200, width: 200 }
        const container = { left: viewportWidth - 300, width: 300 }

        expect(pinTo(control, container, '256px').screenLeft).toBe(viewportWidth - 256)
      })

      it('does not start before the container it fits in', () => {
        // The control is in view and the end of its container is not, as in a panel that scrolls
        // and starts where the container does.
        const start = viewportWidth - 224

        expect(
          pinTo({ left: start, width: 200 }, { left: start, width: 300 }, '256px').screenLeft
        ).toBe(start)
      })

      it('moves no further than its control needs, or than the start of the viewport', () => {
        const container = { left: -276, width: viewportWidth + 600 }

        // The control ends 50px past the viewport, so the list may too.
        expect(
          pinTo({ left: viewportWidth - 150, width: 200 }, container, '256px').screenLeft
        ).toBe(viewportWidth - 206)
        // No place in the viewport fits this one.
        expect(
          pinTo({ left: 24, width: 200 }, container, `${(viewportWidth + 100).toString()}px`)
            .screenLeft
        ).toBe(0)
      })
    })

    // The probe's box lands where the browser would put the list: in a containing block
    // whose padding edge is at (20, 10) on screen, scaled by `scale`. The browser may round
    // the box's offset size.
    const placeInProbedHost = (scale: number, offsetSize = 100, minWidth = '') => {
      const host = document.createElement('div')
      const highlighter = document.createElement('div')
      document.body.append(host)
      const append = host.append.bind(host)
      vi.spyOn(host, 'append').mockImplementation((...nodes) => {
        for (const node of nodes) {
          const box = node instanceof HTMLElement ? node.firstElementChild : null
          if (box instanceof HTMLElement) {
            lay(
              box,
              { left: 20, top: 10, width: 100 * scale, height: 100 * scale },
              { offsetWidth: offsetSize, offsetHeight: offsetSize }
            )
          }
        }
        append(...nodes)
      })
      // Large enough that its own scale reads past the rounding of its offset size.
      lay(
        highlighter,
        { left: 40, top: 20, width: 400 * scale, height: 300 * scale },
        { offsetWidth: 400, offsetHeight: 300 }
      )

      try {
        return calculateSuggestionsPosition({
          caretPosition: { left: 30, top: 20 },
          suggestionsPlacement: 'below',
          anchorMode: 'caret',
          resolvedPortalHost: host,
          suggestions: listWithMinimum(minWidth),
          highlighter,
          container: document.createElement('div'),
        })
      } finally {
        // The probe is gone again.
        expect(host.childNodes).toHaveLength(0)
        host.remove()
      }
    }

    it("places a portaled list in its containing block's own pixels", () => {
      // On screen the caret is at 40 + 30 × 2 = 100 across, 20 + 20 × 2 = 60 down.
      expect(placeInProbedHost(2)).toEqual({ position: 'fixed', left: 40, top: 25, width: 400 })
    })

    it("scales a portaled list's minimum width as its other lengths", () => {
      // The list is 800px wide on screen and at the caret, 100px across. A minimum of 500 of
      // its own pixels is 1000px on screen, which clamps its visual start to viewportWidth - 1000.
      const expectedScreenLeft = Math.max(0, window.innerWidth - 1000)
      expect(placeInProbedHost(2, 100, '500px')).toEqual({
        position: 'fixed',
        left: (expectedScreenLeft - 20) / 2,
        top: 25,
        width: 400,
      })
    })

    it('keeps a scale close to 1 that the probe measures', () => {
      // 0.994 is less than a pixel off on the probe, but every pixel counts far from the origin.
      const position = placeInProbedHost(0.994)
      expect(position?.left).toBeCloseTo((40 + 30 * 0.994 - 20) / 0.994, 6)
      expect(position?.top).toBeCloseTo((20 + 20 * 0.994 - 10) / 0.994, 6)
    })

    it("reads the probe's scale against its own size, not its rounded offset size", () => {
      // WebKit reports an offset size of 101 for the 100px box at a fractional zoom.
      const position = placeInProbedHost(0.6065, 101)
      expect(position?.left).toBeCloseTo((40 + 30 * 0.6065 - 20) / 0.6065, 6)
      expect(position?.top).toBeCloseTo((20 + 20 * 0.6065 - 10) / 0.6065, 6)
      expect(position?.width).toBeCloseTo(400, 6)
    })

    it("measures a portaled list's position with the list's own zoom", () => {
      const host = document.createElement('div')
      const suggestions = document.createElement('div')
      suggestions.style.setProperty('zoom', '0.8')
      document.body.append(host)
      host.append(suggestions)
      const zooms: string[] = []
      const append = host.append.bind(host)
      vi.spyOn(host, 'append').mockImplementation((...nodes) => {
        for (const node of nodes) {
          const box = node instanceof HTMLElement ? node.firstElementChild : null
          if (node instanceof HTMLElement && box instanceof HTMLElement) {
            zooms.push(node.style.getPropertyValue('zoom'), box.style.getPropertyValue('zoom'))
          }
        }
        append(...nodes)
      })

      try {
        calculateSuggestionsPosition({
          caretPosition: { left: 0, top: 0 },
          suggestionsPlacement: 'below',
          anchorMode: 'caret',
          resolvedPortalHost: host,
          suggestions,
          highlighter: document.createElement('div'),
          container: document.createElement('div'),
        })
      } finally {
        host.remove()
      }

      // The probe is zoomed as the list is; the box measured inside it adds no zoom of its own.
      expect(zooms).toEqual(['0.8', '1'])
    })

    it('measures the caret line in screen pixels when placing a list above it', () => {
      const highlighter = document.createElement('div')
      const suggestions = document.createElement('div')
      highlighter.style.fontSize = '16px'
      lay(
        highlighter,
        { left: 0, top: 100, width: 400, height: 200 },
        {
          offsetWidth: 200,
          offsetHeight: 100,
        }
      )
      lay(suggestions, { left: 0, top: 0, width: 0, height: 0 }, { offsetHeight: 50 })

      // The caret line ends at 100 + 20 × 2 = 140 and is 16 × 2 = 32 tall, so it starts at
      // 108, where the list must end.
      expect(
        calculateSuggestionsPosition({
          caretPosition: { left: 0, top: 20 },
          suggestionsPlacement: 'above',
          anchorMode: 'caret',
          resolvedPortalHost: document.body,
          suggestions,
          highlighter,
          container: document.createElement('div'),
        })
      ).toMatchObject({ top: 108 - 50 })
    })

    it('pins the list to the control edge in left anchor mode, past the input margin', () => {
      const control = document.createElement('div')
      const highlighter = document.createElement('div')
      const container = document.createElement('div')
      control.append(highlighter)
      lay(container, { left: 50, top: 10, width: 300, height: 100 }, { offsetWidth: 300 })
      lay(control, { left: 50, top: 10, width: 300, height: 100 }, { offsetWidth: 300 })
      // The input, and so the highlighter, has a 48px margin.
      lay(
        highlighter,
        { left: 98, top: 58, width: 204, height: 4 },
        {
          offsetWidth: 204,
          offsetHeight: 4,
        }
      )

      expect(place(highlighter, container, { anchorMode: 'left', portal: true })).toMatchObject({
        left: 50,
        width: 300,
      })
      expect(place(highlighter, container, { anchorMode: 'left' })).toMatchObject({
        left: 0,
        width: 300,
      })
    })
  })

  it('returns null or zero from guard paths', () => {
    expect(
      calculateSuggestionsPosition({
        caretPosition: null,
        suggestionsPlacement: 'below',
        anchorMode: 'caret',
        resolvedPortalHost: null,
        suggestions: null,
        highlighter: null,
        container: null,
      })
    ).toBeNull()
    expect(calculateInlineSuggestionPosition({ highlighter: null })).toBeNull()
    expect(getHighlighterViewPatch(null, document.createElement('div'))).toBeNull()
    expect(getHighlighterViewPatch(document.createElement('textarea'), null)).toBeNull()
  })

  it('anchors non-portal suggestions to the right edge when the popup would overflow', () => {
    const highlighter = document.createElement('div')
    const suggestions = document.createElement('div')
    const container = document.createElement('div')

    highlighter.style.fontSize = '16px'
    Object.defineProperty(highlighter, 'getBoundingClientRect', {
      value: () => ({
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      }),
    })
    Object.defineProperty(highlighter, 'offsetWidth', { value: 200, configurable: true })
    Object.defineProperty(container, 'offsetWidth', { value: 120, configurable: true })
    Object.defineProperty(suggestions, 'offsetHeight', { value: 20, configurable: true })

    const position = calculateSuggestionsPosition({
      caretPosition: { left: 90, top: 12 },
      suggestionsPlacement: 'below',
      anchorMode: 'caret',
      resolvedPortalHost: null,
      suggestions,
      highlighter,
      container,
    })

    expect(position).toEqual({
      right: 0,
      top: 12,
      width: 120,
    })
  })

  it('returns zero when computed style APIs are unavailable', () => {
    const detachedDocument = document.implementation.createHTMLDocument('detached')
    const detachedElement = detachedDocument.createElement('div')

    Object.defineProperty(detachedDocument, 'defaultView', {
      configurable: true,
      value: {},
    })

    expect(getComputedStyleLengthProp(detachedElement, 'font-size')).toBe(0)
  })

  it('falls back to the global computed-style API when a detached document has no view', () => {
    const detachedDocument = document.implementation.createHTMLDocument('detached')
    const detachedElement = detachedDocument.createElement('div')
    const originalGetComputedStyle = globalThis.getComputedStyle

    Object.defineProperty(detachedDocument, 'defaultView', {
      configurable: true,
      value: null,
    })
    Object.defineProperty(globalThis, 'getComputedStyle', {
      configurable: true,
      writable: true,
      value: () =>
        Object.assign(document.createElement('div').style, { getPropertyValue: () => '18px' }),
    })

    try {
      expect(getComputedStyleLengthProp(detachedElement, 'font-size')).toBe(18)
    } finally {
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: originalGetComputedStyle,
      })
    }
  })

  it('returns zero for non-finite computed style lengths', () => {
    const element = document.createElement('div')
    const originalGetComputedStyle = globalThis.getComputedStyle
    Object.defineProperty(globalThis, 'getComputedStyle', {
      configurable: true,
      writable: true,
      value: () =>
        Object.assign(document.createElement('div').style, {
          getPropertyValue: () => 'not-a-number',
        }),
    })

    try {
      expect(getComputedStyleLengthProp(element, 'font-size')).toBe(0)
    } finally {
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: originalGetComputedStyle,
      })
    }
  })

  it('applies multiline mobile safari offsets but not single-line offsets', () => {
    const originalUserAgent = globalThis.navigator.userAgent
    Object.defineProperty(globalThis.navigator, 'userAgent', {
      configurable: true,
      value: 'iPhone',
    })

    try {
      expect(getInputInlineStyle(false)).toMatchObject({
        marginLeft: -3,
        marginTop: 1,
      })
      expect(getInputInlineStyle(true)).toEqual({
        position: 'relative',
        display: 'block',
        background: 'transparent',
      })
    } finally {
      Object.defineProperty(globalThis.navigator, 'userAgent', {
        configurable: true,
        value: originalUserAgent,
      })
    }
  })

  it('creates textarea resize patches and ignores non-textareas', () => {
    const textarea = document.createElement('textarea')
    Object.defineProperty(textarea, 'scrollHeight', { value: 32, configurable: true })

    const patch = getTextareaResizePatch(textarea, {
      autoResize: true,
      singleLine: false,
    })

    expect(patch).toEqual({
      height: '32px',
      overflowY: 'hidden',
    })
    expect(
      getTextareaResizePatch(document.createElement('input'), {
        autoResize: true,
        singleLine: false,
      })
    ).toBeNull()
    expect(
      getTextareaResizePatch(document.createElement('input'), {
        autoResize: false,
        singleLine: false,
      })
    ).toBeNull()
    // With auto-resize off, a height is the app's own and stays.
    expect(
      getTextareaResizePatch(textarea, {
        autoResize: false,
        singleLine: false,
      })
    ).toBeNull()
    // One that auto-resize set is taken back when it is turned off.
    expect(
      getTextareaResizePatch(textarea, { autoResize: false, singleLine: false }, true)
    ).toEqual({
      height: '',
      overflowY: '',
    })
    expect(getTextareaResizePatch(document.createElement('input'), {}, true)).toBeNull()
  })

  it('leaves the overflow of an auto-resized textarea alone once the text passes its maximum height', () => {
    const textarea = document.createElement('textarea')
    const originalGetComputedStyle = globalThis.getComputedStyle
    const resizeWith = (maxHeight: string | undefined, scrollHeight: number) => {
      Object.defineProperty(textarea, 'scrollHeight', { value: scrollHeight, configurable: true })
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: () =>
          ({ borderTopWidth: '1px', borderBottomWidth: '1px', maxHeight }) as CSSStyleDeclaration,
      })
      return getTextareaResizePatch(textarea, { autoResize: true })
    }

    try {
      // While the text fits, nothing can scroll, so no scrollbar may flash during the resize.
      expect(resizeWith('80px', 60)).toEqual({ height: '62px', overflowY: 'hidden' })
      expect(resizeWith('80px', 78)).toEqual({ height: '80px', overflowY: 'hidden' })
      // Past the limit the textarea's own overflow applies, so `overflow-y: auto` scrolls.
      expect(resizeWith('80px', 79)).toEqual({ height: '81px', overflowY: '' })
      expect(resizeWith('80.5px', 200)).toEqual({ height: '202px', overflowY: '' })
      // No limit in pixels: the textarea grows with its text.
      for (const noLimit of ['none', '50%', '', undefined]) {
        expect(resizeWith(noLimit, 200)).toEqual({ height: '202px', overflowY: 'hidden' })
      }
    } finally {
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: originalGetComputedStyle,
      })
    }
  })

  it('takes back only its own height for single-line inputs and ignores blank border widths', () => {
    const textarea = document.createElement('textarea')
    const originalGetComputedStyle = globalThis.getComputedStyle

    Object.defineProperty(textarea, 'scrollHeight', { value: 30, configurable: true })
    Object.defineProperty(globalThis, 'getComputedStyle', {
      configurable: true,
      writable: true,
      value: () =>
        ({
          borderTopWidth: '',
          borderBottomWidth: undefined,
        }) as unknown as CSSStyleDeclaration,
    })

    try {
      expect(
        getTextareaResizePatch(textarea, {
          autoResize: true,
          singleLine: true,
        })
      ).toBeNull()
      expect(
        getTextareaResizePatch(textarea, { autoResize: true, singleLine: true }, true)
      ).toEqual({
        height: '',
        overflowY: '',
      })

      expect(
        getTextareaResizePatch(textarea, {
          autoResize: true,
          singleLine: false,
        })
      ).toEqual({
        height: '30px',
        overflowY: 'hidden',
      })
    } finally {
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: originalGetComputedStyle,
      })
    }
  })

  it('adds numeric border widths and treats invalid border widths as zero during auto-resize', () => {
    const textarea = document.createElement('textarea')
    const originalGetComputedStyle = globalThis.getComputedStyle

    Object.defineProperty(textarea, 'scrollHeight', { value: 30, configurable: true })

    try {
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: () =>
          ({
            borderTopWidth: '1px',
            borderBottomWidth: '2px',
          }) as unknown as CSSStyleDeclaration,
      })

      expect(
        getTextareaResizePatch(textarea, {
          autoResize: true,
          singleLine: false,
        })
      ).toEqual({
        height: '33px',
        overflowY: 'hidden',
      })

      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: () =>
          ({
            borderTopWidth: null,
            borderBottomWidth: 'not-a-number',
          }) as unknown as CSSStyleDeclaration,
      })

      expect(
        getTextareaResizePatch(textarea, {
          autoResize: true,
          singleLine: false,
        })
      ).toEqual({
        height: '30px',
        overflowY: 'hidden',
      })
    } finally {
      Object.defineProperty(globalThis, 'getComputedStyle', {
        configurable: true,
        writable: true,
        value: originalGetComputedStyle,
      })
    }
  })

  it('returns a null inline position when the caret marker or control is missing', () => {
    const highlighter = document.createElement('div')
    expect(calculateInlineSuggestionPosition({ highlighter })).toBeNull()

    const control = document.createElement('div')
    const detachedHighlighter = document.createElement('div')
    const caret = document.createElement('span')
    caret.dataset.mentionsCaret = 'true'
    detachedHighlighter.append(caret)
    control.append(detachedHighlighter)
    detachedHighlighter.remove()

    expect(calculateInlineSuggestionPosition({ highlighter: detachedHighlighter })).toBeNull()
  })

  it('applies highlighter and textarea patches only when values change', () => {
    const highlighter = document.createElement('div')
    const textArea = document.createElement('textarea')

    expect(
      applyHighlighterViewPatch(highlighter, {
        scrollLeft: 0,
        scrollTop: 0,
        styles: [],
      })
    ).toBe(false)

    expect(
      applyHighlighterViewPatch(highlighter, {
        scrollLeft: 2,
        scrollTop: 3,
        styles: [
          { property: 'height', value: '24px' },
          { property: 'line-height', value: '24px' },
        ],
      })
    ).toBe(true)
    expect(highlighter.style.height).toBe('24px')

    expect(applyTextareaResizePatch(textArea, null)).toBe(false)
    expect(
      applyTextareaResizePatch(document.createElement('input'), {
        height: '12px',
        overflowY: 'hidden',
      })
    ).toBe(false)
    expect(
      applyTextareaResizePatch(textArea, {
        height: '12px',
        overflowY: 'hidden',
      })
    ).toBe(true)
    expect(
      applyTextareaResizePatch(textArea, {
        height: '12px',
        overflowY: 'hidden',
      })
    ).toBe(false)

    // An input that is not laid out gives the highlighter no box.
    const input = document.createElement('textarea')
    expect(
      getHighlighterViewPatch(input, highlighter)?.styles.map(({ property }) => property)
    ).not.toContain('height')
  })
})

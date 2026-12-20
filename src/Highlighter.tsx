import React, { useLayoutEffect, useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import {
  getHighlighterStructuralStyle,
  highlighterCaretStructuralStyle,
  highlighterSubstringStructuralStyle,
} from './structuralStyles'
import { isNumber, cn } from './utils'
import { parse, project, toControl } from './engine/document'
import type { Projection } from './engine/document'
import readConfigFromChildren, { collectMentionElements } from './utils/readConfigFromChildren'
import { useEventCallback } from './utils/useEventCallback'
import type {
  CaretCoordinates,
  MentionChildConfig,
  MentionComponentProps,
  MentionSelectionState,
} from './types'

const generateComponentKey = (usedKeys: Record<string, number>, id: string) => {
  if (Object.hasOwn(usedKeys, id)) {
    usedKeys[id] += 1
  } else {
    usedKeys[id] = 0
  }
  return `${id}_${usedKeys[id].toString()}`
}

interface HighlighterProps<Extra extends Record<string, unknown> = Record<string, unknown>> {
  /** The selection as the control holds it, whose line breaks the highlighter draws alike. */
  readonly selectionStart: number | null
  readonly selectionEnd: number | null
  readonly projection?: Projection
  readonly value?: string
  readonly onCaretPositionChange: (position: CaretCoordinates) => void
  readonly containerRef?: (node: HTMLDivElement | null) => void
  readonly children: React.ReactNode
  readonly mentionChildren?: React.ReactElement<MentionComponentProps<Extra>>[]
  readonly config?: MentionChildConfig<Extra>[]
  /** Lays the text out on one line. */
  readonly singleLine: boolean
  /** Whether the control drops line breaks, as an input does; by default, as `singleLine`. */
  readonly controlDropsLineBreaks?: boolean
  readonly className?: string
  readonly substringClassName?: string
  readonly caretClassName?: string
  readonly recomputeVersion?: number
  readonly mentionSelectionMap?: Record<string, MentionSelectionState>
}

// `value` and `display` are drawn as the control holds them, from `shownIndex` in its text;
// `index` is where the segment's markup starts in the value.
interface TextHighlighterSegment {
  readonly type: 'text'
  readonly key: string
  readonly index: number
  readonly shownIndex: number
  readonly value: string
}

interface MentionHighlighterSegment {
  readonly type: 'mention'
  readonly key: string
  readonly id: string
  readonly index: number
  readonly shownIndex: number
  readonly display: string
  readonly mentionChildIndex: number
  readonly plainTextIndex: number
  readonly storedAsShown: boolean
}

type HighlighterSegment = TextHighlighterSegment | MentionHighlighterSegment
// Alignment, clipping, colour and white space are structural styles; the layout pass
// gives the highlighter the input's border box, typography, padding and border widths.

const singleLineContentWrapperStyle: CSSProperties = {
  display: 'inline-block',
  whiteSpace: 'inherit',
  width: 'max-content',
  minWidth: '100%',
}

interface HighlighterSubstringProps {
  readonly className: string
  readonly value: string
}

// Hidden substring spans preserve textarea geometry without duplicating visible text on iOS.
const HighlighterSubstring = React.memo(function HighlighterSubstring({
  className,
  value,
}: HighlighterSubstringProps) {
  return (
    <span className={className} style={highlighterSubstringStructuralStyle}>
      {value}
    </span>
  )
})

interface HighlighterCaretProps {
  readonly className: string
  readonly measureKey: string
  readonly onCaretPositionChange: (position: CaretCoordinates) => void
  readonly recomputeVersion?: number
  readonly singleLine: boolean
}

const measureCaretOffset = (caretElement: HTMLSpanElement): CaretCoordinates => {
  const previousElement = caretElement.previousElementSibling as HTMLSpanElement | null

  return {
    left: caretElement.offsetLeft,
    top:
      previousElement === null
        ? caretElement.offsetTop
        : previousElement.offsetTop + previousElement.offsetHeight,
  }
}

const HighlighterCaret = React.memo(function HighlighterCaret({
  className,
  measureKey,
  onCaretPositionChange,
  recomputeVersion,
  singleLine,
}: HighlighterCaretProps) {
  const caretRef = useRef<HTMLSpanElement | null>(null)
  const positionRef = useRef<CaretCoordinates | null>(null)

  const updatePosition = useEventCallback((offsetLeft: number, offsetTop: number) => {
    const position = positionRef.current
    if (position?.left === offsetLeft && position.top === offsetTop) {
      return
    }

    const newPosition: CaretCoordinates = { left: offsetLeft, top: offsetTop }
    positionRef.current = newPosition
    onCaretPositionChange(newPosition)
  })

  useLayoutEffect(() => {
    const caretElement = caretRef.current
    if (caretElement === null) {
      return undefined
    }

    const measure = () => {
      const { left, top } = measureCaretOffset(caretElement)
      updatePosition(left, top)
    }

    const rafId =
      typeof globalThis.requestAnimationFrame === 'function'
        ? globalThis.requestAnimationFrame(measure)
        : undefined

    if (rafId === undefined) {
      measure()
    }

    return () => {
      if (rafId !== undefined && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(rafId)
      }
    }
  }, [measureKey, recomputeVersion, singleLine, updatePosition])

  return (
    <span
      className={className}
      style={highlighterCaretStructuralStyle}
      data-mentions-caret
      ref={caretRef}
      key="caret"
      aria-hidden="true"
    />
  )
})

interface HighlighterTextSegmentProps {
  readonly caretClassName: string
  readonly caretOffset: number | null
  readonly className: string
  readonly onCaretPositionChange: (position: CaretCoordinates) => void
  readonly recomputeVersion?: number
  readonly segment: TextHighlighterSegment
  readonly singleLine: boolean
}

const HighlighterTextSegment = React.memo(function HighlighterTextSegment({
  caretClassName,
  caretOffset,
  className,
  onCaretPositionChange,
  recomputeVersion,
  segment,
  singleLine,
}: HighlighterTextSegmentProps) {
  if (caretOffset === null) {
    return <HighlighterSubstring className={className} value={segment.value} />
  }

  return (
    <>
      <HighlighterSubstring className={className} value={segment.value.slice(0, caretOffset)} />
      <HighlighterCaret
        className={caretClassName}
        measureKey={`${segment.index.toString()}:${caretOffset.toString()}:${segment.value}`}
        onCaretPositionChange={onCaretPositionChange}
        recomputeVersion={recomputeVersion}
        singleLine={singleLine}
      />
      <HighlighterSubstring className={className} value={segment.value.slice(caretOffset)} />
    </>
  )
})

type HighlighterMentionCloneProps = MentionComponentProps & {
  readonly display?: string
  readonly id?: string
}

interface HighlighterMentionSegmentProps {
  readonly child: React.ReactElement<HighlighterMentionCloneProps>
  readonly display: string
  readonly id: string
  readonly selectionState?: MentionSelectionState
}

const HighlighterMentionSegment = React.memo(function HighlighterMentionSegment({
  child,
  display,
  id,
  selectionState,
}: HighlighterMentionSegmentProps) {
  return React.cloneElement(child, { id, display, selectionState })
})

const buildHighlighterSegments = (view: Projection): HighlighterSegment[] => {
  const keys: Record<string, number> = {}
  const result: HighlighterSegment[] = []
  for (const span of view.doc.spans) {
    const shownIndex = toControl(view, span.plain.start)
    const shown = view.text.slice(shownIndex, toControl(view, span.plain.end))
    const index = span.stored.start
    if (span.type === 'text' || result.at(-1)?.type !== 'text') {
      result.push({
        type: 'text',
        key: `text:${index}`,
        index,
        shownIndex,
        value: span.type === 'text' ? shown : '',
      })
    }
    if (span.type === 'text') {
      continue
    }
    result.push({
      type: 'mention',
      key: generateComponentKey(keys, JSON.stringify([span.kind, span.id])),
      id: span.id,
      index,
      shownIndex,
      display: shown,
      mentionChildIndex: span.childIndex,
      plainTextIndex: span.plain.start,
      storedAsShown: span.editing === 'text',
    })
  }
  return result
}

const getSelectionKey = (segment: MentionHighlighterSegment): string =>
  `${segment.mentionChildIndex.toString()}:${segment.plainTextIndex.toString()}`

const toTextSegment = (segment: MentionHighlighterSegment): TextHighlighterSegment => ({
  type: 'text',
  key: segment.key,
  index: segment.index,
  shownIndex: segment.shownIndex,
  value: segment.display,
})

/**
 * Where the caret is drawn, at `offset` in what segment `at` shows: inside a mention stored as
 * shown that the selection is inside, or that shows it inside, which is then drawn as text; in
 * the first text segment that shows it; at the end of the text before any other mention it is
 * inside; after the segments, past a mention ending them.
 */
const findCaret = (
  segments: ReadonlyArray<HighlighterSegment>,
  selectionStart: number | null,
  selectionEnd: number | null,
  isInside: (segment: MentionHighlighterSegment) => boolean
): { readonly at: number; readonly offset: number } | null => {
  if (selectionStart !== selectionEnd || !isNumber(selectionStart)) {
    return null
  }

  // The selection reads the plain text, where a line break the control drops at the caret
  // may put it inside such a mention while the control shows it at an edge.
  for (const [at, segment] of segments.entries()) {
    if (segment.type === 'mention' && segment.storedAsShown && isInside(segment)) {
      const offset = Math.max(0, selectionStart - segment.shownIndex)
      return { at, offset: Math.min(offset, segment.display.length) }
    }
  }

  for (const [at, segment] of segments.entries()) {
    const offset = selectionStart - segment.shownIndex
    if (segment.type === 'text') {
      if (offset <= segment.value.length) {
        return { at, offset }
      }
    } else if (offset < segment.display.length) {
      // Every mention comes after a text segment, empty or not, which ends where it starts.
      return segment.storedAsShown
        ? { at, offset }
        : { at: at - 1, offset: segment.shownIndex - segments[at - 1].shownIndex }
    }
  }

  const last = segments.at(-1)
  return last?.type === 'text'
    ? { at: segments.length - 1, offset: last.value.length }
    : { at: segments.length, offset: 0 }
}

function Highlighter<Extra extends Record<string, unknown> = Record<string, unknown>>({
  selectionStart,
  selectionEnd,
  value = '',
  projection,
  onCaretPositionChange,
  containerRef,
  children,
  mentionChildren: mentionChildrenProp,
  config: configProp,
  singleLine,
  controlDropsLineBreaks = singleLine,
  className,
  substringClassName,
  caretClassName,
  recomputeVersion,
  mentionSelectionMap,
}: HighlighterProps<Extra>) {
  const mentionChildren = useMemo(
    () => mentionChildrenProp ?? collectMentionElements<Extra>(children),
    [children, mentionChildrenProp]
  )
  const config: MentionChildConfig<Extra>[] = useMemo(
    () => configProp ?? readConfigFromChildren<Extra>(mentionChildren),
    [configProp, mentionChildren]
  )
  const segments = useMemo(
    () =>
      buildHighlighterSegments(projection ?? project(parse(value, config), controlDropsLineBreaks)),
    [config, controlDropsLineBreaks, value, projection]
  )

  const rootClassName = cn(className)
  const substringClass = cn(substringClassName)
  const caretClass = cn(caretClassName)
  const selectionMap = mentionSelectionMap ?? {}
  const caret = findCaret(
    segments,
    selectionStart,
    selectionEnd,
    (segment) => selectionMap[getSelectionKey(segment)] === 'inside'
  )

  const resultComponents: React.ReactNode[] = segments.map((parsedSegment, at) => {
    const caretOffset = caret?.at === at ? caret.offset : null
    // While the caret is inside a mention stored as shown, it is drawn as the text it is,
    // so the caret marker can measure where in it the caret is.
    const segment =
      parsedSegment.type === 'mention' && caretOffset !== null
        ? toTextSegment(parsedSegment)
        : parsedSegment

    if (segment.type === 'mention') {
      const child = mentionChildren[
        segment.mentionChildIndex
      ] as React.ReactElement<HighlighterMentionCloneProps>

      return (
        <HighlighterMentionSegment
          child={child}
          display={segment.display}
          id={segment.id}
          key={segment.key}
          selectionState={selectionMap[getSelectionKey(segment)]}
        />
      )
    }

    return (
      <HighlighterTextSegment
        caretClassName={caretClass}
        caretOffset={caretOffset}
        className={substringClass}
        key={segment.key}
        onCaretPositionChange={onCaretPositionChange}
        recomputeVersion={recomputeVersion}
        segment={segment}
        singleLine={singleLine}
      />
    )
  })

  if (caret?.at === segments.length && segments.at(-1)?.type === 'mention') {
    resultComponents.push(
      <HighlighterCaret
        className={caretClass}
        key="caret:trailing-mention"
        measureKey={value}
        onCaretPositionChange={onCaretPositionChange}
        recomputeVersion={recomputeVersion}
        singleLine={singleLine}
      />
    )
  }

  // append a space to ensure the last text line has the correct height
  resultComponents.push(' ')

  const content = singleLine ? (
    <div style={singleLineContentWrapperStyle}>{resultComponents}</div>
  ) : (
    resultComponents
  )

  return (
    <div
      className={rootClassName}
      data-slot="highlighter"
      data-single-line={singleLine ? 'true' : undefined}
      data-multi-line={singleLine ? undefined : 'true'}
      style={getHighlighterStructuralStyle(singleLine)}
      ref={containerRef}
    >
      {content}
    </div>
  )
}

export default Highlighter

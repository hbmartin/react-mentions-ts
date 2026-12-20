import type { MentionChildConfig } from '../types'
import iterateMentionsMarkup, { kindOf } from '../utils/iterateMentionsMarkup'

declare const coordinate: unique symbol
type Offset<Space extends string> = number & { readonly [coordinate]: Space }
export type Stored = Offset<'stored'>
export type Plain = Offset<'plain'>
export type Control = Offset<'control'>
export interface RangeAt<Point> {
  readonly start: Point
  readonly end: Point
}
interface Extent {
  readonly stored: RangeAt<Stored>
  readonly plain: RangeAt<Plain>
}
export interface Occurrence extends Extent {
  readonly type: 'mention'
  readonly kind: string
  readonly id: string
  readonly display: string
  readonly editing: 'text' | 'atomic'
}
export type Span = Occurrence | (Extent & { readonly type: 'text' })

export interface Document<_Extra extends Record<string, unknown> = Record<string, unknown>> {
  readonly value: string
  readonly plainText: string
  readonly idValue: string
  readonly spans: readonly Span[]
  readonly occurrences: readonly Occurrence[]
}

export function parse<Extra extends Record<string, unknown>>(
  value: string,
  config: readonly MentionChildConfig<Extra>[]
): Document<Extra> {
  const spans: Span[] = []
  const occurrences: Occurrence[] = []
  let plainText = ''
  let idValue = ''
  function extent(index: number, raw: string, shown: string): Extent {
    return {
      stored: { start: index as Stored, end: (index + raw.length) as Stored },
      plain: { start: plainText.length as Plain, end: (plainText.length + shown.length) as Plain },
    }
  }
  iterateMentionsMarkup(
    value,
    config,
    (markup, index, _plainTextIndex, id, display, childIndex) => {
      const child = config[childIndex]
      const editing = markup === display ? 'text' : 'atomic'
      const occurrence: Occurrence = {
        ...extent(index, markup, display),
        type: 'mention',
        kind: kindOf(child),
        id,
        display,
        editing,
      }
      spans.push(occurrence)
      occurrences.push(occurrence)
      plainText += display
      idValue += id
    },
    (text, index) => {
      if (text.length > 0) {
        spans.push({ ...extent(index, text, text), type: 'text' })
      }
      plainText += text
      idValue += text
    }
  )
  return { value, plainText, idValue, spans, occurrences }
}

// First entry whose end is at or past the requested boundary.
function lowerBound<T>(items: readonly T[], before: (item: T) => boolean): number {
  let low = 0
  let high = items.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (before(items[middle])) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

interface BreakRun {
  readonly plain: RangeAt<Plain>
  readonly control: RangeAt<Control>
}
export interface Projection {
  readonly doc: Document
  readonly singleLine: boolean
  readonly text: string
  readonly breaks: readonly BreakRun[]
}

export function project(doc: Document, singleLine: boolean): Projection {
  const breaks: BreakRun[] = []
  let previous = 0
  let result = ''
  for (const match of doc.plainText.matchAll(singleLine ? /[\r\n]+/g : /\r\n?/g)) {
    const start = match.index
    const end = start + match[0].length
    result += doc.plainText.slice(previous, start)
    const controlStart = result.length
    if (!singleLine) {
      result += '\n'
    }
    breaks.push({
      plain: { start: start as Plain, end: end as Plain },
      control: { start: controlStart as Control, end: result.length as Control },
    })
    previous = end
  }
  return { doc, singleLine, breaks, text: result + doc.plainText.slice(previous) }
}

export function toControl(view: Projection, at: Plain): Control {
  const index = lowerBound(view.breaks, (entry) => entry.plain.end < at)
  const entry = view.breaks.at(index)
  if (entry !== undefined && entry.plain.start < at) {
    return entry.control.end
  }
  const previous = index === 0 ? undefined : view.breaks.at(index - 1)
  return (at - (previous === undefined ? 0 : previous.plain.end - previous.control.end)) as Control
}

export function positions(view: Projection, at: Control): { first: Plain; last: Plain } {
  const index = lowerBound(view.breaks, (entry) => entry.control.end < at)
  const run = view.breaks.at(index)
  if (run?.control.end === at) {
    const first = view.singleLine ? run.plain.start : run.plain.start + 1
    return { first: first as Plain, last: run.plain.end }
  }
  const previous = index === 0 ? undefined : view.breaks.at(index - 1)
  const position = (at +
    (previous === undefined ? 0 : previous.plain.end - previous.control.end)) as Plain
  return { first: position, last: position }
}

function mapPoint(
  doc: Document,
  offset: number,
  from: 'plain' | 'stored',
  bias: 'start' | 'end'
): number {
  const to = from === 'plain' ? 'stored' : 'plain'
  const index = lowerBound(doc.spans, (span) => span[from].end < offset)
  const span = doc.spans.at(index)
  if (span === undefined) {
    return from === 'plain' ? doc.value.length : doc.plainText.length
  }
  if (span[from].end === offset) {
    if (from === 'plain' && bias === 'end') {
      let last = index
      while (doc.spans.at(last + 1)?.plain.end === offset) {
        last += 1
      }
      return doc.spans[last].stored.end
    }
    if (span[from].start === offset) {
      return span[to][bias]
    }
    return span[to].end
  }
  if (offset === span[from].start) {
    return span[to].start
  }
  if (span.type === 'mention' && span.editing === 'atomic') {
    return span[to][bias]
  }
  return span[to].start + offset - span[from].start
}
export const toStored = (doc: Document, at: Plain, bias: 'start' | 'end'): Stored =>
  mapPoint(doc, at, 'plain', bias) as Stored
export const toPlain = (doc: Document, at: Stored, bias: 'start' | 'end'): Plain =>
  mapPoint(doc, at, 'stored', bias) as Plain

function boundary(view: Projection, at: Control, late: boolean): Plain {
  const { first, last } = positions(view, at)
  if (first === last) {
    return last
  }
  const { occurrences } = view.doc
  // A folded LF may belong to the *next* atom. Keep its left edge
  // reachable. A wholly folded atom belongs before an insertion but
  // outside a selection ending here.
  if (!view.singleLine) {
    // A zero-width occurrence between the two units of a CRLF belongs
    // outside a range ending here. Edits consume the LF across that gap.
    if (
      !late &&
      occurrences.some((item) => item.plain.start === first && item.plain.end === first)
    ) {
      return first
    }
    const next = occurrences.at(lowerBound(occurrences, (item) => item.plain.end <= first))
    return next?.editing === 'atomic' &&
      next.plain.start === first &&
      (!late || last < next.plain.end)
      ? first
      : last
  }
  const point = late ? last : first
  const mention = occurrences.at(lowerBound(occurrences, (item) => item.plain.end < point))
  if (mention?.editing === 'atomic' && mention.plain.start < point && point < mention.plain.end) {
    if (mention.plain.start >= first) {
      return mention.plain.start
    }
    if (mention.plain.end <= last) {
      return mention.plain.end
    }
  }
  return point
}

export function validRange(range: RangeAt<Control>, text: string): boolean {
  return (
    Number.isInteger(range.start) &&
    Number.isInteger(range.end) &&
    range.start >= 0 &&
    range.start <= range.end &&
    range.end <= text.length
  )
}

export function resolveRange(
  view: Projection,
  range: RangeAt<Control>,
  purpose: 'selection' | 'edit' | 'delete' | 'query'
): Extent | null {
  const { doc } = view
  if (!validRange(range, view.text)) {
    return null
  }
  const start = boundary(view, range.start, true)
  const end = range.end === range.start ? start : boundary(view, range.end, false)
  const first = lowerBound(doc.occurrences, (item) => item.plain.end <= start)
  const left = doc.occurrences.at(first)
  const right = doc.occurrences.at(lowerBound(doc.occurrences, (item) => item.plain.end < end))
  if (purpose === 'query') {
    for (let index = first; index < doc.occurrences.length; index += 1) {
      const item = doc.occurrences[index]
      if (item.plain.start >= end) {
        break
      }
      if (item.editing === 'atomic') {
        return null
      }
    }
  }
  const from = left?.editing === 'atomic' && left.plain.start < start ? left.plain.start : start
  const until =
    right?.editing === 'atomic' && right.plain.start < end && end < right.plain.end
      ? right.plain.end
      : end
  // A single-line input hides line breaks, and an edit keeps the ones beside the
  // text it leaves. A deletion that leaves no text, once grown to whole mentions,
  // takes the whole value, so an input that shows nothing holds nothing. An edit
  // that writes text keeps them: the input shows something afterwards.
  if (
    purpose === 'delete' &&
    view.singleLine &&
    range.start < range.end &&
    toControl(view, from) === 0 &&
    toControl(view, until) === view.text.length
  ) {
    return {
      stored: { start: 0 as Stored, end: doc.value.length as Stored },
      plain: { start: 0 as Plain, end: doc.plainText.length as Plain },
    }
  }
  const storedStart = toStored(doc, from, 'end')
  const storedEnd = Math.max(storedStart, toStored(doc, until, 'start')) as Stored
  return {
    stored: { start: storedStart, end: storedEnd },
    plain:
      purpose === 'edit' || purpose === 'delete' ? { start: from, end: until } : { start, end },
  }
}

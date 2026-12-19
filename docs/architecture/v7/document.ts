// V7 proposal. Public serializer boundaries use ordinary UTF-16 offsets.
export interface RangeAt<P> {
  readonly start: P
  readonly end: P
}

export interface Choice {
  readonly id: string | number
  readonly display: string
}

export interface Serializer {
  readonly findAll: (value: string) => readonly {
    readonly index: number
    readonly markup: string
    readonly id: string
    readonly display?: string | null
  }[]
  readonly insert: (choice: Choice) => {
    readonly markup: string
    // Relative to this insertion. Prefixes and suffixes may surround the mention.
    readonly mention: RangeAt<number>
    readonly expectedId: string
  }
  readonly canStart?: (value: string, storedOffset: number) => boolean
}

export interface Definition {
  readonly kind: string
  readonly serializer: Serializer
  readonly displayTransform?: (id: string, display: string) => string
}

// Internal. Different spaces have incompatible offsets even when their numbers coincide.
declare const space: unique symbol
type Offset<S extends string> = number & { readonly [space]: S }
export type Stored = Offset<'stored'>
export type Plain = Offset<'plain'>
export type Control = Offset<'control'>
export type ControlKind = 'input' | 'textarea'

export interface Selection extends RangeAt<Control> {
  readonly direction: 'backward' | 'forward' | 'none'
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
  readonly editing: 'atomic' | 'text'
}

export type Span = Occurrence | (Extent & { readonly type: 'text' })

export interface Document {
  readonly definitions: readonly Definition[]
  readonly value: string
  readonly plainText: string
  readonly idValue: string
  readonly spans: readonly Span[]
  readonly mentions: readonly Occurrence[] // References into spans, in document order.
}

export interface Projection {
  readonly doc: Document
  readonly kind: ControlKind
  readonly text: string
  // Only non-identity line endings. Adjacent dropped breaks share a single entry.
  readonly breaks: readonly {
    readonly plain: RangeAt<Plain>
    readonly control: RangeAt<Control>
  }[]
}

export interface Frame {
  readonly view: Projection
  readonly selection: Selection | null
}

export declare function parse(value: string, definitions: readonly Definition[]): Document
export declare function project(doc: Document, kind: ControlKind): Projection
export declare function toControl(view: Projection, at: Plain): Control
// Inclusive endpoints, unlike a half-open text range.
export declare function positions(
  view: Projection,
  at: Control
): {
  readonly first: Plain
  readonly last: Plain
}
export declare function toStored(doc: Document, at: Plain, bias: 'start' | 'end'): Stored
export declare function toPlain(doc: Document, at: Stored, bias: 'start' | 'end'): Plain
export declare function resolveRange(
  view: Projection,
  range: RangeAt<Control>,
  purpose: 'selection' | 'edit' | 'query'
): Extent | null
export declare function selected(frame: Frame): readonly {
  readonly occurrence: Occurrence
  readonly coverage: 'boundary' | 'inside' | 'partial' | 'full'
}[]

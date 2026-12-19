import type { Choice, ControlKind, Definition, Frame, RangeAt, Selection } from './document'
import type { Change, Intent } from './edits'

// The value comes from the parent or the uncontrolled owner. Only one proposal survives
// until the next owner commit. Both branches render the returned frame.
export interface Binding {
  readonly value: string
  readonly definitions: readonly Definition[]
  readonly kind: ControlKind
}

export type BindingResult =
  | { readonly type: 'echo'; readonly frame: Frame; readonly restore: Selection | null }
  | { readonly type: 'reuse' | 'replace' | 'reject'; readonly frame: Frame; readonly restore: null }

export declare function reconcile(
  previous: Frame | null,
  pending: Change | null,
  incoming: Binding
): BindingResult

// Public projections. All offsets are ordinary numbers. NativeEvent is Event in React.
export interface Mention {
  readonly kind: string
  readonly id: string
  readonly display: string
  readonly editing: 'atomic' | 'text'
  readonly stored: RangeAt<number>
  readonly plain: RangeAt<number>
}

export interface ChangeEvent<NativeEvent> {
  readonly value: string
  readonly previousValue: string
  readonly plainTextValue: string
  readonly idValue: string
  readonly mentions: readonly Mention[]
  readonly replaced: RangeAt<number>
  readonly inserted: RangeAt<number>
  readonly removedAtomic: readonly Mention[]
  readonly cause:
    | { readonly type: Intent['type'] }
    | { readonly type: 'pick'; readonly choice: Choice; readonly mention: Mention }
  readonly nativeEvent?: NativeEvent
}

export declare function eventFor<E>(change: Change, nativeEvent?: E): ChangeEvent<E>

// Layout reads DOM geometry separately. Both branches receive the same committed frame.
export interface MeasurementKey {
  readonly frame: Frame
  readonly target: object
  readonly content: object
  readonly mode: 'inline' | 'overlay'
}

interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface Measurement {
  readonly key: MeasurementKey
  // All boxes below are in viewport CSS pixels.
  readonly caret: Rect
  readonly control: Rect
  readonly input: Rect
  readonly viewport: Rect
  readonly listHeight: number
  // The viewport location of local (0, 0) and size of one local pixel.
  readonly target: {
    readonly x: number
    readonly y: number
    readonly scaleX: number
    readonly scaleY: number
  }
}

export declare function place(
  measurement: Measurement,
  anchor: 'caret' | 'left',
  placement: 'auto' | 'above' | 'below'
): {
  readonly key: MeasurementKey
  readonly left: number
  readonly top: number
  readonly width: number
}

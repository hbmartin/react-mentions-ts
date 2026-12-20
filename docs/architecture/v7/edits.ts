import type {
  Choice,
  Control,
  Document,
  Frame,
  Occurrence,
  RangeAt,
  Selection,
  Stored,
} from './document'
import type { Context, Row, Suggestions } from './suggestions'

// The adapter captures the old selection in the frame before the DOM mutates.
export type Intent =
  | {
      readonly type: 'input'
      readonly textAfter: string
      readonly selectionAfter: Selection
      readonly inputType: string
      readonly data: string | null
      readonly composing: boolean
    }
  | { readonly type: 'cut' }
  | { readonly type: 'insert-text'; readonly text: string }
  | { readonly type: 'paste'; readonly text: string; readonly markup?: string }

export interface Splice {
  readonly replaced: RangeAt<Stored> // Old document, including atomic expansion.
  readonly inserted: RangeAt<Stored> // New document, including any added space.
}

// Private to the implementation of edit and accept. These are the only two
// entry points that may reach the shared splice operation.
interface Replacement {
  readonly target: RangeAt<Stored>
  readonly markup: string
  readonly origin:
    | Intent
    | {
        readonly type: 'pick'
        readonly kind: string
        readonly choice: Choice
        readonly expectedId: string
        readonly mention: RangeAt<number> // Relative to markup, excluding any appended space.
      }
}

declare function apply(before: Frame, replacement: Replacement): EditResult

export type Cause =
  | { readonly type: Intent['type'] }
  | { readonly type: 'pick'; readonly choice: Choice; readonly mention: Occurrence }

export interface Change {
  readonly type: 'changed'
  readonly before: Frame
  readonly after: Frame & { readonly selection: Selection }
  readonly splice: Splice
  readonly cause: Cause
  readonly removedAtomic: readonly Occurrence[]
  readonly restoreSelection: boolean
  readonly queries: 'refresh' | 'close' | 'suspend'
}

export type EditResult =
  | Change
  | { readonly type: 'unchanged' }
  | {
      readonly type: 'rejected'
      readonly reason: 'stale' | 'invalid-range' | 'unreadable-pick' | 'serializer'
      readonly error?: unknown
    }

export declare function inferReplacement(
  before: Frame,
  input: Extract<Intent, { type: 'input' }>
): { readonly target: RangeAt<Control>; readonly text: string } | null

// No public or adapter-facing intent carries an unchecked suggestion or stored range.
export declare function edit(before: Frame, intent: Intent): EditResult
export declare function accept<Item extends Choice>(
  current: Context,
  state: Suggestions<Item>,
  row: Row<Item>
): EditResult
export declare function copy(before: Frame): {
  readonly text: string
  readonly markup: string
} | null

// Match surviving occurrences by unaffected position and content, including duplicates.
export declare function removedAtomic(
  before: Document,
  after: Document,
  splice: Splice
): readonly Occurrence[]

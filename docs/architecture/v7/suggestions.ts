import type { Choice, Control, Frame, RangeAt, Stored } from './document'

export interface Rule {
  readonly kind: string
  readonly trigger: string | RegExp
  readonly source: object // Identity only. Providers run outside the engine.
  readonly appendSpaceOnAdd: boolean
  readonly debounceMs: number
  readonly maxSuggestions: number | undefined
}

export interface Context {
  readonly frame: Frame
  readonly rules: readonly Rule[]
  readonly display: 'inline' | 'overlay'
  readonly composing: boolean
}

export interface Query {
  readonly rule: Rule
  readonly text: string
  readonly match: RangeAt<Control>
  readonly replace: RangeAt<Stored>
}

export type Cursor = string | number | boolean | symbol | bigint | object
export interface Page<Item extends Choice> {
  readonly items: readonly Item[]
  readonly next: Cursor | null
}

// Each launch allocates a fresh object. Compare its reference on completion.
export type Request =
  | { readonly type: 'first'; readonly query: Query }
  | { readonly type: 'page'; readonly query: Query; readonly cursor: Cursor }

type Phase =
  | { readonly status: 'loading'; readonly request: Extract<Request, { type: 'first' }> }
  | { readonly status: 'failed'; readonly error: unknown }
  | { readonly status: 'ready'; readonly next: Cursor | null }
  | { readonly status: 'paging'; readonly request: Extract<Request, { type: 'page' }> }
  | { readonly status: 'page-failed'; readonly cursor: Cursor; readonly error: unknown }

export interface Session<Item extends Choice> {
  readonly query: Query
  readonly items: readonly Item[]
  readonly phase: Phase
}

export interface RowKey {
  readonly kind: string
  readonly id: string | number
}

export interface Row<Item extends Choice> {
  readonly query: Query
  readonly item: Item
}

export type Suggestions<Item extends Choice> =
  | { readonly status: 'closed' }
  | {
      readonly status: 'active'
      readonly context: Context
      readonly sessions: ReadonlyMap<string, Session<Item>>
      readonly focus: RowKey | null
    }

export type Action<Item extends Choice> =
  | {
      readonly type: 'observe'
      readonly context: Context
      readonly reason: 'edit' | 'move' | 'external'
    }
  | { readonly type: 'close' }
  | { readonly type: 'escape' }
  | { readonly type: 'move'; readonly by: -1 | 1 }
  | { readonly type: 'focus'; readonly row: Row<Item> }
  | { readonly type: 'more'; readonly kind: string }
  | { readonly type: 'resolved'; readonly request: Request; readonly page: Page<Item> }
  | { readonly type: 'failed'; readonly request: Request; readonly error: unknown }

export interface Step<Item extends Choice> {
  readonly next: Suggestions<Item>
  readonly effects: readonly { readonly type: 'start' | 'cancel'; readonly request: Request }[]
}

export type Presentation<Item extends Choice> =
  | { readonly mode: 'closed' }
  | {
      readonly mode: 'inline'
      readonly row: Row<Item>
      readonly suffix: string
      readonly announcement: string
    }
  | {
      readonly mode: 'overlay'
      readonly rows: readonly Row<Item>[]
      readonly focused: Row<Item> | null
      readonly loading: boolean
      readonly status:
        | null
        | { readonly query: Query; readonly type: 'empty' }
        | { readonly query: Query; readonly type: 'error'; readonly error: unknown }
    }

export declare function readQueries(context: Context): readonly Query[]
export declare function transition<Item extends Choice>(
  state: Suggestions<Item>,
  action: Action<Item>
): Step<Item>
export declare function present<Item extends Choice>(
  current: Context,
  state: Suggestions<Item>
): Presentation<Item>
export declare function isCurrentRow<Item extends Choice>(
  current: Context,
  state: Suggestions<Item>,
  row: Row<Item>
): boolean

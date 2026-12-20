import { fc, test } from '@fast-check/vitest'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import { describe, expect } from 'vitest'
import Mention from '../../src/Mention'
import { parse, project } from '../../src/engine/document'
import type { Projection } from '../../src/engine/document'
import { transition } from '../../src/engine/suggestions'
import type { Context, Request, Suggestions } from '../../src/engine/suggestions'
import type { MentionComponentProps, MentionDataItem } from '../../src/types'
import createMarkupSerializer from '../../src/utils/createMarkupSerializer'
import readConfigFromChildren from '../../src/utils/readConfigFromChildren'
import { commandsConstraints, propertyTimeout } from './fcConfig'

// Contract (README "Async data", "Pagination", AGENTS.md "keep async suggestion flows
// race-safe"): each Mention kind has its own query session. A first page replaces that kind's
// results, a later page appends to them (each id once), and a failed first page clears them;
// a failed later page keeps them. A response for a request that is no longer pending changes
// nothing. A refresh for the same trigger keeps the results it had while it loads, unless the
// parent replaced the value. The focused row stays on the same (kind, id) while that row
// exists, falls back to the first row, and there is no focus when there are no rows.
//
// v7: 6.0's MentionsInputQueryState helpers are gone. The same contract now lives in one
// reducer, `transition(state, action)` in src/engine/suggestions.ts, which this model drives.
// The reducer starts and cancels requests through the effects it returns: the model predicts
// every effect, including the cursor a page request carries, and responses only ever come
// back through requests an effect started.

const people = createElement(Mention, {
  key: 'a',
  trigger: '@',
  data: [],
  definition: { kind: 'a', serializer: createMarkupSerializer('@[__display__](__id__)|0') },
}) as ReactElement<MentionComponentProps>
const team = createElement(Mention, {
  key: 'b',
  trigger: '@',
  data: [],
  definition: { kind: 'b', serializer: createMarkupSerializer('@[__display__](__id__)|1') },
}) as ReactElement<MentionComponentProps>
const tags = createElement(Mention, {
  key: 'c',
  trigger: '#',
  data: [],
}) as ReactElement<MentionComponentProps>
const CONFIG = readConfigFromChildren([people, team, tags])
const KINDS = ['a', 'b', '#'] as const
type Kind = (typeof KINDS)[number]

interface ExpectedQuery {
  readonly kind: Kind
  readonly start: number
  readonly query: string
}

/** Texts with the caret at the end, and the queries the contract opens there. */
const TEXTS: ReadonlyArray<{ text: string; queries: ExpectedQuery[] }> = [
  { text: '', queries: [] },
  { text: 'xyz', queries: [] },
  ...['', 'a', 'ab'].map((query) => ({
    text: `@${query}`,
    queries: [
      { kind: 'a' as const, start: 0, query },
      { kind: 'b' as const, start: 0, query },
    ],
  })),
  {
    text: 'x @a',
    queries: [
      { kind: 'a', start: 2, query: 'a' },
      { kind: 'b', start: 2, query: 'a' },
    ],
  },
  { text: '#t', queries: [{ kind: '#', start: 0, query: 't' }] },
  { text: '#tu', queries: [{ kind: '#', start: 0, query: 'tu' }] },
  { text: '@a #t', queries: [{ kind: '#', start: 3, query: 't' }] },
]

type Status = 'loading' | 'failed' | 'ready' | 'paging' | 'page-failed'

interface SessionModel {
  start: number
  query: string
  ids: string[]
  status: Status
  /** The cursor the next page request carries: the last page's, or the failed page's. */
  cursor: number | null
  /** The request the session waits for, as the effect that started it carried it. */
  request: Request | null
}

/** A request the model expects an effect to start. */
interface ExpectedStart {
  readonly kind: Kind
  readonly type: Request['type']
  readonly query: string
  readonly cursor: number | null
}

interface Model {
  sessions: Map<Kind, SessionModel> | null
  focus: { kind: string; id: string } | null
  textIndex: number | null
}

interface Real {
  state: Suggestions<Record<string, unknown>>
  views: Map<number, Projection>
  requests: Request[]
  counter: number
}

const visibleKeys = (model: Model) =>
  model.sessions === null
    ? []
    : [...model.sessions.entries()].flatMap(([kind, session]) =>
        session.ids.map((id) => ({ kind, id }))
      )

/** Where focus goes when the rows change: it stays on its row, or falls back to the first one. */
const refocus = (model: Model): void => {
  const keys = visibleKeys(model)
  const { focus } = model
  if (focus === null) {
    return
  }
  const kept = keys.find((key) => key.kind === focus.kind && key.id === focus.id)
  model.focus = kept ?? keys.at(0) ?? null
}

const startOf = (request: Request): ExpectedStart => ({
  kind: request.query.kind as Kind,
  type: request.type,
  query: request.query.query,
  cursor: request.type === 'page' ? (request.cursor as number) : null,
})

const pendingOf = (real: Real, kind: Kind): Request | null => {
  const phase = real.state?.sessions.get(kind)?.phase
  return phase !== undefined && 'request' in phase ? phase.request : null
}

const checkInvariants = (model: Model, real: Real): void => {
  const { state } = real
  expect(state === null).toBe(model.sessions === null)
  if (state === null || model.sessions === null) {
    return
  }
  expect([...state.sessions.keys()]).toEqual([...model.sessions.keys()])
  for (const [kind, expected] of model.sessions) {
    const session = state.sessions.get(kind)
    expect(session?.items.map(({ id }) => String(id))).toEqual(expected.ids)
    expect(session?.phase.status).toBe(expected.status)
    expect(session?.query.query).toBe(expected.query)
  }
  expect(
    state.visible.map((row) => ({ kind: row.queryInfo.kind, id: String(row.result.id) }))
  ).toEqual(visibleKeys(model))
  const focused = state.focusIndex === null ? null : state.visible.at(state.focusIndex)
  expect(focused === undefined).toBe(false)
  expect(
    focused === null || focused === undefined
      ? null
      : { kind: focused.queryInfo.kind, id: String(focused.result.id) }
  ).toEqual(model.focus)
}

/** The requests the model's sessions wait for: what a change of queries or a close cancels. */
const pendingRequests = (model: Model): Request[] =>
  model.sessions === null
    ? []
    : [...model.sessions.values()].flatMap(({ request }) => (request === null ? [] : [request]))

/**
 * Applies an action and checks its effects against the model's: it cancels exactly the
 * requests in `cancel`, before it starts any, then starts the requests in `start`, in order.
 * Returns the state before and the requests it started.
 */
const apply = (
  real: Real,
  action: Parameters<typeof transition>[1],
  expected: { cancel: ReadonlyArray<Request>; start: ReadonlyArray<ExpectedStart> }
) => {
  const before = real.state
  const { next, effects } = transition(real.state, action)
  real.state = next
  const cancelled = effects.flatMap((effect) => (effect.type === 'cancel' ? [effect.request] : []))
  const started = effects.flatMap((effect) => (effect.type === 'start' ? [effect.request] : []))
  expect(effects.map(({ type }) => type)).toEqual([
    ...cancelled.map(() => 'cancel'),
    ...started.map(() => 'start'),
  ])
  expect(cancelled).toHaveLength(expected.cancel.length)
  for (const request of expected.cancel) {
    expect(cancelled).toContain(request)
  }
  expect(started.map(startOf)).toEqual(expected.start)
  for (const request of started) {
    real.requests.push(request)
    // A started request is the one its session now waits for.
    expect(pendingOf(real, request.query.kind as Kind)).toBe(request)
  }
  for (const request of cancelled) {
    // A cancelled request is no longer pending anywhere.
    expect(KINDS.some((kind) => pendingOf(real, kind) === request)).toBe(false)
  }
  return { before, started }
}

class Observe implements fc.Command<Model, Real> {
  constructor(
    readonly textIndex: number,
    readonly reason: 'edit' | 'move' | 'external',
    readonly fresh: boolean
  ) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    const { text, queries } = TEXTS[this.textIndex]
    if (this.fresh || !real.views.has(this.textIndex)) {
      real.views.set(this.textIndex, project(parse(text, CONFIG), false))
    }
    const view = real.views.get(this.textIndex) as Projection
    const context: Context<Record<string, unknown>> = {
      view,
      config: CONFIG,
      caret: view.text.length as Context<Record<string, unknown>>['caret'],
      inline: false,
    }
    const action = { type: 'observe', context, reason: this.reason } as const
    if (
      (real.state === null && this.reason === 'external') ||
      (real.state !== null && real.state.context.view === view)
    ) {
      // The parent changing the value does not open a list, and nothing changes
      // when nothing the queries read has changed.
      const { before } = apply(real, action, { cancel: [], start: [] })
      expect(real.state).toBe(before)
    } else {
      const sessions = new Map<Kind, SessionModel>()
      const starts: ExpectedStart[] = []
      for (const { kind, start, query } of queries) {
        const old = model.sessions?.get(kind)
        const related = old !== undefined && old.start === start
        const identical = related && old.query === query
        if (identical && old.status === 'ready') {
          sessions.set(kind, old)
          continue
        }
        sessions.set(kind, {
          start,
          query,
          ids: related && (this.reason !== 'external' || identical) ? old.ids : [],
          status: 'loading',
          cursor: null,
          request: null,
        })
        starts.push({ kind, type: 'first', query, cursor: null })
      }
      // Every request the old sessions waited for is cancelled: a session that is
      // kept is a ready one, which waits for nothing.
      const { started } = apply(real, action, { cancel: pendingRequests(model), start: starts })
      for (const request of started) {
        const session = sessions.get(request.query.kind as Kind)
        if (session !== undefined) {
          session.request = request
        }
      }
      model.sessions = sessions.size === 0 ? null : sessions
      model.textIndex = this.textIndex
      refocus(model)
    }
    checkInvariants(model, real)
  }
  toString = (): string =>
    `Observe(${JSON.stringify(TEXTS[this.textIndex].text)}, ${this.reason}${this.fresh ? ', fresh' : ''})`
}

class Respond implements fc.Command<Model, Real> {
  constructor(
    readonly kind: Kind,
    readonly outcome: 'resolved' | 'failed',
    readonly count: number,
    readonly hasMore: boolean,
    readonly repeat: boolean,
    readonly stale: number | null
  ) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    // Only a request an effect started can be answered: the one the model's session
    // waits for, or any earlier one.
    const request =
      this.stale === null
        ? (model.sessions?.get(this.kind)?.request ?? null)
        : (real.requests.at(-1 - (this.stale % (real.requests.length || 1))) ?? null)
    if (request === null) {
      return
    }
    // An earlier request may still be the one its own kind waits for.
    const target = request.query.kind as Kind
    const pending = model.sessions?.get(target)?.request ?? null
    real.counter += 1
    const items: MentionDataItem[] = Array.from({ length: this.count }, (_, index) => ({
      id: `${target}${real.counter}-${index}`,
      display: `${target} ${real.counter} ${index}`,
    }))
    const session = model.sessions?.get(target)
    if (this.repeat) {
      // Providers may repeat an id within a page, or one an earlier page already listed.
      const again = session?.ids.at(0) ?? items.at(0)?.id
      if (again !== undefined) {
        items.push({ id: again, display: 'again' })
      }
    }
    const { before } = apply(
      real,
      this.outcome === 'failed'
        ? { type: 'failed', request, error: new Error('provider') }
        : {
            type: 'resolved',
            request,
            page: {
              items,
              nextCursor: this.hasMore ? real.counter : null,
              hasMore: this.hasMore,
              paginated: true,
            },
          },
      { cancel: [], start: [] }
    )
    if (request !== pending || session === undefined) {
      // Stale: a request that is not pending changes nothing.
      expect(real.state).toBe(before)
    } else {
      const first = request.type === 'first'
      session.request = null
      if (this.outcome === 'failed') {
        session.status = first ? 'failed' : 'page-failed'
        session.ids = first ? [] : session.ids
        // A failed page can be asked for again, with the same cursor.
        session.cursor = first ? null : session.cursor
      } else {
        const ids = [...(first ? [] : session.ids), ...items.map(({ id }) => String(id))]
        session.ids = ids.filter((id, index) => ids.indexOf(id) === index)
        session.status = 'ready'
        session.cursor = this.hasMore ? real.counter : null
      }
      refocus(model)
    }
    checkInvariants(model, real)
  }
  toString = (): string =>
    `Respond(${this.kind}, ${this.outcome}, ${this.count}${this.hasMore ? ', more' : ''}${this.repeat ? ', repeat' : ''}${this.stale === null ? '' : `, stale ${this.stale}`})`
}

class More implements fc.Command<Model, Real> {
  constructor(readonly kind: Kind) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    const session = model.sessions?.get(this.kind)
    const canPage =
      session !== undefined &&
      session.cursor !== null &&
      (session.status === 'ready' || session.status === 'page-failed')
    const { before, started } = apply(
      real,
      { type: 'more', kind: this.kind },
      {
        cancel: [],
        start: canPage
          ? [{ kind: this.kind, type: 'page', query: session.query, cursor: session.cursor }]
          : [],
      }
    )
    if (canPage) {
      session.status = 'paging'
      session.request = started[0]
    } else {
      expect(real.state).toBe(before)
    }
    checkInvariants(model, real)
  }
  toString = (): string => `More(${this.kind})`
}

class Focus implements fc.Command<Model, Real> {
  constructor(readonly target: number) {}
  check = (model: Readonly<Model>): boolean => visibleKeys(model as Model).length > 0
  run(model: Model, real: Real): void {
    const keys = visibleKeys(model)
    const key = keys[this.target % keys.length]
    apply(real, { type: 'focus', key }, { cancel: [], start: [] })
    model.focus = key
    checkInvariants(model, real)
  }
  toString = (): string => `Focus(${this.target})`
}

class Close implements fc.Command<Model, Real> {
  check = (): boolean => true
  run(model: Model, real: Real): void {
    apply(real, { type: 'close' }, { cancel: pendingRequests(model), start: [] })
    model.sessions = null
    model.focus = null
    model.textIndex = null
    checkInvariants(model, real)
  }
  toString = (): string => 'Close'
}

const kind = fc.constantFrom(...KINDS)

const commands = fc.commands(
  [
    fc
      .tuple(
        fc.nat({ max: TEXTS.length - 1 }),
        fc.constantFrom('edit' as const, 'move' as const, 'external' as const),
        fc.boolean()
      )
      .map(([textIndex, reason, fresh]) => new Observe(textIndex, reason, fresh)),
    fc
      .tuple(
        kind,
        fc.constantFrom('resolved' as const, 'failed' as const),
        fc.nat({ max: 3 }),
        fc.boolean(),
        fc.boolean(),
        fc.option(fc.nat({ max: 5 }), { freq: 4, nil: null })
      )
      .map(
        ([which, outcome, count, hasMore, repeat, stale]) =>
          new Respond(which, outcome, count, hasMore, repeat, stale)
      ),
    kind.map((which) => new More(which)),
    fc.nat({ max: 20 }).map((target) => new Focus(target)),
    fc.constant(new Close()),
  ],
  commandsConstraints({ size: '+1' })
)

describe('suggestion session properties', () => {
  test.prop([commands])(
    'every sequence of queries and responses keeps sessions, rows and focus consistent',
    (sequence) => {
      fc.modelRun(
        () => ({
          model: { sessions: null, focus: null, textIndex: null },
          real: { state: null, views: new Map(), requests: [], counter: 0 },
        }),
        sequence
      )
    },
    propertyTimeout(10)
  )
})

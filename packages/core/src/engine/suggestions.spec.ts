import { accept } from './edits'
import { describe, expect, it } from 'vitest'
import { parse, project } from './document'
import {
  transition,
  readQueries,
  currentRow,
  contextAt,
  type Suggestions,
  type Request,
} from './suggestions'
import { DEFAULT_MENTION_PROPS } from '../MentionDefaultProps'
import { createMentionQueryConfig } from '../utils/readConfigFromChildren'
import createMarkupSerializer from '../utils/createMarkupSerializer'
import createPlainTextSerializer from '../utils/createPlainTextSerializer'
import type { MentionTrigger, MentionSerializer, PreparedMentionChildConfig } from '../types'
type Fields = Record<string, unknown>
const ada = { id: 7, display: 'Ada' }
const items = [ada]
function rule(
  kind: string,
  trigger: MentionTrigger = '@',
  serializer: MentionSerializer = createMarkupSerializer('@[__display__](__id__)')
): PreparedMentionChildConfig {
  return {
    ...DEFAULT_MENTION_PROPS,
    trigger,
    definition: { kind, serializer },
    data: items,
    serializer,
    query: createMentionQueryConfig(trigger),
  }
}
const user = rule('user')
const team = rule('team', '@', createMarkupSerializer('#[__display__](__id__)'))
function observe(value: string, config = [user], inline = false, singleLine = false) {
  const view = project(parse(value, config), singleLine)
  return {
    type: 'observe' as const,
    context: contextAt(view, config, view.text.length, inline),
    reason: 'edit' as const,
  }
}
const resolve = (request: Request, more = true) => ({
  type: 'resolved' as const,
  request,
  page: {
    items: [ada, { ...ada }, { id: '7', display: 'seven' }],
    nextCursor: more ? 0 : null,
    hasMore: more,
    paginated: true,
  },
})
describe('query sessions', () => {
  it.each([
    ['@ali', 'alice', 'ce'],
    ['@alice', 'alice', null],
    ['@ali', 'ada', null],
  ] as const)('offers only a real suffix for %s and handle %s', (typed, id, suffix) => {
    const serializer = createPlainTextSerializer('@')
    const write = vi.spyOn(serializer, 'insert')
    const launched = transition<Fields>(
      null,
      observe(typed, [rule('handle', '@', serializer)], true)
    )
    const action = resolve(launched.effects[0].request)
    const ready = transition(launched.next, {
      ...action,
      page: { ...action.page, items: [{ id, display: 'Alice Liddell' }] },
    }).next
    expect(ready?.visible.map((row) => row.hint?.visibleText)).toEqual(
      suffix === null ? [] : [suffix]
    )
    expect(write).not.toHaveBeenCalled()
  })

  it('keeps an astral literal distinct from the accent policy', () => {
    const emoji = rule('emoji', '🐀')
    expect(emoji.query.ignoreAccents).toBe(false)
    expect(readQueries(observe('🐀😀', [emoji]).context)).toMatchObject([{ query: '😀' }])
  })

  it('uses actual capture indices, requires an anchored match and applies mode constraints', () => {
    const repeated = rule('repeat', /@a(@(a))!$/giy)
    const query = observe('@a@a!', [repeated])
    expect(readQueries(query.context)).toMatchObject([
      { query: 'a', replace: { start: 2, end: 4 } },
    ])
    expect(readQueries({ ...query.context, inline: true })).toEqual([])
    for (const invalid of [/(@(a))/, /(@a)!$/, /(())$/]) {
      expect(readQueries(observe('@a!', [rule('x', invalid)]).context)).toEqual([])
    }
  })
  it('sees only control text and extends only the matching kind inside a plain name', () => {
    const plain = rule('user', '@', createPlainTextSerializer('@'))
    const context = observe('@alice', [plain, team], true).context
    const inside = contextAt(context.view, context.config, 3, true)
    expect(inside.inline).toBe(false)
    expect(readQueries(inside).map((q) => q.replace)).toEqual([
      { start: 0, end: 6 },
      { start: 0, end: 3 },
    ])
    expect(readQueries(observe('@a\n\nb', [user], true, true).context)).toMatchObject([
      { query: 'ab', replace: { start: 0, end: 5 } },
    ])
    expect(readQueries(observe('@a\n\n', [user], false, true).context)).toMatchObject([
      { replace: { start: 0, end: 2 } },
    ])
    expect(readQueries(observe('#[Bob](1)@a', [plain, team]).context).map((q) => q.kind)).toEqual([
      'team',
    ])
  })
  it('binds retained rows to a new range and rejects a queued old click or a stale completion', () => {
    const initial = observe('@a')
    const launched = transition<Fields>(null, initial)
    const request = launched.effects[0].request
    const ready = transition(launched.next, resolve(request)).next
    expect(currentRow(initial.context, ready, request.query, ada)).toBe(request.query)
    const refresh = observe('@ab')
    const pending = transition(ready, refresh)
    const fresh = pending.effects[0].request
    expect(currentRow(initial.context, pending.next, request.query, ada)).toBeNull()
    expect(currentRow(refresh.context, pending.next, request.query, ada)).toBeNull()
    expect(currentRow(refresh.context, pending.next, fresh.query, ada)?.replace.end).toBe(3)
    expect(transition(pending.next, resolve(request)).next).toBe(pending.next)
    expect(
      transition(pending.next, { type: 'failed', request: fresh, error: 1 }).next?.sessions.get(
        'user'
      )?.items
    ).toEqual([])
  })
  it('rejects stale rows before invoking a writer and verifies the decoded ID and range of a live pick', () => {
    const serializer = createMarkupSerializer('@[__display__](__id__)')
    for (const change of [{ expectedId: '8' }, { mention: { start: 0, end: 8 } }]) {
      const insert = vi.fn(() => ({ ...serializer.insert(ada), ...change }))
      const initial = observe('@a', [rule('user', '@', { ...serializer, insert })])
      const launched = transition<Fields>(null, initial)
      const request = launched.effects[0].request
      const ready = transition(launched.next, resolve(request)).next
      const row = { queryInfo: request.query, result: ada }
      expect(accept(initial.context, null, row)).toEqual({ type: 'rejected', reason: 'stale' })
      expect(accept(observe('xy').context, ready, row)).toEqual({
        type: 'rejected',
        reason: 'stale',
      })
      expect(insert).not.toHaveBeenCalled()
      expect(accept(initial.context, ready, row)).toEqual({
        type: 'rejected',
        reason: 'unreadable-pick',
        error: expect.any(TypeError),
        pick: { kind: 'user', choice: ada, reason: 'markup' },
      })
      expect(insert).toHaveBeenCalledOnce()
    }
  })

  describe('a pick that is refused', () => {
    // Picks `item`, the only row, with the caret at `caret` or at the end of `value`.
    const pick = (
      value: string,
      item: { id: string; display: string },
      {
        serializer,
        trigger = '@',
        caret,
      }: Partial<{
        serializer: MentionSerializer
        trigger: MentionTrigger
        caret: number
      }> = {}
    ) => {
      const config = [rule('user', trigger, serializer)]
      const view = project(parse(value, config), false)
      const initial = {
        type: 'observe' as const,
        context: contextAt(view, config, caret ?? view.text.length, false),
        reason: 'edit' as const,
      }
      const launched = transition<Fields>(null, initial)
      const request = launched.effects[0].request
      const action = resolve(request)
      const ready = transition(launched.next, {
        ...action,
        page: { ...action.page, items: [item] },
      }).next
      return accept(initial.context, ready, { queryInfo: request.query, result: item })
    }

    it.each([
      // `](` ends the display of the default format, and `)` its id.
      ['display', { id: '1', display: 'Ann](x' }, ': its display is cut short'],
      ['display', { id: '1', display: 'Ann [x](y' }, ': its display is cut short'],
      ['id', { id: 'a)b', display: 'Ann' }, ': its id is cut short'],
      // An unpaired `]`, an unclosed `[` alongside `]`, or a leading delimiter yields no prefix.
      ['markup', { id: '1', display: 'Ops] West' }, ' on its own'],
      ['markup', { id: '1', display: 'Ann [a] [x' }, ' on its own'],
      ['markup', { id: ')b', display: 'Ann' }, ' on its own'],
      ['markup', { id: '1', display: '](x' }, ' on its own'],
    ] as const)('says that the %s did not read back for %j', (reason, item, ending) => {
      const result = pick('@a', item)

      expect(result).toEqual({
        type: 'rejected',
        reason: 'unreadable-pick',
        error: expect.any(TypeError),
        pick: { kind: 'user', choice: item, reason },
      })
      const { message } = (result as { error: TypeError }).error
      expect(message).toBe(`A "user" pick doesn't read back as that mention${ending}`)
    })

    it('reports markup when insert returns an out-of-bounds mention range', () => {
      const base = createMarkupSerializer('@[__display__](__id__)')
      const item = { id: '1', display: 'Ann' }
      const result = pick('@a', item, {
        serializer: {
          ...base,
          insert: (input) => {
            const inserted = base.insert(input)
            return { ...inserted, mention: { start: 0, end: inserted.markup.length + 1 } }
          },
        },
      })

      expect(result).toEqual({
        type: 'rejected',
        reason: 'unreadable-pick',
        error: expect.any(TypeError),
        pick: { kind: 'user', choice: item, reason: 'markup' },
      })
    })

    it.each([
      ['its own', 'News'],
      // The plain-text serializer reads `#news` as the display, which opens this one.
      ['one that opens with what is stored', '#news (latest)'],
    ])(
      'says that a pick reads back on its own, but not where it lands: a display of %s',
      (_name, display) => {
        // `#news` before the `ice` of `alice` would read back as `#newsice`.
        const item = { id: 'news', display }
        const result = pick('#topic @alice', item, {
          serializer: createPlainTextSerializer('#'),
          trigger: /(#([^#]*))$/,
          caret: 10,
        })

        expect(result).toEqual({
          type: 'rejected',
          reason: 'unreadable-pick',
          error: expect.any(TypeError),
          pick: { kind: 'user', choice: item, reason: 'context' },
        })
        expect((result as { error: TypeError }).error.message).toBe(
          `A "user" pick doesn't read back as that mention where it lands`
        )
      }
    )

    it('passes on what the serializer threw, with the pick', () => {
      const error = new RangeError('no')
      const serializer = createMarkupSerializer('@[__display__](__id__)')
      const item = { id: '1', display: 'Ann' }

      expect(
        pick('@a', item, {
          serializer: {
            ...serializer,
            insert: () => {
              throw error
            },
          },
        })
      ).toEqual({
        type: 'rejected',
        reason: 'serializer',
        error,
        pick: { kind: 'user', choice: item, reason: 'serializer' },
      })
    })
  })

  it('keeps typed IDs and sibling requests, ignores duplicate page launches and retries a failed cursor', () => {
    const start = transition<Fields>(null, observe('@a', [user, team]))
    const ready = transition(start.next, resolve(start.effects[0].request)).next
    const more = { type: 'more' as const, kind: 'user' }
    const paging = transition(ready, more)
    const request = paging.effects[0].request
    expect(request).toMatchObject({ type: 'page', cursor: 0 })
    expect(transition(paging.next, more).effects).toEqual([])
    const failed = transition(paging.next, { type: 'failed', request, error: 1 }).next
    expect(failed?.sessions.get('user')?.items.map((item) => item.id)).toEqual([7, '7'])
    const retry = transition(failed, more)
    const sibling = transition(retry.next, resolve(start.effects[1].request))
    expect(transition(sibling.next, resolve(request)).next).toBe(sibling.next)
    const done = transition(sibling.next, resolve(retry.effects[0].request, false)).next
    expect(transition(done, more).effects).toEqual([])
    expect(done?.sessions.get('team')?.items).toHaveLength(2)
    expect(done?.sessions.get('user')?.items).toHaveLength(2)
  })
  it('does not restart a dismissed session on external observations or late page completions', () => {
    let state: Suggestions<Fields> = null
    const requests: Request[] = []
    const closures: number[] = []
    for (let step = 0; step < 80; step += 1) {
      const observation = observe(`@${String(step)}`)
      const launch: ReturnType<typeof transition<Fields>> = transition<Fields>(state, observation)
      state = launch.next
      const started = launch.effects.at(-1)
      if (!started) {
        throw new Error('Missing launch')
      }
      requests.push(started.request)
      if (step % 3 === 0) {
        const close: ReturnType<typeof transition<Fields>> = transition(state, { type: 'close' })
        closures.push(close.effects.length)
        state = transition(close.next, { ...observation, reason: 'external' }).next
        if (state !== null) {
          throw new Error('Dismissed query reopened')
        }
      }
      for (const request of requests.slice(0, -1)) {
        expect(transition(state, resolve(request)).next).toBe(state)
      }
    }
    expect(closures).toEqual(Array.from({ length: 27 }, () => 1))
  })
})

it('replays seeded page races across provider swaps, child reorders and dismissals', () => {
  let seed = 0x5e_ed
  const choose = () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 2 ** 32
    return seed >= 0x80_00_00_00
  }
  for (let trace = 0; trace < 64; trace++) {
    const order = choose() ? [user, team] : [team, user]
    const first = transition<Fields>(null, observe('@a', order))
    const starts = first.effects.map((effect) => effect.request)
    const fast = choose() ? 0 : 1
    const ready = transition(first.next, resolve(starts[fast])).next
    const kind = starts[fast].query.kind
    const page = transition(ready, { type: 'more', kind })
    const stale = [starts[1 - fast], page.effects[0].request]
    const config = choose() ? order.toReversed() : order
    const sources = config.map((source) => ({ ...source, data: [...items] }))
    const change = observe('@ab', sources)
    const refresh = transition(page.next, { ...change, reason: 'external' })
    expect(refresh.effects.filter((e) => e.type === 'cancel').map((e) => e.request)).toEqual(
      expect.arrayContaining(stale)
    )
    const current = refresh.effects.filter((e) => e.type === 'start').map((e) => e.request)
    expect(current).toHaveLength(2)
    let state = refresh.next
    const delivered = new Set<string>()
    // A separate model only knows which new source succeeded, and if
    // the user closed the menu. It never reads the reducer's phases.
    const events = [...stale, ...current]
    let closed = false
    while (events.length > 0) {
      if (choose() && choose()) {
        state = transition(state, { type: 'close' }).next
        closed = true
      }
      const request = events.splice(choose() ? 0 : events.length - 1, 1)[0]
      const ok = choose()
      if (ok && current.includes(request)) {
        delivered.add(request.query.kind)
      }
      state = transition(
        state,
        ok ? resolve(request) : { type: 'failed', request, error: 'offline' }
      ).next
      const expected = closed
        ? []
        : sources.flatMap((source) => {
            const name = source.definition!.kind!
            return delivered.has(name)
              ? [
                  [name, 7],
                  [name, '7'],
                ]
              : []
          })
      expect(state?.visible.map((row) => [row.queryInfo.kind, row.result.id]) ?? []).toEqual(
        expected
      )
      for (const old of stale) {
        expect(currentRow(change.context, state, old.query, ada)).toBeNull()
      }
    }
  }
})

import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import type { SuggestionsLifecycleState } from '../../src/MentionsInputQueryState'
import {
  applyErroredPageResult,
  applyErroredQueryResult,
  applyLoadingPageResult,
  applySuccessfulPageResult,
  applySuccessfulQueryResult,
  createClearedSuggestionsState,
  createLoadingQueryState,
} from '../../src/MentionsInputQueryState'
import type { MentionDataItem, QueryInfo } from '../../src/types'
import countSuggestions from '../../src/utils/countSuggestions'
import { propertyTimeout } from './fcConfig'

// Contract (README "Async data", "Pagination"): each Mention child has its own
// query and results. A successful query replaces that child's results, a page
// appends to them, and a failed query clears them. A result for a child with no
// query state changes nothing (the hook drops stale responses before this). The focused suggestion always exists (or is
// 0 when there are none), and stays put while it still exists.

const CHILDREN = 3

interface ChildModel {
  status: 'loading' | 'success' | 'error'
  paginated: boolean
  ids: string[]
}

interface Model {
  children: Map<number, ChildModel>
  focusIndex: number
}

interface Real {
  state: SuggestionsLifecycleState
  pageCounter: number
}

const queryInfoFor = (childIndex: number): QueryInfo => ({
  childIndex,
  query: `q${childIndex}`,
  querySequenceStart: 0,
  querySequenceEnd: 2,
})

const itemsFor = (prefix: string, count: number): MentionDataItem[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    display: `${prefix} ${index}`,
  }))

const resultIds = (state: SuggestionsLifecycleState, childIndex: number): string[] | undefined =>
  Object.hasOwn(state.suggestions, childIndex)
    ? state.suggestions[childIndex].results.map(({ id }) => String(id))
    : undefined

const modelCount = (model: Model): number =>
  [...model.children.values()].reduce((sum, child) => sum + child.ids.length, 0)

const clampedFocus = (model: Model): number => {
  const count = modelCount(model)
  return model.focusIndex >= count ? Math.max(count - 1, 0) : model.focusIndex
}

const checkInvariants = (model: Model, real: Real): void => {
  const count = countSuggestions(real.state.suggestions)
  expect(count).toBe(modelCount(model))
  expect(real.state.focusIndex).toBe(model.focusIndex)
  expect(real.state.focusIndex).toBeGreaterThanOrEqual(0)
  expect(real.state.focusIndex).toBeLessThanOrEqual(Math.max(count - 1, 0))
  for (let childIndex = 0; childIndex < CHILDREN; childIndex += 1) {
    const child = model.children.get(childIndex)
    expect(resultIds(real.state, childIndex) ?? []).toEqual(child?.ids ?? [])
    expect(real.state.queryStates[childIndex]?.status).toBe(child?.status)
  }
}

class StartQuery implements fc.Command<Model, Real> {
  constructor(readonly childIndex: number) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    real.state = {
      ...real.state,
      queryStates: {
        ...real.state.queryStates,
        [this.childIndex]: createLoadingQueryState(queryInfoFor(this.childIndex), false),
      },
    }
    const previous = model.children.get(this.childIndex)
    model.children.set(this.childIndex, {
      status: 'loading',
      paginated: false,
      ids: previous?.ids ?? [],
    })
    checkInvariants(model, real)
  }
  toString = (): string => `StartQuery(${this.childIndex})`
}

class QuerySucceeds implements fc.Command<Model, Real> {
  constructor(
    readonly childIndex: number,
    readonly count: number,
    readonly paginated: boolean,
    readonly inlineAutocomplete: boolean
  ) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    const before = real.state
    real.pageCounter += 1
    const items = itemsFor(`c${this.childIndex}p${real.pageCounter}`, this.count)
    real.state = applySuccessfulQueryResult(
      real.state.suggestions,
      real.state.queryStates,
      this.childIndex,
      queryInfoFor(this.childIndex),
      {
        items,
        nextCursor: this.paginated ? 1 : null,
        hasMore: this.paginated,
        paginated: this.paginated,
      },
      real.state.focusIndex,
      this.inlineAutocomplete
    )
    const child = model.children.get(this.childIndex)
    if (child === undefined) {
      expect(real.state.suggestions).toBe(before.suggestions)
      expect(real.state.queryStates).toBe(before.queryStates)
    } else {
      model.children.set(this.childIndex, {
        status: 'success',
        paginated: this.paginated,
        ids: items.map(({ id }) => String(id)),
      })
      model.focusIndex = this.inlineAutocomplete ? 0 : clampedFocus(model)
    }
    checkInvariants(model, real)
  }
  toString = (): string =>
    `QuerySucceeds(${this.childIndex}, ${this.count}, paginated=${this.paginated}, inline=${this.inlineAutocomplete})`
}

class PageSucceeds implements fc.Command<Model, Real> {
  constructor(
    readonly childIndex: number,
    readonly count: number
  ) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    real.pageCounter += 1
    const items = itemsFor(`c${this.childIndex}p${real.pageCounter}`, this.count)
    real.state = applySuccessfulPageResult(
      real.state.suggestions,
      real.state.queryStates,
      this.childIndex,
      queryInfoFor(this.childIndex),
      { items, nextCursor: 2, hasMore: true, paginated: true },
      real.state.focusIndex
    )
    const child = model.children.get(this.childIndex)
    if (child?.paginated === true) {
      model.children.set(this.childIndex, {
        status: 'success',
        paginated: true,
        ids: [...child.ids, ...items.map(({ id }) => String(id))],
      })
      model.focusIndex = clampedFocus(model)
    }
    checkInvariants(model, real)
  }
  toString = (): string => `PageSucceeds(${this.childIndex}, ${this.count})`
}

class PageLoadsOrFails implements fc.Command<Model, Real> {
  constructor(
    readonly childIndex: number,
    readonly fails: boolean
  ) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    const before = real.state
    real.state = this.fails
      ? applyErroredPageResult(
          real.state.suggestions,
          real.state.queryStates,
          this.childIndex,
          new Error('page'),
          real.state.focusIndex
        )
      : applyLoadingPageResult(
          real.state.suggestions,
          real.state.queryStates,
          this.childIndex,
          real.state.focusIndex
        )
    expect(real.state.suggestions).toBe(before.suggestions)
    const pagination = real.state.queryStates[this.childIndex]?.pagination
    if (model.children.get(this.childIndex)?.paginated === true) {
      expect(pagination?.isLoading).toBe(!this.fails)
    }
    checkInvariants(model, real)
  }
  toString = (): string => `Page${this.fails ? 'Fails' : 'Loads'}(${this.childIndex})`
}

class QueryFails implements fc.Command<Model, Real> {
  constructor(readonly childIndex: number) {}
  check = (): boolean => true
  run(model: Model, real: Real): void {
    real.state = applyErroredQueryResult(
      real.state.suggestions,
      real.state.queryStates,
      this.childIndex,
      queryInfoFor(this.childIndex),
      new Error('query'),
      real.state.focusIndex
    )
    if (model.children.has(this.childIndex)) {
      model.children.set(this.childIndex, { status: 'error', paginated: false, ids: [] })
      model.focusIndex = clampedFocus(model)
    }
    checkInvariants(model, real)
  }
  toString = (): string => `QueryFails(${this.childIndex})`
}

class MoveFocus implements fc.Command<Model, Real> {
  constructor(readonly target: number) {}
  check = (model: Readonly<Model>): boolean => modelCount(model) > 0
  run(model: Model, real: Real): void {
    const focusIndex = this.target % modelCount(model)
    real.state = { ...real.state, focusIndex }
    model.focusIndex = focusIndex
    checkInvariants(model, real)
  }
  toString = (): string => `MoveFocus(${this.target})`
}

class Clear implements fc.Command<Model, Real> {
  check = (): boolean => true
  run(model: Model, real: Real): void {
    real.state = createClearedSuggestionsState()
    model.children.clear()
    model.focusIndex = 0
    checkInvariants(model, real)
  }
  toString = (): string => 'Clear'
}

const child = fc.nat({ max: CHILDREN - 1 })

const commands = fc.commands(
  [
    child.map((childIndex) => new StartQuery(childIndex)),
    fc
      .tuple(child, fc.nat({ max: 4 }), fc.boolean(), fc.boolean())
      .map(
        ([childIndex, count, paginated, inline]) =>
          new QuerySucceeds(childIndex, count, paginated, inline)
      ),
    fc
      .tuple(child, fc.nat({ max: 3 }))
      .map(([childIndex, count]) => new PageSucceeds(childIndex, count)),
    fc
      .tuple(child, fc.boolean())
      .map(([childIndex, fails]) => new PageLoadsOrFails(childIndex, fails)),
    child.map((childIndex) => new QueryFails(childIndex)),
    fc.nat({ max: 20 }).map((target) => new MoveFocus(target)),
    fc.constant(new Clear()),
  ],
  { size: '+1' }
)

describe('suggestion query state properties', () => {
  test.prop([commands])(
    'every sequence of results keeps suggestions and focus consistent',
    (sequence) => {
      fc.modelRun(
        () => ({
          model: { children: new Map(), focusIndex: 0 },
          real: { state: createClearedSuggestionsState(), pageCounter: 0 },
        }),
        sequence
      )
    },
    propertyTimeout(10)
  )
})

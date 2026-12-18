import { fc, test } from '@fast-check/vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, vi } from 'vitest'
import { Mention, MentionsInput } from '../../../src'
import type { MentionDataItem, MentionSearchContext } from '../../../src/types'
import { propertyTimeout, scaledRuns } from '../fcConfig'
import { avoids, KNOWN_BUGS, knownBug } from '../knownBugs'

// Async suggestions under any order of responses (plan, Layer 2 race spec).
// The data provider's promises go through fc.scheduler, which settles them in
// an order fast-check chooses, interleaved with typing. The contract (README
// "Async data", AGENTS.md "keep async suggestion flows race-safe"):
//
// - only the latest query's response is shown; a response that arrives after a
//   newer query was sent is ignored
// - while the latest query is loading, the last shown suggestions stay
// - once every response is in, the list is the latest query's results and
//   nothing is loading
// - Escape closes the list, and it stays closed until the next edit whatever
//   responses arrive (tests/MentionsInput.spec.tsx: "keeps suggestions cleared
//   when a late page result resolves after escape")
// - nothing is logged through console.error, aborted requests included

const PEOPLE: MentionDataItem[] = [
  { id: 'alice', display: 'Alice' },
  { id: 'bob', display: 'Bob' },
  { id: 'eliana', display: 'Eliana' },
  { id: 'leon', display: 'Léon' },
  { id: 'noel', display: 'Noel' },
  { id: 'nina', display: 'Nina' },
]

const resultsFor = (query: string): MentionDataItem[] =>
  PEOPLE.filter(({ display }) => (display ?? '').toLowerCase().includes(query.toLowerCase()))

interface Request {
  readonly query: string
  readonly results: MentionDataItem[]
  settled: boolean
  /** Whether it was still the latest request when its response arrived. */
  latestWhenSettled: boolean
}

type Step =
  | { readonly kind: 'type'; readonly text: string }
  | { readonly kind: 'backspace' }
  | { readonly kind: 'respond'; readonly count: number }
  | { readonly kind: 'escape' }

const step: fc.Arbitrary<Step> = fc.oneof(
  fc
    .constantFrom('a', 'l', 'i', 'e', 'o', 'n', 'b', 'x')
    .map((text) => ({ kind: 'type', text }) as const),
  fc.constant({ kind: 'backspace' } as const),
  fc.constant({ kind: 'escape' } as const),
  fc.integer({ min: 1, max: 3 }).map((count) => ({ kind: 'respond', count }) as const)
)

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let index = 0; index < 5; index += 1) {
      await Promise.resolve()
    }
  })
}

const optionTexts = (): string[] =>
  [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent ?? '')

const displays = (items: ReadonlyArray<MentionDataItem>): string[] =>
  items.map(({ display, id }) => display ?? String(id))

describe('async suggestions under any response order', () => {
  test.prop([fc.scheduler(), fc.array(step, { minLength: 1, maxLength: 14 }), fc.boolean()], {
    numRuns: scaledRuns(0.5, 20),
  })(
    'shows the latest query’s results, keeps the last ones while loading, and never shows stale ones',
    async (scheduler, steps, rejectOnAbort) => {
      const consoleError = vi.spyOn(console, 'error')
      const requests: Request[] = []
      // The last response that arrived while it was the latest: what the list should show.
      let lastApplied: MentionDataItem[] = []
      // Escape closed the list; the next edit opens it again.
      let dismissed = false

      const provider = (query: string, { signal }: MentionSearchContext) => {
        const request: Request = {
          query,
          results: resultsFor(query),
          settled: false,
          latestWhenSettled: false,
        }
        requests.push(request)
        const response = scheduler
          .schedule(Promise.resolve(request.results), `respond(${JSON.stringify(query)})`)
          .then((results) => {
            request.settled = true
            request.latestWhenSettled = requests.at(-1) === request && !signal.aborted
            if (request.latestWhenSettled) {
              lastApplied = results
            }
            return results
          })
        if (!rejectOnAbort) {
          return response
        }
        return new Promise<MentionDataItem[]>((resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('The request was aborted', 'AbortError'))
          })
          response.then(resolve, reject)
        })
      }

      function Harness() {
        const [value, setValue] = useState('')
        return (
          <MentionsInput value={value} onMentionsChange={({ value: next }) => setValue(next)}>
            <Mention trigger="@" data={provider} />
          </MentionsInput>
        )
      }

      const { container, unmount } = render(<Harness />)
      const input = container.querySelector<HTMLTextAreaElement>('textarea')
      if (input === null) {
        throw new Error('MentionsInput rendered no textarea')
      }
      act(() => {
        input.focus()
      })

      // Typed, not inserted: the keyup lets React see the new selection, as it
      // does at every key a person presses. Without it each Escape would meet
      // the select event keyless text leaves owed (PBT-018).
      const typeValue = (next: string, key: string): void => {
        fireEvent.change(input, {
          target: { value: next, selectionStart: next.length, selectionEnd: next.length },
        })
        fireEvent.keyUp(input, { key })
      }

      const check = (): void => {
        const latest = requests.at(-1)
        if (dismissed) {
          expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
        } else if (latest?.settled === true) {
          expect(optionTexts()).toEqual(displays(latest.results))
        } else {
          expect(optionTexts()).toEqual(displays(lastApplied))
        }
        expect(consoleError).not.toHaveBeenCalled()
      }

      try {
        typeValue('@', '@')
        await flush()
        check()
        for (const current of steps) {
          if (current.kind === 'type') {
            dismissed = false
            typeValue(`${input.value}${current.text}`, current.text)
          } else if (current.kind === 'backspace') {
            if (input.value.length > 1) {
              dismissed = false
              typeValue(input.value.slice(0, -1), 'Backspace')
            }
          } else if (current.kind === 'escape') {
            // With no options listed, Escape does nothing (PBT-022).
            const ignored =
              optionTexts().length === 0 && avoids(KNOWN_BUGS.escapeIgnoredWhileLoading)
            const open = document.querySelector('[data-slot="suggestions"]') !== null
            fireEvent.keyDown(input, { key: 'Escape', keyCode: 27 })
            if (open && !ignored) {
              dismissed = true
              lastApplied = []
            }
          } else {
            await act(async () => {
              for (let index = 0; index < current.count && scheduler.count() > 0; index += 1) {
                await scheduler.waitOne()
              }
            })
          }
          await flush()
          check()
        }

        await act(async () => {
          await scheduler.waitAll()
        })
        await flush()
        check()
        expect(
          document.querySelector('[data-slot="suggestions"]')?.getAttribute('aria-busy') ?? 'false'
        ).toBe('false')
      } finally {
        unmount()
        consoleError.mockRestore()
      }
    },
    propertyTimeout(200)
  )
})

knownBug(
  KNOWN_BUGS.escapeIgnoredWhileLoading,
  'Escape while the first results for "@a" load',
  async () => {
    let respond: (results: MentionDataItem[]) => void = () => {}
    const provider = (): Promise<MentionDataItem[]> =>
      new Promise((resolve) => {
        respond = resolve
      })
    function Harness() {
      const [value, setValue] = useState('')
      return (
        <MentionsInput value={value} onMentionsChange={({ value: next }) => setValue(next)}>
          <Mention trigger="@" data={provider} />
        </MentionsInput>
      )
    }
    const { container, unmount } = render(<Harness />)
    try {
      const input = container.querySelector<HTMLTextAreaElement>('textarea')
      if (input === null) {
        throw new Error('MentionsInput rendered no textarea')
      }
      act(() => {
        input.focus()
      })
      fireEvent.change(input, { target: { value: '@a', selectionStart: 2, selectionEnd: 2 } })
      fireEvent.keyUp(input, { key: 'a' })
      await flush()
      fireEvent.keyDown(input, { key: 'Escape', keyCode: 27 })
      await flush()
      await act(async () => {
        respond(resultsFor('a'))
        await Promise.resolve()
      })
      await flush()
      expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
    } finally {
      unmount()
    }
  }
)

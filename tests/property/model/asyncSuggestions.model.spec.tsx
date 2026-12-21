import { fc, test } from '@fast-check/vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Mention, MentionsInput } from '../../../src'
import type { MentionDataItem, MentionSearchContext } from '../../../src/types'
import { propertyTimeout, scaledRuns } from '../fcConfig'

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
//
// The model keeps its own text and query: each edit must send exactly one
// request, for the query the edit produced, and every case starts with
// competing requests so that responses can settle out of order.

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
}

type Step =
  | { readonly kind: 'type'; readonly text: string }
  | { readonly kind: 'backspace' }
  | { readonly kind: 'respond'; readonly count: number }
  | { readonly kind: 'escape' }

const typeStep = fc
  .constantFrom('a', 'l', 'i', 'e', 'o', 'n', 'b', 'x')
  .map((text) => ({ kind: 'type', text }) as const)

const step: fc.Arbitrary<Step> = fc.oneof(
  typeStep,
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

// Two letters before anything else: with the request for `@`, three are in
// flight at once, and the scheduler can settle them in any order.
const steps: fc.Arbitrary<Step[]> = fc
  .tuple(typeStep, typeStep, fc.array(step, { maxLength: 12 }))
  .map(([first, second, rest]) => [first, second, ...rest])

describe('async suggestions under any response order', () => {
  // The order the property is after, which random schedules need not include. The provider
  // ignores the abort, so the older response really is delivered.
  it('shows the newer response, and ignores the older one that follows it', async () => {
    const responses = new Map<string, (results: MentionDataItem[]) => void>()
    const { container } = render(
      <MentionsInput defaultValue="">
        <Mention
          trigger="@"
          data={(query: string) =>
            new Promise<MentionDataItem[]>((resolve) => responses.set(query, resolve))
          }
        />
      </MentionsInput>
    )
    const input = container.querySelector('textarea')!
    act(() => input.focus())
    for (const text of ['@a', '@al']) {
      fireEvent.change(input, {
        target: { value: text, selectionStart: text.length, selectionEnd: text.length },
      })
      await flush()
    }
    expect([...responses.keys()]).toEqual(['a', 'al'])
    expect(optionTexts()).toEqual([])

    const respond = async (query: string, display: string): Promise<void> => {
      responses.get(query)?.([{ id: display, display }])
      await flush()
    }
    await respond('al', 'Newer')
    expect(optionTexts()).toEqual(['Newer'])
    await respond('a', 'Older')
    expect(optionTexts()).toEqual(['Newer'])
  })

  test.prop([fc.scheduler(), steps, fc.boolean()], {
    numRuns: scaledRuns(0.5, 20),
  })(
    'shows the latest query’s results, keeps the last ones while loading, and never shows stale ones',
    async (scheduler, steps, rejectOnAbort) => {
      const consoleError = vi.spyOn(console, 'error')
      const requests: Request[] = []
      // What the model expects: the text, the request for its query, and the last
      // response that arrived while its request was the live one.
      let text = '@'
      let live: Request | null = null
      let lastApplied: MentionDataItem[] = []
      // Escape closed the list; the next edit opens it again.
      let dismissed = false

      const provider = (query: string, { signal }: MentionSearchContext) => {
        const request: Request = { query, results: resultsFor(query), settled: false }
        requests.push(request)
        const response = scheduler
          .schedule(Promise.resolve(request.results), `respond(${JSON.stringify(query)})`)
          .then((results) => {
            request.settled = true
            if (request === live) {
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
        if (dismissed) {
          expect(document.querySelector('[data-slot="suggestions"]')).toBeNull()
        } else if (live?.settled === true) {
          expect(optionTexts()).toEqual(displays(live.results))
        } else {
          expect(optionTexts()).toEqual(displays(lastApplied))
        }
        expect(consoleError).not.toHaveBeenCalled()
      }

      // An edit sends exactly one request, for the query after the trigger.
      const edit = async (next: string, key: string): Promise<void> => {
        const sent = requests.length
        text = next
        dismissed = false
        typeValue(next, key)
        await flush()
        expect(requests.map(({ query }) => query).slice(sent)).toEqual([text.slice(1)])
        live = requests[sent]
      }

      try {
        await edit('@', '@')
        check()
        for (const current of steps) {
          if (current.kind === 'type') {
            await edit(`${text}${current.text}`, current.text)
          } else if (current.kind === 'backspace') {
            if (text.length > 1) {
              await edit(text.slice(0, -1), 'Backspace')
            }
          } else if (current.kind === 'escape') {
            // The text always holds an open `@` query, so Escape always closes the list
            // (PBT-022, Escape ignored while only the loading status shows, is fixed in v7).
            fireEvent.keyDown(input, { key: 'Escape', keyCode: 27 })
            dismissed = true
            live = null
            lastApplied = []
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

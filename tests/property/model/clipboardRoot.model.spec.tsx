import { fc, test } from '@fast-check/vitest'
import { render } from '@testing-library/react'
import { Activity } from 'react'
import { flushSync } from 'react-dom'
import { expect } from 'vitest'
import { useMentionsDocumentEvents } from '../../../src/useMentionsDocumentEvents'
import { propertyTimeout, scaledRuns } from '../fcConfig'

// The root that handles a clipboard event, whatever the app's own listeners do while it is on its
// way: move the input to another root, hide or show the editor, stop the event, or send another
// inside it. The app can also send an event again, before or after the task that cleans up.
//
// The contract: each event is handled once, at the root that the input was in when it was sent,
// unless a listener below that root stopped it or left the editor hidden.
//
// The model takes the root from the tree before it sends the event, while the hook reads it from
// the event's path. No listener here moves the input before the hook's own has run: the FAQ
// ("Does `MentionsInput` work inside a shadow root?") says that a capture listener that moves the
// editor into or out of a slot's fallback content is not covered.

const PLACES = [
  'light DOM',
  'slotted',
  'fallback content',
  'open root',
  'closed root itself',
  'root in a slotted element',
  'detached',
  'other document',
] as const
type Place = (typeof PLACES)[number]

const ACTIONS = ['nothing', 'restart', 'hide', 'show', 'stop', 'send another'] as const
type Action = (typeof ACTIONS)[number] | Place

const action = fc.constantFrom<Action>(...ACTIONS)
const actionOrMove = fc.oneof(action, fc.constantFrom<Action>(...PLACES))

/** What the listeners do on an event's way: on the input in capture and in bubble, and above it. */
const plan = fc.record({ capture: action, bubble: actionOrMove, parent: actionOrMove })
type Plan = typeof plan extends fc.Arbitrary<infer Value> ? Value : never

const steps = fc.array(fc.record({ plan, sameEvent: fc.boolean(), taskAfter: fc.boolean() }), {
  minLength: 1,
  maxLength: 6,
})

const copy = () => new Event('copy', { bubbles: true, composed: true })
const nextTask = () => new Promise((resolve) => setTimeout(resolve))
const noop = () => {}

const buildPage = () => {
  const append = (parent: ParentNode, tag = 'div') => {
    const element = document.createElement(tag)
    parent.append(element)
    return element
  }
  const page = append(document.body)
  const host = append(page)
  const open = host.attachShadow({ mode: 'open' })
  const slotted = document.createElement('div')
  const slottedHost = document.createElement('div')
  const parents: Record<Place, ParentNode> = {
    'light DOM': append(page),
    slotted,
    'fallback content': append(append(open, 'slot')),
    'open root': append(open),
    'closed root itself': append(page).attachShadow({ mode: 'closed' }),
    'root in a slotted element': append(slottedHost.attachShadow({ mode: 'open' })),
    detached: document.createElement('div'),
    'other document': document.implementation.createHTMLDocument().body,
  }
  const move = (input: Element, place: Place) => {
    // The slot shows its fallback content only while the host has no children.
    host.replaceChildren(
      ...(place === 'slotted' ? [slotted] : []),
      ...(place === 'root in a slotted element' ? [slottedHost] : [])
    )
    parents[place].append(input)
  }
  return { page, parents: Object.values(parents), move }
}

const isPlace = (next: Action): next is Place => (PLACES as readonly string[]).includes(next)

test.prop([fc.constantFrom(...PLACES), steps], { numRuns: scaledRuns(0.5, 100) })(
  'handles each clipboard event once, at the root that it started in',
  async (start, sequence) => {
    const { page, parents, move } = buildPage()
    const input = document.createElement('textarea')
    move(input, start)

    const heard: Array<[Event, EventTarget | null]> = []
    const expected: Array<[Event, EventTarget | null]> = []
    // A new handler each time, so that the effect starts again at each render, too.
    const Editor = () => {
      useMentionsDocumentEvents({
        input,
        onBeforeInput: noop,
        onClipboard: (event) => heard.push([event, event.currentTarget]),
        onSelectionChange: noop,
      })
      return null
    }
    const ui = (visible: boolean) => (
      <Activity mode={visible ? 'visible' : 'hidden'}>
        <Editor />
      </Activity>
    )

    let visible = true
    const show = (next: boolean) => {
      visible = next
      flushSync(() => view.rerender(ui(next)))
    }
    // Of the event that is on its way, the innermost one.
    let current: { plan?: Plan; parent: Node | null; stopped: boolean } | undefined
    const send = (event: Event, next?: Plan) => {
      const outer = current
      const root = input.getRootNode()
      const sent = { plan: next, parent: input.parentNode, stopped: false }
      current = sent
      input.dispatchEvent(event)
      current = outer
      if (!sent.stopped && visible) {
        expected.push([event, root])
      }
    }
    const act = (event: Event, next: Action = 'nothing') => {
      if (isPlace(next)) {
        move(input, next)
      } else if (next === 'restart') {
        const before = visible
        show(false)
        show(before)
      } else if (next === 'hide' || next === 'show') {
        show(next === 'show')
      } else if (next === 'send another') {
        send(copy())
      } else if (next === 'stop' && current) {
        current.stopped = true
        event.stopPropagation()
      }
    }
    // All of them are there before the editor's own.
    input.addEventListener('copy', (event) => act(event, current?.plan?.capture), true)
    input.addEventListener('copy', (event) => act(event, current?.plan?.bubble))
    for (const parent of parents) {
      parent.addEventListener('copy', (event) => {
        if (parent === current?.parent) {
          act(event, current.plan?.parent)
        }
      })
    }

    const view = render(ui(true))
    try {
      let event = copy()
      for (const { plan: next, sameEvent, taskAfter } of sequence) {
        event = sameEvent ? event : copy()
        send(event, next)
        // Compared by identity: the events all look the same.
        expect(heard.length).toBe(expected.length)
        expect(heard.every((entry, at) => entry.every((part, i) => part === expected[at][i]))).toBe(
          true
        )
        if (taskAfter) {
          await nextTask()
        }
      }
    } finally {
      view.unmount()
      page.remove()
    }
  },
  propertyTimeout(20)
)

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
// unless a listener on or below that root stopped it or left the editor hidden.
//
// The editor is hidden by an `<Activity>`, or loses its input as when its `inputComponent` hides only
// the field. It leaves an input that it lost, but not one that is hidden, at the next task.
//
// The editor can start out hidden, and then gets to know its input only once a listener shows it.
// Shown by one that is past the input, it has no record of where the event started: it still hears
// the event unless the input moved out of that root before the showing listener ran, the showing
// listener was already on that root, or a rerender on that root itself replaced its listener; and
// it never hears it at another root, or twice.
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

const hiding = fc.constantFrom('hides the editor', 'takes its input')

test.prop([fc.constantFrom(...PLACES), fc.boolean(), hiding, steps], {
  numRuns: scaledRuns(0.5, 100),
})(
  'handles each clipboard event once, at the root that it started in',
  async (start, startsVisible, hides, sequence) => {
    const { page, parents, move } = buildPage()
    const input = document.createElement('textarea')
    move(input, start)

    const heard: Array<[Event, EventTarget | null]> = []
    const expected: Array<[Event, EventTarget | null]> = []
    // A new handler each time, so that the effect starts again at each render, too.
    const Editor = ({ hasInput }: { hasInput: boolean }) => {
      useMentionsDocumentEvents({
        input: hasInput ? input : null,
        onBeforeInput: noop,
        onClipboard: (event) => heard.push([event, event.currentTarget]),
        onSelectionChange: noop,
      })
      return null
    }
    const ui = (visible: boolean) => (
      <Activity mode={visible || hides === 'takes its input' ? 'visible' : 'hidden'}>
        <Editor hasInput={visible || hides === 'hides the editor'} />
      </Activity>
    )

    let visible = startsVisible
    let shownBefore = startsVisible
    const show = (next: boolean) => {
      visible = next
      shownBefore ||= next
      flushSync(() => view.rerender(ui(next)))
    }
    // Of the event that is on its way, the innermost one. It is recorded unless the editor is first
    // shown after the capture listeners on the input.
    let current:
      | { plan?: Plan; parent: Node | null; stopped: boolean; recorded: boolean }
      | undefined
    const send = (event: Event, next?: Plan) => {
      const outer = current
      const root = input.getRootNode()
      const sent = { plan: next, parent: input.parentNode, stopped: false, recorded: false }
      current = sent
      input.dispatchEvent(event)
      current = outer
      // Without a recorded route, the editor listens on the starting root before its bubble phase
      // only if shown at the input's bubble (and not reset on the root itself), or shown at a
      // parent below the root while the input still belongs to that root or its document.
      const reachesRoot =
        sent.recorded ||
        (next?.bubble === 'show'
          ? sent.parent !== root || (next.parent !== 'show' && next.parent !== 'restart')
          : next?.parent === 'show' &&
            sent.parent !== root &&
            (input.ownerDocument === root || input.getRootNode() === root))
      if (!sent.stopped && visible && reachesRoot) {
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
    input.addEventListener('copy', (event) => {
      if (current) {
        current.recorded = shownBefore
      }
      act(event, current?.plan?.bubble)
    })
    for (const parent of parents) {
      parent.addEventListener('copy', (event) => {
        if (parent === current?.parent) {
          act(event, current.plan?.parent)
        }
      })
    }

    const view = render(ui(startsVisible))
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
          shownBefore &&= visible || hides === 'hides the editor'
        }
      }
    } finally {
      view.unmount()
      page.remove()
    }
  },
  propertyTimeout(20)
)

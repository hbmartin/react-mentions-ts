import type { MentionsInputChangeEvent } from '../../../src'

/**
 * What the page last heard from onMentionsChange, and how its triggers are set
 * up. Plain JSON: Bombadil's extractors return it as is.
 */
export type ProbeState = {
  change: {
    value: string
    plainTextValue: string
    trigger: string
    mentions: Array<{ id: string; display: string; plainTextIndex: number; childIndex: number }>
  } | null
  triggers: Array<{
    trigger: string
    allowSpaceInQuery: boolean
    ignoreAccents: boolean
    appendSpaceOnAdd: boolean
    /** Whether the markup shows the item's display (it has `__display__`) rather than its id. */
    showsDisplay: boolean
    displays: string[]
  }>
}

export const toProbeChange = (event: MentionsInputChangeEvent): ProbeState['change'] => ({
  value: event.value,
  plainTextValue: event.plainTextValue,
  trigger: event.trigger.type,
  mentions: event.mentions.map((mention) => ({
    id: String(mention.id),
    display: mention.display,
    plainTextIndex: mention.plainTextIndex,
    childIndex: mention.childIndex,
  })),
})

/**
 * Hidden output that bombadil/mentions.spec.ts reads. It only reports what
 * the page was told: the spec compares it with what the page shows.
 */
export function StateProbe({ state }: Readonly<{ state: ProbeState }>) {
  return (
    <output hidden data-probe="state">
      {JSON.stringify(state)}
    </output>
  )
}

/**
 * Records key and pointer events on a hidden element's attributes, through
 * native listeners: a React state update on keydown re-renders the page and
 * changes how MentionsInput behaves (PBT-018), so the probe must not cause one.
 *
 * - `data-last-key`: the `key` of the last keydown.
 * - `data-keyless`: whether text arrived (an input or paste event) with no key
 *   down, and no key or pointer event has happened since.
 * - `data-seen`: the input's selection (`start,end`) at the last keydown, keyup
 *   or mouseup, the moments React checks it for `onSelect`. A selection that
 *   has moved since (a click that collapses a range lands after mouseup) owes
 *   React a select event, like keyless text.
 */
export const recordInputEvents = (document: Document): (() => void) => {
  const output = document.createElement('output')
  output.hidden = true
  output.dataset.probe = 'events'
  output.dataset.keyless = 'false'
  document.body.append(output)
  let keyDown = false
  // React reads the focused element's selection, whatever the event's target.
  const see = () => {
    const input = document.activeElement
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
      output.dataset.seen = `${input.selectionStart},${input.selectionEnd}`
    }
  }
  const listeners: Array<[string, (event: Event) => void]> = [
    [
      'keydown',
      (event) => {
        keyDown = true
        output.dataset.lastKey = (event as KeyboardEvent).key
        output.dataset.keyless = 'false'
        see()
      },
    ],
    [
      'keyup',
      () => {
        keyDown = false
        output.dataset.keyless = 'false'
        see()
      },
    ],
    ['mousedown', () => (output.dataset.keyless = 'false')],
    [
      'mouseup',
      () => {
        output.dataset.keyless = 'false'
        see()
      },
    ],
    ['input', () => (output.dataset.keyless = String(!keyDown))],
    ['paste', () => (output.dataset.keyless = String(!keyDown))],
  ]
  for (const [type, listener] of listeners) {
    document.addEventListener(type, listener, true)
  }
  return () => {
    for (const [type, listener] of listeners) {
      document.removeEventListener(type, listener, true)
    }
    output.remove()
  }
}

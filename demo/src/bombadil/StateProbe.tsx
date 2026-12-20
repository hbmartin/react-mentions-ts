import type { MentionsInputChangeEvent } from '../../../src'

/**
 * What the page last heard from onMentionsChange, and how its triggers are set
 * up. Plain JSON: Bombadil's extractors return it as is.
 */
export type ProbeState = {
  change: {
    value: string
    plainTextValue: string
    /**
     * `plainTextValue` as the control holds it. v7 draws line breaks as the control keeps
     * them: a textarea folds CRLF and CR to LF, and a single-line input hides them
     * (README "Upgrading to v7"; docs/architecture/v7/migration.md). The stored value keeps them.
     */
    controlText: string
    /** v7 `change.cause.type`: input, paste, cut, insert-text or pick. */
    cause: string
    /** v7 `change.removedAtomic.length`: the mentions this edit removed. */
    removed: number
    /**
     * `plainTextIndex` is where the mention's display starts in `controlText`, so the spec can
     * compare it with the input's selection. `plainStart` is v7's `mention.plain.start`, its
     * offset in `plainTextValue`.
     */
    mentions: Array<{
      id: string
      display: string
      kind: string
      plainTextIndex: number
      plainStart: number
    }>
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

const toControlText = (plain: string, singleLine: boolean): string =>
  singleLine ? plain.replaceAll(/[\r\n]+/g, '') : plain.replaceAll(/\r\n?/g, '\n')

export const toProbeChange = (
  event: MentionsInputChangeEvent,
  singleLine: boolean
): ProbeState['change'] => ({
  value: event.value,
  plainTextValue: event.plainTextValue,
  controlText: toControlText(event.plainTextValue, singleLine),
  cause: event.cause.type,
  removed: event.removedAtomic.length,
  mentions: event.mentions.map((mention) => ({
    id: String(mention.id),
    display: mention.display,
    kind: mention.kind,
    plainTextIndex: toControlText(event.plainTextValue.slice(0, mention.plain.start), singleLine)
      .length,
    plainStart: mention.plain.start,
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
 * Records the last key on a hidden element's attribute, through a native listener:
 * a React state update on keydown re-renders the page and can change how
 * MentionsInput behaves (6.0.0's PBT-018 Enter variant), so the probe must not
 * cause one. smoke.spec.ts reads `data-last-key` to check Bombadil's key codes.
 */
export const recordInputEvents = (document: Document): (() => void) => {
  const output = document.createElement('output')
  output.hidden = true
  output.dataset.probe = 'events'
  document.body.append(output)
  const listener = (event: Event) => {
    output.dataset.lastKey = (event as KeyboardEvent).key
  }
  document.addEventListener('keydown', listener, true)
  return () => {
    document.removeEventListener('keydown', listener, true)
    output.remove()
  }
}

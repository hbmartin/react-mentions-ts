import {
  project,
  type Document,
  type Occurrence,
  type Projection,
  type RangeAt,
  type Control,
} from './document'
import type { EditResult } from './edits'
import type { MentionOccurrence, MentionsInputChangeEvent } from '../types'

export type Proposal<Extra extends Record<string, unknown> = Record<string, unknown>> = Extract<
  EditResult<Extra>,
  { type: 'changed' }
>
export interface BoundFrame {
  readonly view: Projection
  readonly selection: RangeAt<Control> | null
}
export interface Pending {
  readonly base: Projection
  readonly change: Proposal
  readonly target: object
}

export function reconcile(
  previous: BoundFrame | null,
  pending: Pending | null,
  doc: Document,
  singleLine: boolean,
  range: BoundFrame['selection']
): {
  type: 'echo' | 'reuse' | 'replace' | 'reject'
  frame: BoundFrame
  restore: BoundFrame['selection']
} {
  const prior = previous?.view
  if (previous && prior?.singleLine === singleLine && (!pending || prior === pending.base)) {
    if (pending?.change.doc === doc) {
      const { view, selection, restoreSelection } = pending.change
      const current = selection.start === range?.start && selection.end === range.end
      return {
        type: 'echo',
        frame: { view, selection: range },
        restore: current && restoreSelection ? selection : null,
      }
    }
    if (prior.doc === doc) {
      if (pending) {
        return { type: 'reject', frame: previous, restore: null }
      }
      const same =
        previous.selection?.start === range?.start && previous.selection?.end === range?.end
      return {
        type: 'reuse',
        frame: same ? previous : { view: prior, selection: range },
        restore: null,
      }
    }
  }
  return {
    type: 'replace',
    frame: { view: project(doc, singleLine), selection: null },
    restore: null,
  }
}

export const mentionFor = ({
  id,
  kind,
  display,
  editing,
  stored,
  plain,
}: Occurrence): MentionOccurrence => ({
  id,
  kind,
  display,
  editing,
  stored: { ...stored },
  plain: { ...plain },
})
export const contextFor = (doc: Document) => ({
  value: doc.value,
  plainTextValue: doc.plainText,
  idValue: doc.idValue,
  mentions: doc.occurrences.map((item) => mentionFor(item)),
})
export function eventFor<Extra extends Record<string, unknown>>(
  before: Document,
  change: Proposal<Extra>,
  nativeEvent?: Event
): MentionsInputChangeEvent<Extra> {
  const { cause, removedAtomic, splice, doc } = change
  return {
    ...contextFor(doc),
    previousValue: before.value,
    ...splice,
    nativeEvent,
    removedAtomic: removedAtomic.map((item) => mentionFor(item)),
    cause: cause.type === 'pick' ? { ...cause, mention: mentionFor(cause.mention) } : cause,
  }
}

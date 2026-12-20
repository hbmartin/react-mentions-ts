import type { Document, Occurrence, Projection } from './document'
import type { EditResult } from './edits'
import type { MentionOccurrence, MentionsInputChangeEvent } from '../types'

export type Proposal = Extract<EditResult<Record<string, unknown>>, { type: 'changed' }>
export interface Pending {
  readonly base: Projection
  readonly change: Proposal
  readonly target: object
}
export function reconcile(
  previous: Projection | null,
  pending: Pending | null,
  incoming: Projection
) {
  if (previous === null) {
    return 'replace'
  }
  if (!pending) {
    return previous === incoming ? 'reuse' : 'replace'
  }
  if (previous !== pending.base || previous.singleLine !== incoming.singleLine) {
    return 'replace'
  }
  if (incoming.doc === pending.change.doc) {
    return 'echo'
  }
  return previous === incoming ? 'reject' : 'replace'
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
export function eventFor(
  before: Document,
  change: Proposal,
  nativeEvent?: Event
): MentionsInputChangeEvent {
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

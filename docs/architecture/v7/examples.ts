// Compile-only design checks. The functions in the other modules are declarations.
import { parse, project, positions, toStored } from './document'
import type { Choice, Control, Definition, Frame, Serializer } from './document'
import { accept, edit } from './edits'
import type { EditResult, Intent } from './edits'
import { present, transition } from './suggestions'
import type { Context, Page, Request, Step, Suggestions } from './suggestions'
import { eventFor, reconcile } from './adapter'
import type { Binding } from './adapter'

export function positionsAtCaret(definition: Definition, caret: Control) {
  const doc = parse('@[Ada](7) @a\n\nZ', [definition])
  const view = project(doc, 'input')
  const { first, last } = positions(view, caret)
  // Control offset 6 gives plain positions 6 through 8, stored positions 12 through 14.
  // @ts-expect-error A DOM offset cannot index the plain-text value.
  toStored(doc, caret, 'start')
  return [toStored(doc, first, 'start'), toStored(doc, last, 'end')] as const
}

export function typeInto(frame: Frame, input: Extract<Intent, { type: 'input' }>) {
  const result = edit(frame, input)
  if (result.type !== 'changed') return null
  // Propose synchronously. Only the owner commit that answers this can restore the caret.
  return {
    event: eventFor(result),
    onCommit: (binding: Binding) => reconcile(frame, result, binding),
  }
}

interface User extends Choice {
  readonly department: string
}

export function acceptVisible(current: Context, state: Suggestions<User>): EditResult | null {
  const shown = present(current, state)
  if (shown.mode === 'closed') return null
  const row = shown.mode === 'inline' ? shown.row : shown.focused
  if (!row) return null
  // @ts-expect-error An ordinary edit cannot bypass the live row check.
  edit(current.frame, { type: 'pick', choice: row.item })
  return accept(current, state, row)
}

export function resolveAfterEscape(
  state: Suggestions<User>,
  request: Request,
  page: Page<User>
): Step<User> {
  const dismissed = transition(state, { type: 'escape' })
  // For a loading overlay, dismissed.effects cancels the request. An ignored abort
  // still leaves this transition closed with no new effects.
  return transition(dismissed.next, { type: 'resolved', request, page })
}

export function checkBoundaries(serializer: Serializer, result: EditResult) {
  // @ts-expect-error A pick must identify the written occurrence and its decoded id.
  const incomplete: Serializer = { ...serializer, insert: () => '@alice' }
  // @ts-expect-error A rejection has no new document to publish.
  return [incomplete, result.after]
}

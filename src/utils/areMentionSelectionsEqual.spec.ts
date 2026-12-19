import type { MentionSelection } from '../types'
import { areMentionSelectionsEqual } from './areMentionSelectionsEqual'

const baseSelection = (overrides: Partial<MentionSelection> = {}): MentionSelection => ({
  id: 'alpha',
  display: 'Alpha',
  stored: { start: 0, end: 10 },
  plain: { start: 0, end: 5 },
  editing: 'atomic',
  selection: 'inside',
  kind: 'mention',
  ...overrides,
})

describe('areMentionSelectionsEqual', () => {
  it('returns true when every selection matches', () => {
    const prev = [baseSelection()]
    const next = [baseSelection()]
    expect(areMentionSelectionsEqual(prev, next)).toBe(true)
  })

  it('returns false when lengths differ', () => {
    const prev: MentionSelection[] = []
    const next = [baseSelection()]
    expect(areMentionSelectionsEqual(prev, next)).toBe(false)
  })

  it('returns false when any tracked field changes', () => {
    const prev = [baseSelection()]
    const next = [baseSelection({ plain: { start: 0, end: 6 } })]
    expect(areMentionSelectionsEqual(prev, next)).toBe(false)
  })
})

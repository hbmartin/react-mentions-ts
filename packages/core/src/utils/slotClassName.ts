import type { SlotClassName } from '../types'

/** A slot's class for its current state: the string itself, or what the function returns. */
export const resolveSlotClassName = <State>(
  className: SlotClassName<State> | undefined,
  state: State
): string | undefined => (typeof className === 'function' ? className(state) : className)

/**
 * Joins the classes given, in order. Returns `undefined` when there are none, so the
 * element gets no empty `class` attribute.
 */
export const joinClassNames = (
  ...classNames: ReadonlyArray<string | undefined>
): string | undefined => {
  const joined = classNames.filter(Boolean).join(' ')
  return joined.length > 0 ? joined : undefined
}

import createInternalRegExp from './createInternalRegExp'
import escapeRegex, { escapeRegexClass } from './escapeRegex'

interface TriggerOptions {
  allowSpaceInQuery?: boolean
  ignoreAccents?: boolean
}

export const makeTriggerRegex = (
  trigger: string | RegExp = '@',
  options: TriggerOptions = {}
): RegExp => {
  if (trigger instanceof RegExp) {
    return trigger
  }

  const { allowSpaceInQuery, ignoreAccents } = options
  const allowSpacesInQuery = allowSpaceInQuery === true
  const escapedTriggerChar = escapeRegex(trigger)
  const triggerClassChars = escapeRegexClass(trigger)

  // A character class must exclude the whole trigger scalar, never one surrogate.
  let unicode = ignoreAccents === true
  for (const character of trigger) {
    if (character.length > 1) {
      unicode = true
      break
    }
  }
  return createInternalRegExp(
    `(?:^|\\s)(${escapedTriggerChar}([^${allowSpacesInQuery ? '' : '\\s'}${triggerClassChars}]*))$`,
    unicode ? 'u' : ''
  )
}

import createInternalRegExp from './createInternalRegExp'
import escapeRegex, { escapeRegexClass } from './escapeRegex'

interface TriggerOptions {
  allowSpaceInQuery?: boolean
  ignoreAccents?: boolean
}

// A helper may need Unicode mode for a trigger even when accent folding
// is off. Preserve the historical /u convention for caller-written regexes.
const accentPolicies = new WeakMap<RegExp, boolean>()
export const ignoresAccents = (trigger: RegExp) => accentPolicies.get(trigger) ?? trigger.unicode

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
  const regex = createInternalRegExp(
    `(?:^|\\s)(${escapedTriggerChar}([^${allowSpacesInQuery ? '' : '\\s'}${triggerClassChars}]*))$`,
    unicode ? 'u' : ''
  )
  accentPolicies.set(regex, ignoreAccents === true)
  return regex
}

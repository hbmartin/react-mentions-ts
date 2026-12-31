import createInternalRegExp from './createInternalRegExp'

// Flags that change what a pattern matches; a placeholder pattern is embedded in a larger
// Unicode-mode RegExp, so they could not be honoured.
const UNSUPPORTED_PATTERN_FLAGS = /[imsv]/

const countCapturingGroups = (source: string): number =>
  // `(?:source)|` always matches the empty string, and its result has one slot per group.
  (createInternalRegExp(`(?:${source})|`, 'u').exec('') as RegExpExecArray).length - 1

const matchesEmptyString = (source: string): boolean =>
  createInternalRegExp(`^(?:${source})$`, 'u').test('')

/**
 * Turns an app's placeholder pattern into the single capturing group a serializer embeds.
 * The pattern runs in Unicode mode, must not capture (extra groups would shift the positions
 * the serializer reads the id and display from) and must not match an empty string.
 */
const toPlaceholderGroup = (name: string, pattern: RegExp): string => {
  if (UNSUPPORTED_PATTERN_FLAGS.test(pattern.flags)) {
    throw new Error(
      `${name} must not use the i, m, s or v flags (got /${pattern.source}/${pattern.flags}); spell the variants out in the pattern instead${
        pattern.flags.includes('s') ? ', such as [\\s\\S] for a . that matches line breaks' : ''
      }.`
    )
  }

  if (countCapturingGroups(pattern.source) > 0) {
    throw new Error(
      `${name} must not contain capturing groups (got /${pattern.source}/); use (?:...) instead.`
    )
  }

  if (matchesEmptyString(pattern.source)) {
    throw new Error(
      `${name} must not match an empty string (got /${pattern.source}/); use + instead of *.`
    )
  }

  return `(${pattern.source})`
}

export default toPlaceholderGroup

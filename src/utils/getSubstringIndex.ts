type IndexOf = (
  text: string,
  needle: string,
  ignoreAccents: boolean,
  caseInsensitive: boolean
) => number

// Search the folded strings, then project the matched interval back to
// UTF-16 display offsets. Only hits with changed coordinates need a walk.
export function findSubstring(
  haystack: string,
  needle: string,
  ignoreAccents = false,
  caseInsensitive = true,
  indexOf: IndexOf = (text, query) => text.indexOf(query)
) {
  function fold(value: string) {
    const text = ignoreAccents ? value.normalize('NFD').replaceAll(/\p{M}/gu, '') : value
    return caseInsensitive ? text.toLowerCase() : text
  }
  const text = fold(haystack)
  const query = fold(needle)
  const index = indexOf(text, query, false, false)
  if (index < 0) {
    return null
  }
  const limit = index + query.length
  if (query.length === 0 || (!ignoreAccents && text.length === haystack.length)) {
    return { start: index, end: limit }
  }
  let start = 0
  let end = 0
  let offset = 0
  for (const character of haystack) {
    const width = fold(character).length
    // Removed combining marks belong to the preceding matched base.
    if (offset >= limit && width > 0) {
      break
    }
    if (offset <= index) {
      start = end
    }
    end += character.length
    offset += width
  }
  return { start, end }
}

const getSubstringIndex = (
  haystack: string,
  needle: string,
  ignoreAccents?: boolean,
  caseInsensitive?: boolean
): number => findSubstring(haystack, needle, ignoreAccents, caseInsensitive)?.start ?? -1

export default getSubstringIndex

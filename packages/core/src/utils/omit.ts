const omit = <T extends Record<string, unknown>, K extends PropertyKey>(
  obj: T,
  ...rest: Array<K | ReadonlyArray<K>>
): Partial<T> => {
  const keysToOmit = new Set(rest.flat() as PropertyKey[])
  // fromEntries defines each key, so an own `__proto__` key stays an own key.
  return Object.fromEntries(
    Object.entries(obj).filter(([key, value]) => !keysToOmit.has(key) && value !== undefined)
  ) as Partial<T>
}

export default omit

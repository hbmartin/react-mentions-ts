const omit = <T extends Record<string, unknown>, K extends PropertyKey>(
  obj: T,
  ...rest: Array<K | ReadonlyArray<K>>
): Partial<T> => {
  const keysToOmit = new Set(rest.flat() as PropertyKey[])
  return Object.keys(obj).reduce<Partial<T>>((acc, key) => {
    if (Object.hasOwn(obj, key) && !keysToOmit.has(key) && obj[key as keyof T] !== undefined) {
      // Define rather than assign, so an own `__proto__` key stays an own key.
      Object.defineProperty(acc, key, {
        value: obj[key as keyof T],
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }
    return acc
  }, {})
}

export default omit

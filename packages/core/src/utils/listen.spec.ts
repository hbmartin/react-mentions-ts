import { listen } from './listen'

it("listens on a node also when the global EventTarget is not the DOM's own", () => {
  // As with global-jsdom, which leaves Node.js's own in place.
  class ForeignEventTarget {
    addEventListener() {
      throw new TypeError('Value of "this" must be of type EventTarget')
    }
    removeEventListener() {
      throw new TypeError('Value of "this" must be of type EventTarget')
    }
  }
  vi.stubGlobal('EventTarget', ForeignEventTarget)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const node = document.createElement('div')
  const heard = vi.fn()

  const stop = listen(node, ['paste'], heard)
  node.dispatchEvent(new Event('paste'))
  expect(heard).toHaveBeenCalledTimes(1)

  stop()
  node.dispatchEvent(new Event('paste'))
  expect(heard).toHaveBeenCalledTimes(1)
})

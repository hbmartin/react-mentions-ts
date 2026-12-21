import { always, next, now } from '@antithesishq/bombadil'
import { actions, extract, weighted } from '@antithesishq/bombadil/browser'
import { clicks, lastAction } from '@antithesishq/bombadil/browser/defaults/actions'

import { KEY, findInput, isPress, readEvents, readProbe } from './page.ts'

export { fixtureMounts } from './mount.ts'

// Checks the harness and Bombadil's key codes before mentions.spec.ts relies
// on them: typed text reaches React's onMentionsChange, ArrowLeft (37) moves
// the caret one place back, and ArrowDown (40) moves the active option one
// place down. Run on the `default` fixture: `pnpm test:bombadil --smoke`.

const caret = extract((state) => {
  const input = findInput(state.document)
  return input === null
    ? null
    : { start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0, value: input.value }
})

const probe = extract((state) => ({
  reported: readProbe(state.document)?.change?.plainTextValue ?? null,
  lastKey: readEvents(state.document).lastKey,
}))

const options = extract((state) => {
  const listed = [...state.document.querySelectorAll('[role="option"]')]
  return {
    count: listed.length,
    active: listed.findIndex((option) => option.getAttribute('aria-selected') === 'true'),
  }
})

const focused = extract((state) => findInput(state.document) === state.document.activeElement)

const KEY_NAMES: Record<number, string> = { [KEY.left]: 'ArrowLeft', [KEY.down]: 'ArrowDown' }

/** PressKey sends the key Bombadil means by the code: React sees the matching `key`. */
export const keyCodesMapToKeys = always(() => {
  const action = lastAction.current
  if (action === null || typeof action !== 'object' || !('PressKey' in action)) {
    return true
  }
  return probe.current.lastKey === KEY_NAMES[action.PressKey.code]
})

export const typedTextReachesReact = always(
  () => probe.current.reported === null || probe.current.reported === caret.current?.value
)

export const arrowLeftMovesCaretBack = always(
  now(() => {
    const before = caret.current
    return next(() => {
      const after = caret.current
      if (before === null || after === null || !isPress(lastAction.current, KEY.left)) {
        return true
      }
      const expected = before.start === before.end ? Math.max(before.start - 1, 0) : before.start
      return after.start === expected && after.end === expected
    })
  })
)

// Only after a key press: typed text arrives without key events, and then the
// first ArrowDown is lost to PBT-018 (mentions.spec.ts checks that case).
export const arrowDownMovesActiveOption = always(
  now(() => {
    const before = options.current
    const afterKeyPress =
      isPress(lastAction.current, KEY.left) || isPress(lastAction.current, KEY.down)
    return next(() => {
      const after = options.current
      if (
        !afterKeyPress ||
        !isPress(lastAction.current, KEY.down) ||
        before.count < 2 ||
        after.count !== before.count
      ) {
        return true
      }
      return after.active === (before.active + 1) % before.count
    })
  })
)

// ASCII only, so one key press moves the caret by one code unit.
export const smokeActions = weighted([
  [2, actions(() => [{ TypeText: { text: { Regexp: '@?[a-e ]{1,2}' } } }]).when(focused)],
  [
    4,
    actions(() => [{ PressKey: { code: KEY.left } }, { PressKey: { code: KEY.down } }]).when(
      focused
    ),
  ],
  // Clicks focus the input (and reach the options).
  [1, clicks],
])

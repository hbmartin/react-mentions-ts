import type { Action } from '@antithesishq/bombadil/browser'

import type { ProbeState } from '../demo/src/bombadil/StateProbe'

// Readers for the harness page (demo/bombadil.html), shared by the specs.
// Specs may export only properties and action generators, so helpers live here.

export type { ProbeState }

/** DOM key codes, as Bombadil's PressKey takes them (checked by smoke.spec.ts). */
export const KEY = {
  backspace: 8,
  tab: 9,
  enter: 13,
  escape: 27,
  end: 35,
  home: 36,
  left: 37,
  up: 38,
  right: 39,
  down: 40,
  delete: 46,
} as const

export const readProbe = (document: Document): ProbeState | null => {
  const text = document.querySelector('[data-probe="state"]')?.textContent
  return text === undefined || text === null ? null : (JSON.parse(text) as ProbeState)
}

export const findInput = (document: Document): HTMLTextAreaElement | HTMLInputElement | null =>
  document.querySelector<HTMLTextAreaElement | HTMLInputElement>('[role="combobox"]')

export const isPress = (action: Action | null, code: number, shift = false): boolean =>
  action !== null &&
  typeof action === 'object' &&
  'PressKey' in action &&
  action.PressKey.code === code &&
  (action.PressKey.shift ?? false) === shift

/** What demo/src/bombadil/StateProbe.tsx `recordInputEvents` saw. */
export const readEvents = (
  document: Document
): { lastKey: string | null; keyless: boolean; seen: string | null } => {
  const output = document.querySelector<HTMLElement>('[data-probe="events"]')
  return {
    lastKey: output?.dataset.lastKey ?? null,
    keyless: output?.dataset.keyless === 'true',
    seen: output?.dataset.seen ?? null,
  }
}

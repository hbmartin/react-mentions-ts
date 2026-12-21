import { always } from '@antithesishq/bombadil'
import { extract } from '@antithesishq/bombadil/browser'

import { findInput, readProbe } from './page.ts'

// The property that every spec must export: without it, a run on a page that never mounted
// is clean.

const harness = extract((state) => ({
  // The fixture the runner asked for, in a cookie it sets. The page picks its fixture from the
  // URL, so the URL can't vouch for it.
  wanted: /(?:^|; )bombadil-fixture=([^;]*)/.exec(state.document.cookie)?.[1] ?? null,
  mounted: readProbe(state.document)?.fixture ?? null,
  input: findInput(state.document) !== null,
}))

/**
 * The page is the fixture the runner asked for, with its input and probe. Every other
 * property passes on a page without them, so without this one a page that failed to mount,
 * or some other page, would pass as clean.
 */
export const fixtureMounts = always(() => {
  const { wanted, mounted, input } = harness.current
  return mounted !== null && mounted === wanted && input
})

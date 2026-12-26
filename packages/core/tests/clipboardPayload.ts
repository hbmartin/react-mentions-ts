import { parse } from '../src/engine/document'
import type { MentionChildConfig } from '../src/types'
import { clipboardHtml } from '../src/utils/mentionsClipboard'

/** The HTML that copying the whole of `markup` puts on the clipboard. */
export const clipboardHtmlOf = (
  markup: string,
  config: ReadonlyArray<MentionChildConfig>
): string =>
  clipboardHtml(parse(markup, config), {
    shown: { start: 0, end: markup.length },
    offset: 0,
    markup,
  })

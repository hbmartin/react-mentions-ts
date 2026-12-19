import type { MentionChildConfig } from '../types'
import { parse, type Document as MentionDocument } from '../engine/document'

export const MENTIONS_MARKUP_HTML_ATTRIBUTE = 'data-react-mentions'

const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const escapeHtmlAttribute = (text: string): string =>
  escapeHtml(text).replaceAll('\r', '&#13;').replaceAll('\n', '&#10;')

/**
 * Serializes a markup fragment to an HTML clipboard payload: mentions become
 * `<strong data-mention-id>` elements for rich-text targets, and the raw markup is
 * carried on a wrapper attribute so another MentionsInput can restore it losslessly
 * even when the custom `text/react-mentions` clipboard type is stripped.
 */
export const buildMentionsClipboardHtml = <
  Extra extends Record<string, unknown> = Record<string, unknown>,
>(
  markupValue: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): string => {
  return clipboardHtml(parse(markupValue, config), 0, markupValue.length)
}

export function clipboardHtml(doc: MentionDocument, start: number, end: number): string {
  const markupValue = doc.value.slice(start, end)
  let contentHtml = ''
  for (const span of doc.spans) {
    const from = Math.max(start, span.stored.start)
    const until = Math.min(end, span.stored.end)
    if (from >= until) {
      continue
    }
    contentHtml +=
      span.type === 'mention' && from === span.stored.start && until === span.stored.end
        ? `<strong data-mention-id="${escapeHtmlAttribute(span.id)}">${escapeHtml(span.display)}</strong>`
        : escapeHtml(doc.value.slice(from, until)).replaceAll(/\r\n?|\n/g, '<br>')
  }
  return `<span ${MENTIONS_MARKUP_HTML_ATTRIBUTE}="${escapeHtmlAttribute(markupValue)}">${contentHtml}</span>`
}

/**
 * Extracts the raw mentions markup from an HTML clipboard payload produced by
 * `buildMentionsClipboardHtml`. Returns null for foreign or unparsable HTML.
 */
export const extractMentionsMarkupFromHtml = (clipboardHtml: string): string | null => {
  if (clipboardHtml.length === 0 || typeof DOMParser === 'undefined') {
    return null
  }

  const doc = new DOMParser().parseFromString(clipboardHtml, 'text/html')
  return (
    doc
      .querySelector(`[${MENTIONS_MARKUP_HTML_ATTRIBUTE}]`)
      ?.getAttribute(MENTIONS_MARKUP_HTML_ATTRIBUTE) ?? null
  )
}

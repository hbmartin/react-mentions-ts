import type { MentionChildConfig } from '../types'
import {
  parse,
  project,
  resolveRange,
  toControl,
  type Document as MentionDocument,
  type RangeAt,
} from '../engine/document'
import { selection, type Fragment } from '../engine/edits'
import { toControlText } from './controlText'

export const MENTIONS_MARKUP_HTML_ATTRIBUTE = 'data-react-mentions'
const OFFSET_ATTRIBUTE = `${MENTIONS_MARKUP_HTML_ATTRIBUTE}-offset`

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
  const whole = { start: 0, end: markupValue.length }
  return clipboardHtml(parse(markupValue, config), {
    shown: whole,
    offset: 0,
    markup: markupValue,
  })
}

/**
 * Rich-text targets get `shown`, the part of `doc` that was selected. The markup can hold more
 * than that, and show more than the copied text, which starts `offset` into what it shows.
 */
export function clipboardHtml(
  doc: MentionDocument,
  {
    shown: { start, end },
    offset,
    markup,
  }: Pick<Fragment, 'offset' | 'markup'> & { shown: RangeAt<number> }
): string {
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
  const offsetAttribute = offset === 0 ? '' : ` ${OFFSET_ATTRIBUTE}="${offset}"`
  return `<span ${MENTIONS_MARKUP_HTML_ATTRIBUTE}="${escapeHtmlAttribute(markup)}"${offsetAttribute}>${contentHtml}</span>`
}

/**
 * Extracts the raw mentions markup from an HTML clipboard payload produced by
 * `clipboardHtml`, and where the copied text starts in what it shows. Returns null for
 * foreign or unparsable HTML.
 */
export const extractMentionsMarkupFromHtml = (
  clipboardHtml: string
): Pick<Fragment, 'offset' | 'markup'> | null => {
  if (clipboardHtml.length === 0 || typeof DOMParser === 'undefined') {
    return null
  }

  const doc = new DOMParser().parseFromString(clipboardHtml, 'text/html')
  const wrapper = doc.querySelector(`[${MENTIONS_MARKUP_HTML_ATTRIBUTE}]`)
  return wrapper
    ? {
        markup: wrapper.getAttribute(MENTIONS_MARKUP_HTML_ATTRIBUTE) ?? '',
        offset: Number(wrapper.getAttribute(OFFSET_ATTRIBUTE)),
      }
    : null
}

/**
 * The markup, if the copied text comes from it, and null otherwise. The plain text is what was
 * selected in the source control: a textarea holds `\r\n` and `\r` as `\n`, and an input drops
 * line breaks. The markup holds whole mentions, so it may show more than that text, but only
 * the rest of the mentions that the selection's ends were in.
 */
export const getTrustedClipboardMarkup = <Extra extends Record<string, unknown>>(
  { markup, offset }: Pick<Fragment, 'offset' | 'markup'>,
  plainText: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): string | null => {
  // A copy always has text. Without it, the check below would only find a caret.
  if (markup.length === 0 || plainText.length === 0) {
    return null
  }

  const doc = parse(markup, config)
  const copiedText = toControlText(plainText, false)
  const range = selection(offset, offset + copiedText.length)
  const isTrusted = [false, true].some((singleLine) => {
    const view = project(doc, singleLine)
    const whole = resolveRange(view, range, 'edit')?.plain
    return (
      whole !== undefined &&
      view.text.slice(range.start, range.end) === copiedText &&
      toControl(view, whole.start) === 0 &&
      toControl(view, whole.end) === view.text.length
    )
  })
  return isTrusted ? markup : null
}

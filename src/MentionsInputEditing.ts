import type { MentionChildConfig } from './types'
import ensureNumber from './utils/ensureNumber'
import {
  applyChangeToValue,
  iterateMentionsMarkup,
  mapPlainTextIndices,
  spliceString,
} from './utils'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import { deriveMentionValueSnapshot, getPlainTextIndexAt } from './MentionsInputDerived'

export interface MarkupSelectionRange {
  safeSelectionStart: number
  safeSelectionEnd: number
  markupStartIndex: number
  markupEndIndex: number
}

export interface PasteResult<Extra extends Record<string, unknown> = Record<string, unknown>> {
  value: string
  snapshot: MentionValueSnapshot<Extra>
  nextSelectionStart: number
}

export interface CutResult<Extra extends Record<string, unknown> = Record<string, unknown>> {
  value: string
  snapshot: MentionValueSnapshot<Extra>
  nextSelectionStart: number
}

export type InsertTextResult<Extra extends Record<string, unknown> = Record<string, unknown>> =
  PasteResult<Extra>

export interface InputChangeResult<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> extends PasteResult<Extra> {
  nextSelectionEnd: number
  shouldRestoreSelection: boolean
}

export const getMarkupSelectionRange = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  selectionStart: number | null,
  selectionEnd: number | null
): MarkupSelectionRange => {
  const safeSelectionStart = selectionStart ?? 0
  const safeSelectionEnd = selectionEnd ?? safeSelectionStart
  const [mappedMarkupStartIndex, mappedMarkupEndIndex] = mapPlainTextIndices(value, config, [
    { indexInPlainText: safeSelectionStart, inMarkupCorrection: 'START' },
    { indexInPlainText: safeSelectionEnd, inMarkupCorrection: 'END' },
  ])

  return {
    safeSelectionStart,
    safeSelectionEnd,
    markupStartIndex: ensureNumber(mappedMarkupStartIndex, value.length),
    markupEndIndex: ensureNumber(mappedMarkupEndIndex, value.length),
  }
}

// Line endings in the text between mentions as a textarea holds them. A mention's markup is
// kept as it is: its line breaks may be part of an id or of the template.
const normalizeTextLineEndings = <Extra extends Record<string, unknown>>(
  markup: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): string => {
  if (!markup.includes('\r')) {
    return markup
  }
  let normalized = ''
  iterateMentionsMarkup(
    markup,
    config,
    (mentionMarkup) => {
      normalized += mentionMarkup
    },
    (text) => {
      normalized += text.replaceAll(/\r\n?/g, '\n')
    }
  )
  return normalized
}

export const applyInsertTextToMentionsValue = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  selectionStart: number | null,
  selectionEnd: number | null,
  text: string
): InsertTextResult<Extra> => {
  const { markupStartIndex, markupEndIndex } = getMarkupSelectionRange(
    value,
    config,
    selectionStart,
    selectionEnd
  )
  const normalizedText = normalizeTextLineEndings(text, config)
  const nextValue = spliceString(value, markupStartIndex, markupEndIndex, normalizedText)

  return {
    value: nextValue,
    snapshot: deriveMentionValueSnapshot<Extra>(nextValue, config),
    // After the inserted text as the new value reads it, which may differ from how it reads
    // alone.
    nextSelectionStart: getPlainTextIndexAt(
      nextValue,
      config,
      markupStartIndex + normalizedText.length
    ),
  }
}

export const applyPasteToMentionsValue = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  selectionStart: number | null,
  selectionEnd: number | null,
  pastedText: string
): PasteResult<Extra> => {
  return applyInsertTextToMentionsValue(value, config, selectionStart, selectionEnd, pastedText)
}

export const applyCutToMentionsValue = <Extra extends Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  selectionStart: number | null,
  selectionEnd: number | null
): CutResult<Extra> => {
  const { safeSelectionStart, markupStartIndex, markupEndIndex } = getMarkupSelectionRange(
    value,
    config,
    selectionStart,
    selectionEnd
  )
  const nextValue = [value.slice(0, markupStartIndex), value.slice(markupEndIndex)].join('')

  return {
    value: nextValue,
    snapshot: deriveMentionValueSnapshot<Extra>(nextValue, config),
    nextSelectionStart: safeSelectionStart,
  }
}

export const applyInputChangeToMentionsValue = <Extra extends Record<string, unknown>>(
  value: string,
  plainTextValue: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  selectionStartBefore: number,
  selectionEndBefore: number,
  selectionEndAfter: number
): InputChangeResult<Extra> => {
  const nextValue = applyChangeToValue(
    value,
    plainTextValue,
    {
      selectionStartBefore,
      selectionEndBefore,
      selectionEndAfter,
    },
    config
  )
  const snapshot = deriveMentionValueSnapshot<Extra>(nextValue, config)

  // Where the value reads otherwise than the control, as when the change took in a whole
  // mention or completed one, the control is set to other text than it holds. The caret is
  // put back after what was inserted, read in the new value: the change starts at the start of
  // a mention it starts inside.
  let nextSelectionStart = selectionEndAfter
  const shouldRestoreSelection = snapshot.plainText !== plainTextValue
  if (shouldRestoreSelection) {
    const [spliceStart] = mapPlainTextIndices(value, config, [
      {
        indexInPlainText: Math.min(selectionStartBefore, selectionEndAfter),
        inMarkupCorrection: 'START',
      },
    ])
    nextSelectionStart = getPlainTextIndexAt(
      nextValue,
      config,
      ensureNumber(spliceStart, value.length) +
        Math.max(0, selectionEndAfter - selectionStartBefore)
    )
  }

  return {
    value: nextValue,
    snapshot,
    nextSelectionStart,
    nextSelectionEnd: nextSelectionStart,
    shouldRestoreSelection,
  }
}

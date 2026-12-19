import type { MentionChildConfig } from '../types'
import ensureNumber from './ensureNumber'
import getPlainText from './getPlainText'
import { mapPlainTextIndices } from './mapPlainTextIndex'
import spliceString from './spliceString'

interface SelectionChange {
  selectionStartBefore?: number | 'undefined'
  selectionEndBefore?: number | 'undefined'
  selectionEndAfter: number
}

interface ResolvedSelectionChange {
  selectionStartBefore: number
  selectionEndBefore: number
  selectionEndAfter: number
}

interface SpliceRange {
  insert: string
  spliceStart: number
  spliceEnd: number
}

interface AppliedChange {
  value: string
  // The index in value right after the text the change inserted.
  insertEnd: number
}

const normalizeSelectionPoint = (value: number | 'undefined' | undefined): number | undefined => {
  if (value === 'undefined') {
    return undefined
  }
  return value
}

const resolveSelection = (
  selection: SelectionChange,
  oldPlainTextLength: number,
  plainTextLength: number
): ResolvedSelectionChange => {
  const selectionEndAfter = selection.selectionEndAfter
  const lengthDelta = oldPlainTextLength - plainTextLength
  const selectionStartBefore =
    normalizeSelectionPoint(selection.selectionStartBefore) ?? selectionEndAfter + lengthDelta
  const selectionEndBefore =
    normalizeSelectionPoint(selection.selectionEndBefore) ?? selectionStartBefore

  return { selectionStartBefore, selectionEndBefore, selectionEndAfter }
}

const isCollapsedSelection = ({
  selectionStartBefore,
  selectionEndBefore,
  selectionEndAfter,
}: ResolvedSelectionChange): boolean =>
  selectionStartBefore === selectionEndBefore && selectionEndBefore === selectionEndAfter

const hasNoEffectiveChange = (
  oldPlainTextValue: string,
  plainTextValue: string,
  selection: ResolvedSelectionChange
): boolean => oldPlainTextValue === plainTextValue && isCollapsedSelection(selection)

const shouldAdjustForCombinedCharacters = (
  oldPlainTextValue: string,
  plainTextValue: string,
  selection: ResolvedSelectionChange
): boolean =>
  isCollapsedSelection(selection) &&
  oldPlainTextValue.length === plainTextValue.length &&
  oldPlainTextValue !== plainTextValue

const adjustSelectionForCombinedCharacters = ({
  selectionStartBefore,
  selectionEndBefore,
  selectionEndAfter,
}: ResolvedSelectionChange): ResolvedSelectionChange => ({
  selectionStartBefore: Math.max(0, selectionStartBefore - 1),
  selectionEndBefore: Math.max(0, selectionEndBefore - 1),
  selectionEndAfter,
})

const getSpliceRange = (
  plainTextValue: string,
  selection: ResolvedSelectionChange,
  lengthDelta: number
): SpliceRange => {
  const { selectionStartBefore, selectionEndBefore, selectionEndAfter } = selection
  const spliceStart = Math.min(selectionStartBefore, selectionEndAfter)
  const spliceEnd =
    selectionStartBefore === selectionEndAfter
      ? Math.max(selectionEndBefore, selectionStartBefore + lengthDelta)
      : selectionEndBefore

  return {
    insert: plainTextValue.slice(selectionStartBefore, selectionEndAfter),
    spliceStart,
    spliceEnd,
  }
}

const getMismatchRecoveryRange = (
  oldPlainTextValue: string,
  plainTextValue: string
): SpliceRange => {
  let spliceStart = 0
  while (
    spliceStart < plainTextValue.length &&
    spliceStart < oldPlainTextValue.length &&
    plainTextValue[spliceStart] === oldPlainTextValue[spliceStart]
  ) {
    spliceStart++
  }

  let spliceEndOfNew = plainTextValue.length
  let spliceEndOfOld = oldPlainTextValue.length
  while (
    spliceEndOfNew > spliceStart &&
    spliceEndOfOld > spliceStart &&
    plainTextValue[spliceEndOfNew - 1] === oldPlainTextValue[spliceEndOfOld - 1]
  ) {
    spliceEndOfNew--
    spliceEndOfOld--
  }

  return {
    insert: plainTextValue.slice(spliceStart, spliceEndOfNew),
    spliceStart,
    spliceEnd: spliceEndOfOld,
  }
}

const applySpliceRange = <Extra extends Record<string, unknown> = Record<string, unknown>>(
  value: string,
  config: ReadonlyArray<MentionChildConfig<Extra>>,
  spliceRange: SpliceRange
): { newValue: string; insertEnd: number; willRemoveMention: boolean } => {
  const { insert, spliceStart, spliceEnd } = spliceRange
  const [mappedSpliceStart, mappedSpliceEnd, controlSpliceStart, controlSpliceEnd] =
    mapPlainTextIndices<Extra>(value, config, [
      { indexInPlainText: spliceStart, inMarkupCorrection: 'START' },
      { indexInPlainText: spliceEnd, inMarkupCorrection: 'END' },
      { indexInPlainText: spliceStart, inMarkupCorrection: 'NULL' },
      { indexInPlainText: spliceEnd, inMarkupCorrection: 'NULL' },
    ])

  const markupSpliceStart = ensureNumber(mappedSpliceStart, value.length)
  return {
    newValue: spliceString(
      value,
      markupSpliceStart,
      ensureNumber(mappedSpliceEnd, value.length),
      insert
    ),
    insertEnd: markupSpliceStart + insert.length,
    willRemoveMention: controlSpliceStart === null || controlSpliceEnd === null,
  }
}

// Applies a change from the plain text textarea to the underlying marked up value
// guided by the textarea text selection ranges before and after the change. Tells where the
// text it inserted ends in the splice it applied, which can start before the change reported.
const applyChangeToValue = <Extra extends Record<string, unknown> = Record<string, unknown>>(
  value: string,
  plainTextValue: string,
  selection: SelectionChange,
  config: ReadonlyArray<MentionChildConfig<Extra>>
): AppliedChange => {
  const oldPlainTextValue = getPlainText<Extra>(value, config)
  const lengthDelta = oldPlainTextValue.length - plainTextValue.length
  let resolvedSelection = resolveSelection(
    selection,
    oldPlainTextValue.length,
    plainTextValue.length
  )

  if (hasNoEffectiveChange(oldPlainTextValue, plainTextValue, resolvedSelection)) {
    const [caret] = mapPlainTextIndices<Extra>(value, config, [
      { indexInPlainText: resolvedSelection.selectionEndAfter, inMarkupCorrection: 'END' },
    ])
    return { value, insertEnd: ensureNumber(caret, value.length) }
  }

  // Fixes an issue with replacing combined characters for complex input. Eg like accented letters on OSX
  if (shouldAdjustForCombinedCharacters(oldPlainTextValue, plainTextValue, resolvedSelection)) {
    resolvedSelection = adjustSelectionForCombinedCharacters(resolvedSelection)
  }

  const initialSpliceRange = getSpliceRange(plainTextValue, resolvedSelection, lengthDelta)
  const initial = applySpliceRange(value, config, initialSpliceRange)

  // test for auto-completion changes
  if (
    initial.willRemoveMention ||
    getPlainText<Extra>(initial.newValue, config) === plainTextValue
  ) {
    return { value: initial.newValue, insertEnd: initial.insertEnd }
  }

  // some auto-correction is going on
  const recovered = applySpliceRange(
    value,
    config,
    getMismatchRecoveryRange(oldPlainTextValue, plainTextValue)
  )
  return { value: recovered.newValue, insertEnd: recovered.insertEnd }
}

export default applyChangeToValue

import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import { parse } from '../../src/engine/document'
import { edit, selection } from '../../src/engine/edits'
import type { EditResult, Frame } from '../../src/engine/edits'
import getPlainText from '../../src/utils/getPlainText'
import { domainConfig, domainValueModel } from './arbitraries/domain'
import {
  applyControlEditToModel,
  controlTextOf,
  controlToPlain,
  editIsModeled,
  frameFor,
  modelsEditsExactly,
  plainTextEdit,
  toExpectedMention,
  touchesMention,
} from './arbitraries/edits'
import type { PlainTextEdit } from './arbitraries/edits'
import { anyString } from './arbitraries/text'
import type { ValueModel } from './arbitraries/value'

// Contract (README "Editing", docs/architecture/v7/README.md section 3): the input
// reports an edit of the control text. The markup gets the same edit: text outside
// it is kept, mentions it does not touch are kept as they were, and a mention it
// touches is removed whole.
//
// v7: 6.0's applyChangeToValue is gone. A native change is the engine's `input`
// intent (`edit(frame, { type: 'input', ... })` in src/engine/edits.ts), with the
// selection before the change in the frame.
//
// A textarea folds CRLF and CR to LF, so the edits are of the control text, in control
// offsets, and a native edit never inserts a CR (plainTextEdit). The stored value keeps
// its CRs; the reference model maps the edit back (applyControlEditToModel).

const modelAndEdit = domainValueModel()
  .filter(modelsEditsExactly)
  .chain((model) => plainTextEdit(model).map((plainEdit) => ({ model, edit: plainEdit })))
  .filter(({ model, edit: plainEdit }) =>
    editIsModeled(model, plainEdit.affectedStart, plainEdit.affectedEnd, plainEdit.inserted)
  )

const touchesAMention = (model: ValueModel, plainEdit: PlainTextEdit): boolean =>
  touchesMention(
    model,
    controlToPlain(model.plain, plainEdit.affectedStart),
    controlToPlain(model.plain, plainEdit.affectedEnd)
  )

/** The stored value after an engine edit: `unchanged` keeps the value it started from. */
const valueAfter = (before: Frame, result: EditResult<Record<string, unknown>>): string => {
  if (result.type === 'rejected') {
    throw new Error(`edit rejected: ${result.reason}`)
  }
  return result.type === 'changed' ? result.doc.value : before.view.doc.value
}

const applyNativeEdit = (
  model: ValueModel,
  plainEdit: PlainTextEdit,
  before: { start: number; end: number } = {
    start: plainEdit.selectionStartBefore,
    end: plainEdit.selectionEndBefore,
  }
): string => {
  const frame = frameFor(model.value, model.configCase.config, before.start, before.end)
  return valueAfter(
    frame,
    edit(frame, {
      type: 'input',
      textAfter: plainEdit.newPlain,
      selectionAfter: selection(plainEdit.selectionEndAfter),
      data: plainEdit.inserted === '' ? null : plainEdit.inserted,
      composing: false,
    })
  )
}

describe('engine input edit properties (6.0: applyChangeToValue)', () => {
  test.prop([modelAndEdit])(
    'applies a plain-text edit to the markup, removing the mentions it touches',
    ({ model, edit: plainEdit }) => {
      expect(applyNativeEdit(model, plainEdit)).toBe(
        applyControlEditToModel(
          model,
          plainEdit.affectedStart,
          plainEdit.affectedEnd,
          plainEdit.inserted
        ).model.value
      )
    }
  )

  test.prop([modelAndEdit.filter(({ model, edit }) => !touchesAMention(model, edit))])(
    'an edit that touches no mention shows exactly the new control text',
    ({ model, edit: plainEdit }) => {
      const { config } = model.configCase
      const result = applyNativeEdit(model, plainEdit)

      expect(controlTextOf(getPlainText(result, config))).toBe(plainEdit.newPlain)
      expect(
        parse(result, config).occurrences.map((occurrence) => {
          const { id, display } = toExpectedMention(config, occurrence)
          return { id, display }
        })
      ).toEqual(model.mentions.map(({ id, display }) => ({ id, display })))
    }
  )

  // 6.0 took `'undefined'` for a selection it had lost. A v7 frame always has one, so
  // the analogue is a stale selection: the change is inferred from the texts and the caret.
  test.prop([
    modelAndEdit
      .filter(({ model, edit }) => !touchesAMention(model, edit))
      .chain(({ model, edit: plainEdit }) =>
        fc.record({
          model: fc.constant(model),
          edit: fc.constant(plainEdit),
          stale: fc.constantFrom(0, controlTextOf(model.plain).length),
        })
      ),
  ])(
    'with a stale selection before the edit, the markup still shows the new control text',
    ({ model, edit: plainEdit, stale }) => {
      const result = applyNativeEdit(model, plainEdit, { start: stale, end: stale })

      expect(controlTextOf(getPlainText(result, model.configCase.config))).toBe(plainEdit.newPlain)
    }
  )

  test.prop([domainValueModel().filter(modelsEditsExactly), fc.nat()])(
    'an unchanged control text with a collapsed caret leaves the value alone',
    (model, rawCaret) => {
      const text = controlTextOf(model.plain)
      const caret = rawCaret % (text.length + 1)
      const frame = frameFor(model.value, model.configCase.config, caret)

      expect(
        edit(frame, {
          type: 'input',
          textAfter: text,
          selectionAfter: selection(caret),
          composing: false,
        })
      ).toEqual({ type: 'unchanged' })
    }
  )

  test.prop([
    domainConfig,
    anyString(30),
    anyString(30),
    fc.integer({ min: -3, max: 40 }),
    fc.integer({ min: -3, max: 40 }),
    fc.integer({ min: -3, max: 40 }),
  ])(
    'never throws for any value, plain text and selection',
    (configCase, value, newPlain, startBefore, endBefore, endAfter) => {
      const frame = frameFor(value, configCase.config, startBefore, endBefore)
      const result = edit(frame, {
        type: 'input',
        textAfter: newPlain,
        selectionAfter: selection(endAfter),
        composing: false,
      })

      expect(['changed', 'unchanged', 'rejected']).toContain(result.type)
    }
  )
})

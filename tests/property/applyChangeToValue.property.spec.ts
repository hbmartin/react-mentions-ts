import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import applyChangeToValue from '../../src/utils/applyChangeToValue'
import getMentions from '../../src/utils/getMentions'
import getPlainText from '../../src/utils/getPlainText'
import { domainConfig, domainValueModel } from './arbitraries/domain'
import { applyEditToModel, plainTextEdit, touchesMention } from './arbitraries/edits'
import type { PlainTextEdit } from './arbitraries/edits'
import { anyString } from './arbitraries/text'
import type { ValueModel } from './arbitraries/value'

// Contract (README "Editing", applyChangeToValue.ts): the input reports an edit
// of the plain text. The markup gets the same edit: text outside it is kept,
// mentions it does not touch are kept as they were, and a mention it touches
// is removed whole.

const modelAndEdit = domainValueModel().chain((model) =>
  plainTextEdit(model).map((edit) => ({ model, edit }))
)

const touchesAMention = (model: ValueModel, edit: PlainTextEdit): boolean =>
  touchesMention(model, edit.affectedStart, edit.affectedEnd)

describe('applyChangeToValue properties', () => {
  test.prop([modelAndEdit])(
    'applies a plain-text edit to the markup, removing the mentions it touches',
    ({ model, edit }) => {
      const result = applyChangeToValue(
        model.value,
        edit.newPlain,
        {
          selectionStartBefore: edit.selectionStartBefore,
          selectionEndBefore: edit.selectionEndBefore,
          selectionEndAfter: edit.selectionEndAfter,
        },
        model.configCase.config
      )

      expect(result).toBe(
        applyEditToModel(model, edit.affectedStart, edit.affectedEnd, edit.inserted).value
      )
    }
  )

  test.prop([modelAndEdit.filter(({ model, edit }) => !touchesAMention(model, edit))])(
    'an edit that touches no mention shows exactly the new plain text',
    ({ model, edit }) => {
      const { config } = model.configCase
      const result = applyChangeToValue(
        model.value,
        edit.newPlain,
        {
          selectionStartBefore: edit.selectionStartBefore,
          selectionEndBefore: edit.selectionEndBefore,
          selectionEndAfter: edit.selectionEndAfter,
        },
        config
      )

      expect(getPlainText(result, config)).toBe(edit.newPlain)
      expect(getMentions(result, config).map(({ id, display }) => ({ id, display }))).toEqual(
        model.mentions.map(({ id, display }) => ({ id, display }))
      )
    }
  )

  test.prop([modelAndEdit.filter(({ model, edit }) => !touchesAMention(model, edit))])(
    'without the selection before the edit, the markup still shows the new plain text',
    ({ model, edit }) => {
      const { config } = model.configCase
      const result = applyChangeToValue(
        model.value,
        edit.newPlain,
        {
          selectionStartBefore: 'undefined',
          selectionEndBefore: 'undefined',
          selectionEndAfter: edit.selectionEndAfter,
        },
        config
      )

      expect(getPlainText(result, config)).toBe(edit.newPlain)
    }
  )

  test.prop([domainValueModel(), fc.nat()])(
    'an unchanged plain text with a collapsed caret leaves the value alone',
    (model, rawCaret) => {
      const caret = rawCaret % (model.plain.length + 1)

      expect(
        applyChangeToValue(
          model.value,
          model.plain,
          { selectionStartBefore: caret, selectionEndBefore: caret, selectionEndAfter: caret },
          model.configCase.config
        )
      ).toBe(model.value)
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
      expect(
        typeof applyChangeToValue(
          value,
          newPlain,
          {
            selectionStartBefore: startBefore,
            selectionEndBefore: endBefore,
            selectionEndAfter: endAfter,
          },
          configCase.config
        )
      ).toBe('string')
    }
  )
})

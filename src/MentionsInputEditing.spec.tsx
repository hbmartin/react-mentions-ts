import React from 'react'
import { Mention, createMarkupSerializer } from './index'
import { parse, project, resolveRange } from './engine/document'
import { edit, selection, type Intent } from './engine/edits'
import type { MentionSerializer, MentionChildConfig } from './types'
type Config = readonly MentionChildConfig[]
const getMarkupSelectionRange = (
  value: string,
  config: Config,
  start: number | null,
  end: number | null
) => {
  const view = project(parse(value, config), false)
  const range = selection(start ?? 0, end ?? 0)
  const stored = resolveRange(view, range, 'selection')?.stored
  return {
    safeSelectionStart: range.start,
    safeSelectionEnd: range.end,
    markupStartIndex: stored?.start,
    markupEndIndex: stored?.end,
  }
}
function run(
  value: string,
  config: Config,
  start: number | null,
  end: number | null,
  intent: Intent
) {
  const view = project(parse(value, config), false)
  const result = edit({ config, view, selection: selection(start ?? 0, end ?? 0) }, intent)
  if (result.type === 'rejected') {
    throw new Error(result.reason)
  }
  if (result.type === 'unchanged') {
    return {
      value,
      snapshot: view.doc,
      nextSelectionStart: start,
      nextSelectionEnd: end,
      shouldRestoreSelection: false,
    }
  }
  return {
    value: result.doc.value,
    snapshot: result.doc,
    nextSelectionStart: result.selection.start,
    nextSelectionEnd: result.selection.end,
    shouldRestoreSelection: result.restoreSelection,
  }
}
const applyPasteToMentionsValue = (
  value: string,
  config: Config,
  start: number | null,
  end: number | null,
  text: string
) => run(value, config, start, end, { type: 'paste', text })
const applyCutToMentionsValue = (value: string, config: Config, start: number, end: number) =>
  run(value, config, start, end, { type: 'cut' })
const applyInsertTextToMentionsValue = (
  value: string,
  config: Config,
  start: number,
  end: number,
  text: string
) => run(value, config, start, end, { type: 'insert-text', text })
const applyInputChangeToMentionsValue = (
  value: string,
  textAfter: string,
  config: Config,
  start: number,
  end: number,
  after: number
) =>
  run(value, config, start, end, {
    type: 'input',
    textAfter,
    composing: false,
    selectionAfter: selection(after),
  })
import readConfigFromChildren from './utils/readConfigFromChildren'

const config = readConfigFromChildren([<Mention key="mention" trigger="@" data={[]} />])

describe('MentionsInputEditing', () => {
  it('maps plain-text selections back to markup indices', () => {
    const range = getMarkupSelectionRange('Hello @[Walter White](user:walter)', config, 6, 18)

    expect(range.safeSelectionStart).toBe(6)
    expect(range.safeSelectionEnd).toBe(18)
    expect(range.markupStartIndex).toBe(6)
    expect(range.markupEndIndex).toBe('Hello @[Walter White](user:walter)'.length)
  })

  it('derives the next snapshot when pasting mention markup', () => {
    const result = applyPasteToMentionsValue('', config, 0, 0, '@[Walter White](user:walter)')

    expect(result.value).toBe('@[Walter White](user:walter)')
    expect(result.snapshot.plainText).toBe('Walter White')
    expect(result.snapshot.occurrences[0]?.id).toBe('user:walter')
    expect(result.nextSelectionStart).toBe('Walter White'.length)
  })

  it('derives the next snapshot when inserting text', () => {
    const result = applyInsertTextToMentionsValue(
      'Hello ',
      config,
      6,
      6,
      '@[Walter White](user:walter)'
    )

    expect(result.value).toBe('Hello @[Walter White](user:walter)')
    expect(result.snapshot.plainText).toBe('Hello Walter White')
    expect(result.nextSelectionStart).toBe('Hello Walter White'.length)
  })

  it('puts the caret after inserted text as the new value reads it', () => {
    // Reads a mention only at the start of a value: the inserted text alone is one, and
    // between X and Y it is text.
    const atStart: MentionSerializer = {
      insert: createMarkupSerializer('@[__display__]\r\n(__id__)').insert,
      findAll: (value) => {
        const match = /^@\[([^\]]+)\]\r\n\(([^)]+)\)/.exec(value)
        return match === null
          ? []
          : [{ markup: match[0], index: 0, id: match[2], display: match[1] }]
      },
    }
    const startConfig = readConfigFromChildren([
      <Mention
        definition={{ kind: '@', serializer: atStart }}
        key="mention"
        trigger="@"
        data={[]}
      />,
    ])

    const result = applyInsertTextToMentionsValue('XY', startConfig, 1, 1, '@[Ada]\r\n(ada)')

    expect(result.value).toBe('X@[Ada]\r\n(ada)Y')
    expect(result.snapshot.plainText).toBe('X@[Ada]\r\n(ada)Y')
    expect(result.nextSelectionStart).toBe('X@[Ada]\n(ada)'.length)
    // An empty value has no text to find the caret in: it is at the start.
    expect(applyInsertTextToMentionsValue('', config, 0, 0, '').nextSelectionStart).toBe(0)
  })

  it('normalizes only the pasted payload when converting CRLF to LF', () => {
    const value = 'Keep\r\nline'
    const result = applyPasteToMentionsValue(
      value,
      config,
      value.length - 1,
      value.length - 1,
      '\r\nnext'
    )

    expect(result.value).toBe('Keep\r\nline\nnext')
    expect(result.snapshot.plainText).toBe('Keep\r\nline\nnext')
    expect(result.nextSelectionStart).toBe('Keep\nline\nnext'.length)
  })

  it('normalizes lone carriage returns in inserted text', () => {
    const result = applyInsertTextToMentionsValue('Hello', config, 5, 5, '\rthere')

    expect(result.value).toBe('Hello\nthere')
    expect(result.snapshot.plainText).toBe('Hello\nthere')
    expect(result.nextSelectionStart).toBe('Hello\nthere'.length)
  })

  it.each([
    ['a template', '@[__display__]\r\n(__id__)', { id: 'ada', display: 'Ada' }],
    ['an id', '@[__display__](__id__)', { id: 'team\r\n1', display: 'Team' }],
  ])('keeps the line breaks %s holds in pasted markup', (_name, markup, mention) => {
    const crlfConfig = readConfigFromChildren([
      <Mention
        definition={{ kind: '@', serializer: createMarkupSerializer(markup) }}
        key="mention"
        trigger="@"
        data={[]}
      />,
    ])
    const mentionMarkup = crlfConfig[0].serializer.insert(mention).markup
    const result = applyPasteToMentionsValue('', crlfConfig, 0, 0, `\r\n${mentionMarkup}\r\n`)

    expect(result.value).toBe(`\n${mentionMarkup}\n`)
    expect(result.snapshot.occurrences).toMatchObject([mention])
    expect(result.nextSelectionStart).toBe(`\n${mention.display}\n`.length)
  })

  it('cuts mention markup while restoring the caret to the selection start', () => {
    const result = applyCutToMentionsValue('Hello @[Walter White](user:walter)', config, 6, 18)

    expect(result.value).toBe('Hello ')
    expect(result.snapshot.plainText).toBe('Hello ')
    expect(result.nextSelectionStart).toBe(6)
  })

  it('falls back to zero when selection bounds are null', () => {
    const range = getMarkupSelectionRange('Hello @[Walter White](user:walter)', config, null, null)

    expect(range.safeSelectionStart).toBe(0)
    expect(range.safeSelectionEnd).toBe(0)
    expect(range.markupStartIndex).toBe(0)
    expect(range.markupEndIndex).toBe(0)
  })

  it('uses the safe selection start when pasting without a tracked mention boundary', () => {
    const result = applyPasteToMentionsValue('Hello', config, null, null, ' friend')

    expect(result.value).toBe(' friendHello')
    expect(result.nextSelectionStart).toBe(' friend'.length)
  })

  it('restores the caret to the start of a mention when typing inside one', () => {
    const value = 'Hello @[Walter White](user:walter)'
    const plainTextValue = 'Hello W!'
    const result = applyInputChangeToMentionsValue(
      value,
      plainTextValue,
      config,
      7,
      7,
      plainTextValue.length
    )

    expect(result.shouldRestoreSelection).toBe(true)
    expect(result.nextSelectionStart).toBe(7)
    expect(result.nextSelectionEnd).toBe(7)
  })

  it('puts the caret after a line break typed in a mention that follows a lone \\r', () => {
    // The lone \r gets a \n of its own, so two line breaks take the mention's place.
    const result = applyInputChangeToMentionsValue(
      'A\r@[Bob](bob) suffix',
      'A\nB\nob suffix',
      config,
      3,
      3,
      4
    )

    expect(result.value).toBe('A\r\n\n suffix')
    expect(result.shouldRestoreSelection).toBe(true)
    expect(result.nextSelectionStart).toBe('A\n\n'.length)
  })

  it('puts the caret after a character an IME replaces in a mention with the caret where it was', () => {
    // A same-length change at a collapsed caret replaces the character before it.
    const result = applyInputChangeToMentionsValue(
      '@[Ada](ada)@[Bob](bob)Z',
      'Ada\u1E02obZ',
      config,
      4,
      4,
      4
    )

    expect(result.value).toBe('@[Ada](ada)\u1E02Z')
    expect(result.shouldRestoreSelection).toBe(true)
    expect(result.nextSelectionStart).toBe('Ada\u1E02'.length)
  })

  it('puts the caret after a mention that typed text completes', () => {
    const result = applyInputChangeToMentionsValue(
      'x @[Ada](ada',
      'x @[Ada](ada)',
      config,
      'x @[Ada](ada'.length,
      'x @[Ada](ada'.length,
      'x @[Ada](ada)'.length
    )

    expect(result.value).toBe('x @[Ada](ada)')
    expect(result.shouldRestoreSelection).toBe(true)
    expect(result.nextSelectionStart).toBe('x Ada'.length)
  })

  it('puts the caret after text typed over a selection that ends in a mention', () => {
    const result = applyInputChangeToMentionsValue('ab@[Cd](cd)', 'aZd', config, 1, 3, 2)

    expect(result.value).toBe('aZ')
    expect(result.shouldRestoreSelection).toBe(true)
    expect(result.nextSelectionStart).toBe(2)
  })

  it('keeps the updated caret when there is no tracked mention range to restore', () => {
    const value = 'Hello @[Walter White](user:walter)'
    const plainTextValue = 'Hello Walter White!'
    const result = applyInputChangeToMentionsValue(
      value,
      plainTextValue,
      config,
      plainTextValue.length - 1,
      plainTextValue.length - 1,
      plainTextValue.length
    )

    expect(result.shouldRestoreSelection).toBe(false)
    expect(result.nextSelectionStart).toBe(plainTextValue.length)
    expect(result.nextSelectionEnd).toBe(plainTextValue.length)
  })

  it.each([
    {
      name: 'before a mention start',
      value: 'Hi @[Walter White](user:walter)!',
      plainTextValue: 'Hi \u65B0Walter White!',
      selectionStartBefore: 'Hi '.length,
      selectionEndBefore: 'Hi '.length,
      selectionEndAfter: 'Hi \u65B0'.length,
      expectedValue: 'Hi \u65B0@[Walter White](user:walter)!',
      expectedPlainText: 'Hi \u65B0Walter White!',
      expectedSelection: 'Hi \u65B0'.length,
      shouldRestoreSelection: false,
      expectedMentionCount: 1,
    },
    {
      name: 'after a mention end',
      value: 'Hi @[Walter White](user:walter)!',
      plainTextValue: 'Hi Walter White\u65B0!',
      selectionStartBefore: 'Hi Walter White'.length,
      selectionEndBefore: 'Hi Walter White'.length,
      selectionEndAfter: 'Hi Walter White\u65B0'.length,
      expectedValue: 'Hi @[Walter White](user:walter)\u65B0!',
      expectedPlainText: 'Hi Walter White\u65B0!',
      expectedSelection: 'Hi Walter White\u65B0'.length,
      shouldRestoreSelection: false,
      expectedMentionCount: 1,
    },
    {
      name: 'inside mention display text',
      value: 'Hi @[Walter White](user:walter)!',
      plainTextValue: 'Hi Wa\u65B0lter White!',
      selectionStartBefore: 'Hi Wa'.length,
      selectionEndBefore: 'Hi Wa'.length,
      selectionEndAfter: 'Hi Wa\u65B0'.length,
      expectedValue: 'Hi \u65B0!',
      expectedPlainText: 'Hi \u65B0!',
      expectedSelection: 'Hi \u65B0'.length,
      shouldRestoreSelection: true,
      expectedMentionCount: 0,
    },
    {
      name: 'near an existing mention with decomposed text',
      value: 'Hi @[Walter White](user:walter) cafe',
      plainTextValue: 'Hi Walter White cafe\u0301',
      selectionStartBefore: 'Hi Walter White cafe'.length,
      selectionEndBefore: 'Hi Walter White cafe'.length,
      selectionEndAfter: 'Hi Walter White cafe\u0301'.length,
      expectedValue: 'Hi @[Walter White](user:walter) cafe\u0301',
      expectedPlainText: 'Hi Walter White cafe\u0301',
      expectedSelection: 'Hi Walter White cafe\u0301'.length,
      shouldRestoreSelection: false,
      expectedMentionCount: 1,
    },
  ])(
    'applies composition input at mention boundaries: $name',
    ({
      value,
      plainTextValue,
      selectionStartBefore,
      selectionEndBefore,
      selectionEndAfter,
      expectedValue,
      expectedPlainText,
      expectedSelection,
      shouldRestoreSelection,
      expectedMentionCount,
    }) => {
      const result = applyInputChangeToMentionsValue(
        value,
        plainTextValue,
        config,
        selectionStartBefore,
        selectionEndBefore,
        selectionEndAfter
      )

      expect(result.value).toBe(expectedValue)
      expect(result.snapshot.plainText).toBe(expectedPlainText)
      expect(result.snapshot.occurrences).toHaveLength(expectedMentionCount)
      expect(result.shouldRestoreSelection).toBe(shouldRestoreSelection)
      expect(result.nextSelectionStart).toBe(expectedSelection)
      expect(result.nextSelectionEnd).toBe(expectedSelection)
    }
  )
})

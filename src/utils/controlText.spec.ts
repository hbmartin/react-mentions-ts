import { edit, selection } from '../engine/edits'
import { parse, project } from '../engine/document'
import {
  holdsHiddenLineBreaks,
  isSingleLineControl,
  toControlOffset,
  toControlParts,
  toControlText,
  toTextOffset,
  toTextRange,
} from './controlText'

describe('controlText', () => {
  it('tells a single-line input from a textarea, also in another window', () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    try {
      const input = (frame.contentDocument as Document).createElement('input')
      expect(input).not.toBeInstanceOf(HTMLInputElement)
      expect(isSingleLineControl(input)).toBe(true)
      expect(isSingleLineControl(document.createElement('textarea'))).toBe(false)
      expect(isSingleLineControl(null)).toBe(false)
    } finally {
      frame.remove()
    }
  })

  it('holds text as the control does', () => {
    expect(toControlText('a\r\nb\rc\nd', false)).toBe('a\nb\nc\nd')
    expect(toControlText('a\r\nb\rc\nd', true)).toBe('abcd')
    expect(holdsHiddenLineBreaks('a\nb', false)).toBe(false)
    expect(holdsHiddenLineBreaks('a\nb', true)).toBe(true)
    expect(holdsHiddenLineBreaks('a\rb', false)).toBe(true)
  })

  it('leaves offsets alone when the control holds the text as it is', () => {
    expect(toControlOffset('a\nb', 2, false)).toBe(2)
    expect(toTextOffset('a\nb', 2, false)).toBe(2)
    // Even past the end, as callers already handle.
    expect(toTextOffset('ab', 5, true)).toBe(5)
  })

  it.each([
    // [text, singleLine, text offsets, their control offsets]
    ['Ada\r\nX', false, [0, 3, 4, 5, 6], [0, 3, 4, 4, 5]],
    ['Ada\rX', false, [3, 4, 5], [3, 4, 5]],
    ['Ada\r\nX', true, [3, 4, 5, 6], [3, 3, 3, 4]],
    ['a\nb', true, [1, 2, 3], [1, 1, 2]],
  ] as const)('counts offsets in %j as the control does', (text, singleLine, offsets, expected) => {
    expect(offsets.map((offset) => toControlOffset(text, offset, singleLine))).toEqual(expected)
  })

  it('reads a textarea offset in one place, never between \\r and \\n', () => {
    const text = 'Ada\r\nX'
    expect([0, 3, 4, 5].map((offset) => toTextOffset(text, offset, false))).toEqual([0, 3, 5, 6])
    expect(toTextOffset(text, 4, false, 'before')).toBe(5)
    expect(toTextOffset(text, 9, false)).toBe(text.length)
  })

  it('reads an input offset before or after the line breaks it dropped there', () => {
    const text = '\nfoo\r\nbar'
    expect(toTextOffset(text, 0, true)).toBe(1)
    expect(toTextOffset(text, 0, true, 'before')).toBe(0)
    expect(toTextOffset(text, 3, true)).toBe(6)
    expect(toTextOffset(text, 3, true, 'before')).toBe(4)
    expect(toTextOffset(text, 4, true, 'before')).toBe(7)
  })

  it('keeps line breaks at the end of a range outside it, and a caret after them', () => {
    expect(toTextRange('foo\nbar', 3, 3, true)).toEqual([4, 4])
    expect(toTextRange('foo\nbar', 2, 3, true)).toEqual([2, 3])
    expect(toTextRange('foo\nbar', null, null, true)).toEqual([null, null])
  })

  it('holds consecutive parts of one text as the control does', () => {
    const parts = ['Ada\r', '\nB\r', 'C\n']
    expect(toControlParts(parts, false)).toEqual(['Ada\n', 'B\n', 'C\n'])
    expect(toControlParts(parts, true)).toEqual(['Ada', 'B', 'C'])
    expect(toControlParts(['A', 'B\n'], false)).toEqual(['A', 'B\n'])
  })

  describe('atomic ranges', () => {
    // `\nAda` is a mention a displayTransform starts with a line break, then plain text.
    const leading = [[0, 4]] as const

    it('lands a caret at the start of one the dropped line breaks begin', () => {
      expect(toTextOffset('\nAda B', 0, true)).toBe(1)
      expect(toTextOffset('\nAda B', 0, true, 'after', leading)).toBe(0)
      expect(toTextRange('\nAda B', 0, 0, true, leading)).toEqual([0, 0])
    })

    it('takes in one whole a range over what it shows', () => {
      expect(toTextRange('\nAda B', 0, 3, true, leading)).toEqual([0, 4])
      expect(toTextRange('Ada\nB', 0, 3, true, leading)).toEqual([0, 4])
    })

    it('keeps a caret after the dropped line breaks that end one', () => {
      expect(toTextOffset('Ada\nB', 3, true, 'after', leading)).toBe(4)
    })

    it('stays inside one where none of its ends shows', () => {
      expect(toTextOffset('A\nda', 1, true, 'after', leading)).toBe(2)
      expect(toTextOffset('A\nda', 1, true, 'before', leading)).toBe(1)
    })

    it('reads a textarea offset in its one place', () => {
      expect(toTextOffset('\r\nAda', 1, false, 'after', leading)).toBe(2)
    })
  })

  describe('native splices', () => {
    const change = (
      text: string,
      controlValue: string,
      [selectionStartBefore, selectionEndBefore, selectionEndAfter]: readonly [
        number,
        number,
        number,
      ],
      singleLine = false
    ) => {
      const view = project(parse(text, []), singleLine)
      const result = edit(
        { view, config: [], selection: selection(selectionStartBefore, selectionEndBefore) },
        {
          type: 'input',
          textAfter: controlValue,
          selectionAfter: selection(selectionEndAfter),
          composing: false,
        }
      )
      if (result.type === 'rejected') {
        throw new Error(result.reason)
      }
      return result.type === 'unchanged'
        ? { plainTextValue: text }
        : {
            plainTextValue: result.doc.value,
            selectionStartBefore: result.splice.replaced.start,
            selectionEndBefore: result.splice.replaced.end,
            selectionEndAfter: result.splice.inserted.end,
          }
    }

    it('types after a line break the control holds as one character', () => {
      expect(change('Ada\r\nX', 'Ada\n!X', [4, 4, 5])).toEqual({
        plainTextValue: 'Ada\r\n!X',
        selectionStartBefore: 5,
        selectionEndBefore: 5,
        selectionEndAfter: 6,
      })
    })

    it('types far after such a line break', () => {
      const text = 'Ada\r\nhello Bob world'
      expect(change(text, 'Ada\nhello Bob world!', [19, 19, 20]).plainTextValue).toBe(`${text}!`)
    })

    it('deletes the whole \\r\\n when the control deletes its line break', () => {
      expect(change('Ada\r\nX', 'AdaX', [4, 4, 3])).toEqual({
        plainTextValue: 'AdaX',
        selectionStartBefore: 3,
        selectionEndBefore: 5,
        selectionEndAfter: 3,
      })
    })

    it('replaces a selection', () => {
      expect(change('ab\r\ncd', 'ab\nZ', [3, 5, 4]).plainTextValue).toBe('ab\r\nZ')
    })

    it('puts a line break typed before a \\r\\n before it', () => {
      expect(change('x\r\ny', 'x\n\ny', [1, 1, 2]).plainTextValue).toBe('x\n\r\ny')
      expect(change('x\r\ny', 'x\n\ny', [2, 2, 3]).plainTextValue).toBe('x\r\n\ny')
    })

    it('keeps the line breaks an input dropped next to a deleted character', () => {
      expect(change('foo\nbar', 'fobar', [3, 3, 2], true).plainTextValue).toBe('fo\nbar')
      expect(change('foo\nbar', 'fooar', [4, 4, 3], true).plainTextValue).toBe('foo\nar')
    })

    it('keeps a line break typed after a lone \\r apart from it', () => {
      const typed = change('A\rB', 'A\n\nB', [2, 2, 3])
      expect(typed).toEqual({
        plainTextValue: 'A\r\n\nB',
        selectionStartBefore: 2,
        selectionEndBefore: 2,
        selectionEndAfter: 4,
      })
      expect(toControlText(typed.plainTextValue, false)).toBe('A\n\nB')
      expect(toControlOffset(typed.plainTextValue, typed.selectionEndAfter, false)).toBe(3)
      // Before the lone \r, the two never meet.
      expect(change('A\rB', 'A\n\nB', [1, 1, 2]).plainTextValue).toBe('A\n\rB')
    })

    it('keeps a lone \\r and the \\n a deletion brings next to it apart', () => {
      const deleted = change('A\rX\nB', 'A\n\nB', [3, 3, 2])
      expect(deleted.plainTextValue).toBe('A\r\n\nB')
      expect(toControlOffset(deleted.plainTextValue, deleted.selectionEndAfter, false)).toBe(2)
      // An input shows neither, and keeps both.
      expect(change('A\rX\nB', 'AB', [2, 2, 1], true).plainTextValue).toBe('A\r\nB')
    })

    it('changes nothing when the control reports no change', () => {
      expect(change('Ada\r\nX', 'Ada\nX', [4, 4, 4]).plainTextValue).toBe('Ada\r\nX')
    })
  })
})

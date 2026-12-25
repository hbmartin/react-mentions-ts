import { edit, selection } from '../engine/edits'
import { parse, project } from '../engine/document'
import { holdsHiddenLineBreaks, isSingleLineControl, toControlText } from './controlText'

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
      // Before the lone \r, the two never meet.
      expect(change('A\rB', 'A\n\nB', [1, 1, 2]).plainTextValue).toBe('A\n\rB')
    })

    it('keeps a lone \\r and the \\n a deletion brings next to it apart', () => {
      const deleted = change('A\rX\nB', 'A\n\nB', [3, 3, 2])
      expect(deleted.plainTextValue).toBe('A\r\n\nB')
      // An input shows neither, and keeps both.
      expect(change('A\rX\nB', 'AB', [2, 2, 1], true).plainTextValue).toBe('A\r\nB')
    })

    it('changes nothing when the control reports no change', () => {
      expect(change('Ada\r\nX', 'Ada\nX', [4, 4, 4]).plainTextValue).toBe('Ada\r\nX')
    })
  })
})

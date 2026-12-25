import * as fc from 'fast-check'
import { ASCII_PUNCTUATION } from './text'

export const ID = '__id__'
export const DISPLAY = '__display__'

/** Templates people write, as in the README, the demo and the existing specs. */
export const KNOWN_TEMPLATES = [
  '@[__display__](__id__)',
  '@[__display__](user:__id__)',
  '@[__display__](email:__id__)',
  '#[__display__](__id__)',
  '{{__id__}}',
  '<@__id__>',
  ':__id__',
  '#__id__',
  '@__display__ (__id__)',
  '[[__display__|__id__]]',
  '@[__display__](__id__)|1',
]

export interface MarkupTemplate {
  readonly markup: string
  readonly hasDisplay: boolean
  /** The character right after `__display__`, or '' when it ends the template. */
  readonly displayTerminator: string
  /** The character right after `__id__`, or '' when it ends the template. */
  readonly idTerminator: string
}

export const describeTemplate = (markup: string): MarkupTemplate => {
  const displayIndex = markup.indexOf(DISPLAY)
  const idIndex = markup.indexOf(ID)
  return {
    markup,
    hasDisplay: displayIndex !== -1,
    displayTerminator: displayIndex === -1 ? '' : markup.charAt(displayIndex + DISPLAY.length),
    idTerminator: markup.charAt(idIndex + ID.length),
  }
}

// Characters a template's literal parts are made of. Underscore is left out so a
// literal part can never run into a placeholder and change where it ends.
const LITERAL_CHARS = [...ASCII_PUNCTUATION.filter((char) => char !== '_'), 'u', 's', 'r', ' ']

const literal = (minLength: number, maxLength: number): fc.Arbitrary<string> =>
  fc
    .array(fc.constantFrom(...LITERAL_CHARS), { minLength, maxLength })
    .map((chars) => chars.join(''))

/**
 * A markup template: a non-empty prefix, then `__display__` and `__id__` in
 * either order (or `__id__` alone) separated by a non-empty literal, then a
 * suffix that may be empty, so a placeholder may end the template.
 */
export const generatedTemplate: fc.Arbitrary<MarkupTemplate> = fc
  .record({
    prefix: literal(1, 3),
    separator: literal(1, 3),
    suffix: literal(0, 3),
    layout: fc.constantFrom('display-id', 'id-display', 'id-only'),
  })
  .map(({ prefix, separator, suffix, layout }) => {
    switch (layout) {
      case 'display-id': {
        return `${prefix}${DISPLAY}${separator}${ID}${suffix}`
      }
      case 'id-display': {
        return `${prefix}${ID}${separator}${DISPLAY}${suffix}`
      }
      default: {
        return `${prefix}${ID}${suffix}`
      }
    }
  })
  .map(describeTemplate)

export const anyTemplate: fc.Arbitrary<MarkupTemplate> = fc.oneof(
  fc.constantFrom(...KNOWN_TEMPLATES).map(describeTemplate),
  generatedTemplate
)

/** The characters that appear in a template outside its placeholders. */
export const templateLiteralChars = (markup: string): Set<string> =>
  new Set([...markup.replaceAll(DISPLAY, '').replaceAll(ID, '')])

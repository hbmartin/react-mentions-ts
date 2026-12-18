/**
 * Whether a mention is stored as exactly the text that is shown, as with plain-text storage
 * (`@alice`). Such a mention is edited as ordinary text: the caret and edits may fall inside
 * it, and a suggestion query may read through it.
 */
const isStoredAsShown = (markup: string, display: string): boolean => markup === display

export default isStoredAsShown

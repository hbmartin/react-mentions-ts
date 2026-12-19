import PLACEHOLDERS from './placeholders'

const makeMentionsMarkup = (markup: string, id: string | number, display: string): string => {
  return markup.replaceAll(/__id__|__display__/gu, (field) =>
    field === PLACEHOLDERS.id ? String(id) : display
  )
}

export default makeMentionsMarkup

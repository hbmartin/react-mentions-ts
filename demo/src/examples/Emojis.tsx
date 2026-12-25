import React, { useState } from 'react'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

import {
  createMarkupSerializer,
  Mention,
  MentionsInput,
  type MentionDefinition,
} from 'react-mentions-ts'
import type { MentionDataItem } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import {
  mentionPillClass,
  extendClassNames,
  multilineMentionsClassNames,
} from './mentionsClassNames'
import emojisData from './emojis.json'

const personSerializer = createMarkupSerializer('@[__display__](__id__)')
const emojiSerializer = createMarkupSerializer(':[__display__](__id__)')

const neverMatchingRegex = /($a)/

type EmojiEntry = {
  emoji: string
  name: string
}

const emojiClassNames = extendClassNames(multilineMentionsClassNames, {
  suggestionItem: 'flex items-center gap-3 px-4 py-2.5 text-sm text-slate-100',
  suggestionItemFocused: 'bg-emerald-500/20 text-emerald-800',
  suggestionDisplay: 'flex items-center gap-3',
  suggestionHighlight: 'font-semibold text-emerald-800',
})

const personDefinition: MentionDefinition = {
  kind: '@',
  serializer: personSerializer,
  displayTransform: (username) => `@${username}`,
}

const emojiDefinition: MentionDefinition = {
  kind: ':',
  serializer: emojiSerializer,
  displayTransform: (id) => String(id),
}

export default function Emojis({ data }: { data: MentionDataItem[] }) {
  const [emojis] = useState<EmojiEntry[]>(emojisData.emojis as EmojiEntry[])
  const [value, setValue] = useState('')

  const queryEmojis = (query: string) => {
    const lower = query.toLowerCase()
    return Promise.resolve(
      emojis
        .filter((emoji) => emoji.name.includes(lower))
        .slice(0, 10)
        .map(({ emoji, name }) => ({ id: emoji, display: `${emoji} ${name}` }))
    )
  }

  return (
    <ExampleCard
      title="Emoji support"
      description="Mix people mentions with emoji search powered by JSON data."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={({ value }) => setValue(value)}
        className="mentions"
        classNames={emojiClassNames}
        placeholder={"Press ':' for emojis, mention people using '@'"}
      >
        <Mention
          definition={personDefinition}
          trigger="@"
          data={data}
          className={mentionPillClass}
          appendSpaceOnAdd
        />
        <Mention
          definition={emojiDefinition}
          trigger=":"
          data={queryEmojis}
          className="bg-transparent"
          renderSuggestion={(suggestion, _search, highlightedDisplay, _index, focused) => {
            return (
              <div
                className={clsx(
                  'flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm transition',
                  focused ? 'bg-emerald-500/20 text-emerald-100' : 'text-slate-100'
                )}
              >
                <span className="text-2xl" aria-hidden="true">
                  {typeof suggestion === 'object' ? suggestion.id : suggestion}
                </span>
                <span className="truncate text-left text-sm">{highlightedDisplay}</span>
              </div>
            )
          }}
        />
      </MentionsInput>
    </ExampleCard>
  )
}

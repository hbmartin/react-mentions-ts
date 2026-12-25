import React, { useState } from 'react'

import { twMerge } from 'tailwind-merge'
import { createMarkupSerializer, Mention, MentionsInput } from 'react-mentions-ts'
import type { MentionDataItem, MentionsInputChangeEvent } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import { mentionPillClass, multilineMentionsClassNames } from './mentionsClassNames'

const personSerializer = createMarkupSerializer('@[__display__](user:__id__)')

// First capture group = full match to replace, second = query text for suggestions
const alphabeticalTrigger = /(?:^|\s)((\p{L}+))$/u

export default function AlphabetRegexTrigger({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState(
    'Type a name using only letters to see inline suggestions pop up - try walter or lydia.'
  )

  const handleMentionsChange = ({ value: nextValue }: MentionsInputChangeEvent) =>
    setValue(nextValue)

  return (
    <ExampleCard
      title="Regex trigger on letters"
      description="Provide a custom RegExp trigger that fires for any alphabetical word - no @ prefix required."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={handleMentionsChange}
        className="mentions"
        classNames={multilineMentionsClassNames}
        placeholder="Start typing a name to mention someone"
        a11ySuggestionsListLabel="Suggested matches"
      >
        <Mention
          definition={{ kind: 'mention', serializer: personSerializer }}
          trigger={alphabeticalTrigger}
          data={data}
          className={mentionPillClass}
          appendSpaceOnAdd
        />
      </MentionsInput>
    </ExampleCard>
  )
}

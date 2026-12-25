import React, { useState } from 'react'

import { twMerge } from 'tailwind-merge'
import { makeTriggerRegex, Mention, MentionsInput } from 'react-mentions-ts'
import type { MentionDataItem, MentionsInputChangeEvent } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import { mentionPillClass, singleLineMentionsClassNames } from './mentionsClassNames'
import { createMarkupSerializer } from 'react-mentions-ts'
const personSerializer = createMarkupSerializer('@[__display__](__id__)')

export default function SingleLineIgnoringAccents({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState('')
  const onMentionsChange = ({ value: nextValue }: MentionsInputChangeEvent) => setValue(nextValue)

  return (
    <ExampleCard
      title="Single line input ignoring accents"
      description="Type without worrying about diacritics — we normalise characters before matching."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        singleLine
        value={value}
        onMentionsChange={onMentionsChange}
        className="mentions"
        classNames={singleLineMentionsClassNames}
        placeholder="Mention people using '@'"
        a11ySuggestionsListLabel={'Suggested mentions'}
      >
        <Mention
          definition={{ kind: 'mention', serializer: personSerializer }}
          trigger={makeTriggerRegex('@', { ignoreAccents: true })}
          data={data}
          className={mentionPillClass}
        />
      </MentionsInput>
    </ExampleCard>
  )
}

import React, { useState } from 'react'

import { twMerge } from 'tailwind-merge'
import { createMarkupSerializer, makeTriggerRegex, Mention, MentionsInput } from 'react-mentions-ts'
import type { MentionDataItem, MentionsInputChangeEvent } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import { mentionPillClass, singleLineMentionsClassNames } from './mentionsClassNames'

const personSerializer = createMarkupSerializer('@[__display__](__id__)')

export default function AllowSpaceInQuery({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState('')

  const handleChange = ({ value: nextValue }: MentionsInputChangeEvent) => {
    setValue(nextValue)
  }

  return (
    <ExampleCard
      title="Multi-word queries"
      description="Pass a custom trigger RegExp to handle multi-word searches (e.g., `makeTriggerRegex('@', { allowSpaceInQuery: true })`)."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        singleLine
        value={value}
        onMentionsChange={handleChange}
        className="mentions"
        classNames={singleLineMentionsClassNames}
        placeholder="Try typing '@gus fr' or '@mike e'"
        a11ySuggestionsListLabel="Suggested mentions"
      >
        <Mention
          definition={{ kind: 'mention', serializer: personSerializer }}
          trigger={makeTriggerRegex('@', { allowSpaceInQuery: true })}
          data={data}
          className={mentionPillClass}
        />
      </MentionsInput>
    </ExampleCard>
  )
}

import React, { useState } from 'react'

import { twMerge } from 'tailwind-merge'
import { Mention, MentionsInput } from 'react-mentions-ts'
import type { MentionDataItem, MentionsInputChangeEvent } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'

export default function SingleLine({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState('')

  const onMentionsChange = ({ value: nextValue }: MentionsInputChangeEvent) => {
    setValue(nextValue)
  }

  return (
    <ExampleCard
      title="Single line input"
      description="Perfect for compact composer bars — arrow keys and Enter behave exactly like chat apps."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        singleLine
        value={value}
        onMentionsChange={onMentionsChange}
        className="mentions"
        placeholder="Mention people using '@'"
        a11ySuggestionsListLabel={'Suggested mentions'}
      >
        <Mention data={data} />
      </MentionsInput>
    </ExampleCard>
  )
}

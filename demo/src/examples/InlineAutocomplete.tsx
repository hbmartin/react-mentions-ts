import React, { useState } from 'react'

import { twMerge } from 'tailwind-merge'
import { Mention, MentionsInput } from 'react-mentions-ts'
import type { MentionDataItem } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import { inlineMentionsClassNames, mentionPillClass, extendClassNames } from './mentionsClassNames'
import RenderTraceBadge from './profiling/RenderTraceBadge'
import { useRenderTrace } from './profiling/useRenderTrace'
import styles from './example.module.css'

const inlineItalicClasses = extendClassNames(inlineMentionsClassNames, {
  inlineSuggestion: styles.inlineSuggestion,
  inlineSuggestionText: styles.inlineSuggestionText,
  inlineSuggestionPrefix: styles.inlineSuggestionPrefix,
  inlineSuggestionSuffix: styles.inlineSuggestionSuffix,
})

export default function InlineAutocomplete({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState('')
  const renderCount = useRenderTrace('InlineAutocomplete')

  return (
    <ExampleCard
      title="Inline autocomplete"
      description="Guide users with subtle, inline completions that respond to Tab, Enter, or → while keeping the overlay branch asleep."
      actions={<RenderTraceBadge count={renderCount} label="Card renders" />}
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={({ value: nextValue }) => setValue(nextValue)}
        className="mentions"
        classNames={inlineItalicClasses}
        suggestionsDisplay="inline"
        placeholder={'Inline hint'}
      >
        <Mention data={data} className={mentionPillClass} />
      </MentionsInput>
    </ExampleCard>
  )
}

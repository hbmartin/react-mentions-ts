import React, { useState } from 'react'
import { twMerge } from 'tailwind-merge'
import {
  createMarkupSerializer,
  Mention,
  MentionsInput,
  type MentionDefinition,
} from 'react-mentions-ts'
import type { MentionDataItem, MentionsInputChangeEvent } from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import {
  mentionPillClass,
  extendClassNames,
  multilineMentionsClassNames,
} from './mentionsClassNames'
import RenderTraceBadge from './profiling/RenderTraceBadge'
import { useRenderTrace } from './profiling/useRenderTrace'

const personSerializer = createMarkupSerializer('@[__display__](user:__id__)')

const autoResizeClasses = extendClassNames(multilineMentionsClassNames, {
  control: 'min-h-[4.5rem]',
  highlighter: 'min-h-[4.5rem]',
  input: 'min-h-[4.5rem]',
})

const personDefinition: MentionDefinition = {
  kind: '@',
  serializer: personSerializer,
  displayTransform: (id, display) => `@${display ?? id}`,
}

export default function AutoResize({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState(
    'Start typing to watch the composer grow. Try mentioning @[Walter White](user:walter)!'
  )
  const renderCount = useRenderTrace('AutoResize')

  const handleMentionsChange = ({ value: nextValue }: MentionsInputChangeEvent) =>
    setValue(nextValue)

  return (
    <ExampleCard
      title="Auto-resizing composer"
      description="Enable `autoResize` to mirror the textarea height to its scroll height after every change and keep measurement work near the composer."
      actions={<RenderTraceBadge count={renderCount} label="Card renders" />}
    >
      <MentionsInput
        mergeClassNames={twMerge}
        autoResize
        value={value}
        onMentionsChange={handleMentionsChange}
        className="mentions"
        classNames={autoResizeClasses}
        placeholder="Mention teammates with '@'"
        a11ySuggestionsListLabel="Suggested teammates"
      >
        <Mention
          definition={personDefinition}
          trigger="@"
          data={data}
          className={mentionPillClass}
        />
      </MentionsInput>
    </ExampleCard>
  )
}

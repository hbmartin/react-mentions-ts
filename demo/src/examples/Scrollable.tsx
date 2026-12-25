import React, { useState } from 'react'
import { clsx } from 'clsx'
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

const scrollableClasses = extendClassNames(multilineMentionsClassNames, {
  input: 'h-40 overflow-y-auto',
  highlighter: 'h-40 overflow-hidden',
})

const personDefinition: MentionDefinition = {
  kind: '@',
  serializer: personSerializer,
  displayTransform: (url) => `@${url}`,
}

export default function Scrollable({ data }: { data: MentionDataItem[] }) {
  const [value, setValue] = useState(
    "Hi @[John Doe](user:johndoe), \n\n\nlet's add \n\n@[John Doe](user:johndoe) to this conversation... "
  )
  const renderCount = useRenderTrace('Scrollable')
  const onMentionsChange = ({ value: nextValue }: MentionsInputChangeEvent) => setValue(nextValue)

  return (
    <ExampleCard
      title="Scrollable composer"
      description="Textarea and highlighter stay perfectly in sync, even while scrolling long drafts and recomputing overlay placement."
      actions={<RenderTraceBadge count={renderCount} label="Card renders" />}
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={onMentionsChange}
        className="mentions"
        classNames={scrollableClasses}
        placeholder="Mention people using '@'"
        a11ySuggestionsListLabel={'Suggested mentions'}
      >
        <Mention
          definition={personDefinition}
          trigger="@"
          data={data}
          renderSuggestion={(_suggestion, _search, highlightedDisplay, _index, focused) => (
            <div
              className={clsx(
                'flex items-center rounded-xl px-4 py-2.5 text-sm transition',
                focused ? 'bg-indigo-50/80 text-indigo-600' : 'text-slate-600'
              )}
            >
              {highlightedDisplay}
            </div>
          )}
          className={mentionPillClass}
        />
      </MentionsInput>
    </ExampleCard>
  )
}

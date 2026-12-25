import React, { useState } from 'react'

import { twMerge } from 'tailwind-merge'
import {
  createMarkupSerializer,
  Mention,
  MentionsInput,
  type MentionDefinition,
} from 'react-mentions-ts'
import type {
  MentionDataItem,
  MentionSearchContext,
  MentionsInputChangeEvent,
} from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import {
  mentionPillClass,
  extendClassNames,
  multilineMentionsClassNames,
} from './mentionsClassNames'
import { waitForAbortableDelay } from './waitForAbortableDelay'

const personSerializer = createMarkupSerializer('@[__display__](__id__)')

const DIRECTORY: MentionDataItem[] = [
  { id: 'ada', display: 'Ada Lovelace' },
  { id: 'grace', display: 'Grace Hopper' },
  { id: 'linus', display: 'Linus Torvalds' },
  { id: 'margaret', display: 'Margaret Hamilton' },
]

async function fetchPeople(
  query: string,
  { signal }: MentionSearchContext
): Promise<MentionDataItem[]> {
  await waitForAbortableDelay(250, signal)

  if (query.toLowerCase().includes('fail')) {
    throw new Error('Directory service is offline')
  }

  return DIRECTORY.filter((person) =>
    (person.display ?? '').toLowerCase().includes(query.toLowerCase())
  )
}

const emptyErrorClassNames = extendClassNames(multilineMentionsClassNames, {
  suggestionsStatus: 'px-0 py-0',
})

const personDefinition: MentionDefinition = {
  kind: '@',
  serializer: personSerializer,
  displayTransform: (id, display) => `@${display ?? String(id)}`,
}

export default function EmptyAndError() {
  const [value, setValue] = useState('')
  const onMentionsChange = ({ value: next }: MentionsInputChangeEvent) => {
    setValue(next)
  }

  return (
    <ExampleCard
      title="Empty and error states"
      description="Custom renderEmpty and renderError take over when a query returns no matches or the async provider rejects. Try typing '@zzz' for empty, or '@fail' for error."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={onMentionsChange}
        className="mentions"
        classNames={emptyErrorClassNames}
        placeholder="Try @ada, @zzz (empty), or @fail (error)"
        a11ySuggestionsListLabel="People suggestions"
      >
        <Mention
          definition={personDefinition}
          trigger="@"
          data={fetchPeople}
          debounceMs={150}
          className={mentionPillClass}
          renderEmpty={(query) => (
            <div className="flex items-center gap-3 px-4 py-3 text-sm text-slate-600">
              <span aria-hidden="true" className="text-lg">
                🔍
              </span>
              <div>
                <p className="font-medium text-slate-800">No matches for &ldquo;{query}&rdquo;</p>
                <p className="text-xs text-slate-500">
                  Check spelling or invite them from the team directory.
                </p>
              </div>
            </div>
          )}
          renderError={(query, error) => {
            const message = error instanceof Error ? error.message : 'Something went wrong'
            return (
              <div role="alert" className="flex items-start gap-3 px-4 py-3 text-sm text-rose-700">
                <span aria-hidden="true" className="text-lg">
                  ⚠️
                </span>
                <div>
                  <p className="font-medium">
                    Couldn&rsquo;t load suggestions for &ldquo;{query}&rdquo;
                  </p>
                  <p className="text-xs text-rose-500">{message}</p>
                </div>
              </div>
            )
          }}
        />
      </MentionsInput>
    </ExampleCard>
  )
}

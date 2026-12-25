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
  MentionSerializer,
  MentionSerializerMatch,
  MentionsInputChangeEvent,
} from 'react-mentions-ts'
import ExampleCard from './ExampleCard'
import {
  mentionPillAccentClass,
  mentionPillClass,
  multilineMentionsClassNames,
} from './mentionsClassNames'

const userSerializer = createMarkupSerializer('@[__display__](__id__)')

const TAG_PATTERN = /(?<!\S)#([A-Za-z][\w-]*)/g

const tagSerializer: MentionSerializer = {
  insert: ({ id }) => {
    const markup = `#${String(id)}`
    return { markup, mention: { start: 0, end: markup.length }, expectedId: String(id) }
  },
  findAll: (value) => {
    const matches: MentionSerializerMatch[] = []
    const regex = new RegExp(TAG_PATTERN.source, 'g')
    let match: RegExpExecArray | null
    while ((match = regex.exec(value)) !== null) {
      const [markup, tag] = match
      if (typeof tag !== 'string') {
        continue
      }
      matches.push({
        markup,
        index: match.index,
        id: tag,
        display: tag,
      })
    }
    return matches
  },
}

const users: MentionDataItem[] = [
  { id: 'ada', display: 'Ada Lovelace' },
  { id: 'grace', display: 'Grace Hopper' },
  { id: 'linus', display: 'Linus Torvalds' },
  { id: 'margaret', display: 'Margaret Hamilton' },
]

const tags: MentionDataItem[] = [
  { id: 'launch', display: 'launch' },
  { id: 'retro', display: 'retro' },
  { id: 'roadmap', display: 'roadmap' },
  { id: 'incident', display: 'incident' },
  { id: 'design-review', display: 'design-review' },
]

const userDefinition: MentionDefinition = {
  kind: '@',
  serializer: userSerializer,
  displayTransform: (_id, display) => `@${display ?? ''}`,
}

const tagDefinition: MentionDefinition = {
  kind: '#',
  serializer: tagSerializer,
  displayTransform: (id) => `#${String(id)}`,
}

export default function MultiSerializer() {
  const [value, setValue] = useState(
    'Ping @[Ada Lovelace](ada) before the #launch standup — thoughts on #roadmap?'
  )
  const onMentionsChange = ({ value: next }: MentionsInputChangeEvent) => {
    setValue(next)
  }

  return (
    <ExampleCard
      title="Mixed serializers: @users + #tags"
      description="Two Mention children emit different markup. @users use createMarkupSerializer bracketed markup, while #tags use a custom MentionSerializer that emits bare '#tag' text."
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={onMentionsChange}
        className="mentions"
        classNames={multilineMentionsClassNames}
        placeholder="Mention teammates with '@' or topics with '#'"
        a11ySuggestionsListLabel="Suggested mentions and tags"
      >
        <Mention
          definition={userDefinition}
          trigger="@"
          data={users}
          className={mentionPillClass}
        />
        <Mention
          definition={tagDefinition}
          trigger="#"
          data={tags}
          className={mentionPillAccentClass}
        />
      </MentionsInput>
      <pre className="mt-3 overflow-x-auto rounded-2xl bg-slate-900/90 p-3 text-xs leading-relaxed text-slate-100">
        {value || '(empty)'}
      </pre>
    </ExampleCard>
  )
}

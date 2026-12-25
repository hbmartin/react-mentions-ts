import React, { useRef, useState } from 'react'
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
  mentionPillAccentClass,
  extendClassNames,
  multilineMentionsClassNames,
} from './mentionsClassNames'

const personSerializer = createMarkupSerializer('{{__id__}}')

const floatingSuggestions = extendClassNames(multilineMentionsClassNames, {
  suggestions: clsx(
    multilineMentionsClassNames.suggestions,
    'absolute bottom-0 left-0 right-0 mt-0 w-full shadow-2xl'
  ),
  suggestionsList: clsx(multilineMentionsClassNames.suggestionsList, 'max-h-32'),
})

const personDefinition: MentionDefinition = {
  kind: '@',
  serializer: personSerializer,
  displayTransform: (id) => `<-- ${id} -->`,
}

export default function Advanced({
  data,
  onBlur = () => {},
}: {
  data: MentionDataItem[]
  onBlur?: () => void
}) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const [value, setValue] = useState('Hi {{johndoe}}!')
  const onMentionsChange = ({ value: nextValue }: MentionsInputChangeEvent) => setValue(nextValue)

  return (
    <ExampleCard
      title="Advanced formatting"
      description="Custom markup, programmatic focus, and flipped suggestion lists for power users."
      actions={
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-indigo-500/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-white shadow-glow transition hover:bg-indigo-500"
          onClick={() => inputRef.current?.focus()}
        >
          Focus input
        </button>
      }
    >
      <MentionsInput
        mergeClassNames={twMerge}
        value={value}
        onMentionsChange={onMentionsChange}
        onBlur={onBlur}
        className="mentions"
        classNames={floatingSuggestions}
        inputRef={inputRef}
        a11ySuggestionsListLabel={'Suggested mentions'}
      >
        <Mention definition={personDefinition} data={data} className={mentionPillAccentClass} />
      </MentionsInput>
    </ExampleCard>
  )
}

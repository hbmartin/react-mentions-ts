import { useCallback, useState } from 'react'
import type { MentionsInputChangeEvent, MentionsInputChangeHandler } from '../../../../src'

function useExampleValue(initialValue: string): [string, MentionsInputChangeHandler] {
  const [value, setValue] = useState(initialValue)

  const onMentionsChange = useCallback<MentionsInputChangeHandler>(
    ({ value: nextValue, cause }: MentionsInputChangeEvent) => {
      setValue(nextValue)
      if (cause.type === 'pick') {
        console.log('Selected', cause.mention)
      }
    },
    [setValue]
  )

  return [value, onMentionsChange]
}

export default useExampleValue

import { kindOf } from './utils/iterateMentionsMarkup'
import { generateMarkupForTrigger } from './utils/readConfigFromChildren'
import { useMemo, useRef, useLayoutEffect } from 'react'
import { prepareMentionsInputChildren } from './MentionsInputChildren'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import { deriveMentionValueSnapshot } from './MentionsInputDerived'
import type { MentionsInputProps, PreparedMentionChildConfig } from './types'

interface SnapshotCache<Extra extends Record<string, unknown>> {
  config: PreparedMentionChildConfig<Extra>[]
  snapshot: MentionValueSnapshot<Extra>
}

function sameDefinitions<Extra extends Record<string, unknown>>(
  left: readonly PreparedMentionChildConfig<Extra>[],
  right: readonly PreparedMentionChildConfig<Extra>[]
) {
  if (left.length !== right.length) {
    return false
  }
  const definitions = new Map(right.map((rule) => [kindOf(rule), rule]))
  return left.every((rule) => {
    const other = definitions.get(kindOf(rule))
    const serializer = rule.definition?.serializer ?? undefined
    return (
      other !== undefined &&
      rule.displayTransform === other.displayTransform &&
      serializer === (other.definition?.serializer ?? undefined) &&
      // Without a serializer of its own, a rule stores what its trigger does.
      (serializer !== undefined ||
        generateMarkupForTrigger(rule.trigger) === generateMarkupForTrigger(other.trigger))
    )
  })
}

export const useMentionValueSnapshot = <Extra extends Record<string, unknown>>(
  children: MentionsInputProps<Extra>['children'],
  value: string | undefined
) => {
  const snapshotCacheRef = useRef<SnapshotCache<Extra> | null>(null)
  const committed = useRef<SnapshotCache<Extra> | null>(null)
  const preparedChildren = useMemo(() => prepareMentionsInputChildren<Extra>(children), [children])
  const currentValue = value ?? ''
  const currentSnapshot = useMemo(() => {
    for (const entry of [committed.current, snapshotCacheRef.current]) {
      if (
        entry?.snapshot.value === currentValue &&
        sameDefinitions(preparedChildren.config, entry.config)
      ) {
        return entry.snapshot
      }
    }
    return deriveMentionValueSnapshot<Extra>(currentValue, preparedChildren.config)
  }, [currentValue, preparedChildren.config])

  useLayoutEffect(() => {
    snapshotCacheRef.current = null
    committed.current = {
      config: preparedChildren.config,
      snapshot: currentSnapshot,
    }
  }, [currentValue, currentSnapshot, preparedChildren.config])

  // Editing publishes this closure with the rest of its committed frame.
  const cacheSnapshot = (snapshot: MentionValueSnapshot<Extra>) => {
    snapshotCacheRef.current = { snapshot, config: preparedChildren.config }
  }

  return { preparedChildren, currentSnapshot, cacheSnapshot }
}

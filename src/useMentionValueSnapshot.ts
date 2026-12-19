import { kindOf } from './utils/iterateMentionsMarkup'
import { useMemo, useRef, useLayoutEffect } from 'react'
import { prepareMentionsInputChildren } from './MentionsInputChildren'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import { deriveMentionValueSnapshot } from './MentionsInputDerived'
import type { MentionsInputProps, PreparedMentionChildConfig } from './types'
import { useEventCallback } from './utils/useEventCallback'

interface SnapshotCache<Extra extends Record<string, unknown>> {
  value: string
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
    return (
      other !== undefined &&
      rule.displayTransform === other.displayTransform &&
      rule.definition?.serializer === other.definition?.serializer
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
    const accepted = committed.current
    if (
      accepted?.value === currentValue &&
      sameDefinitions(preparedChildren.config, accepted.config)
    ) {
      return accepted.snapshot
    }
    const cachedSnapshot = snapshotCacheRef.current

    if (
      cachedSnapshot?.value === currentValue &&
      sameDefinitions(preparedChildren.config, cachedSnapshot.config)
    ) {
      return cachedSnapshot.snapshot
    }

    return deriveMentionValueSnapshot<Extra>(currentValue, preparedChildren.config)
  }, [currentValue, preparedChildren.config])

  useLayoutEffect(() => {
    snapshotCacheRef.current = null
    committed.current = {
      value: currentValue,
      config: preparedChildren.config,
      snapshot: currentSnapshot,
    }
  }, [currentValue, currentSnapshot, preparedChildren.config])

  const cacheSnapshot = useEventCallback(
    (
      nextValue: string,
      config: ReadonlyArray<PreparedMentionChildConfig<Extra>>,
      snapshot: MentionValueSnapshot<Extra>
    ): MentionValueSnapshot<Extra> => {
      snapshotCacheRef.current = {
        value: nextValue,
        config: [...config],
        snapshot,
      }
      return snapshot
    }
  )

  const getCurrentConfig = useEventCallback(() => preparedChildren.config)

  return { preparedChildren, currentSnapshot, getCurrentConfig, cacheSnapshot }
}

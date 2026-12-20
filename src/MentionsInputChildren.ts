import React from 'react'
import { DEFAULT_MENTION_PROPS } from './MentionDefaultProps'
import type { MentionChildConfig, MentionComponentProps, PreparedMentionChildConfig } from './types'
import { isMentionElement } from './utils/isMentionElement'
import { stripStatefulRegexFlags } from './utils/regexFlags'
import readConfigFromChildren, { collectMentionElements } from './utils/readConfigFromChildren'

export interface PreparedMentionsInputChildren<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> {
  mentionChildren: React.ReactElement<MentionComponentProps<Extra>>[]
  config: PreparedMentionChildConfig<Extra>[]
}

const getTriggerIdentity = (trigger: string | RegExp | undefined): string => {
  const normalizedTrigger = trigger ?? DEFAULT_MENTION_PROPS.trigger

  return typeof normalizedTrigger === 'string'
    ? `str:${normalizedTrigger}`
    : `re:${normalizedTrigger.source}/${stripStatefulRegexFlags(normalizedTrigger.flags)}`
}

const getQueryIdentity = <Extra extends Record<string, unknown>>(
  config: PreparedMentionChildConfig<Extra>
): string => {
  const { query } = config

  return `query:${query.regex.source}/${query.regex.flags}:${query.ignoreAccents ? '1' : '0'}`
}

const getInvalidChildLabel = (child: React.ReactNode): string => {
  if (React.isValidElement(child)) {
    if (typeof child.type === 'string') {
      return child.type
    }

    return 'name' in child.type && typeof child.type.name === 'string' && child.type.name.length > 0
      ? child.type.name
      : 'unknown component'
  }

  return 'unknown component'
}

export const validateMentionChildTree = <Extra extends Record<string, unknown>>(
  children: React.ReactNode
): void => {
  React.Children.forEach(children, (child) => {
    if (
      React.isValidElement<{ children?: React.ReactNode }>(child) &&
      child.type === React.Fragment
    ) {
      validateMentionChildTree<Extra>(child.props.children)
      return
    }

    if (!isMentionElement<Extra>(child)) {
      throw new Error(
        `MentionsInput only accepts Mention components as children. Found: ${getInvalidChildLabel(child)}`
      )
    }
  })
}

const validateUniqueSerializerIds = <Extra extends Record<string, unknown>>(
  config: ReadonlyArray<MentionChildConfig<Extra>>
): void => {
  const seenSerializerIds = new Set<string>()

  for (const childConfig of config) {
    const kind = childConfig.definition?.kind ?? childConfig.serializer.id
    if (kind === '' || seenSerializerIds.has(kind)) {
      throw new Error(
        `MentionsInput does not support Mention children with duplicate serializer ids: ${childConfig.serializer.id}.`
      )
    }

    seenSerializerIds.add(kind)
  }
}

export const prepareMentionsInputChildren = <Extra extends Record<string, unknown>>(
  children: React.ReactNode
): PreparedMentionsInputChildren<Extra> => {
  validateMentionChildTree<Extra>(children)
  const mentionChildren = collectMentionElements<Extra>(children)
  const config = readConfigFromChildren<Extra>(mentionChildren)
  validateUniqueSerializerIds(config)

  return {
    mentionChildren,
    config,
  }
}

export const areMentionConfigsEqual = <Extra extends Record<string, unknown>>(
  config1: ReadonlyArray<PreparedMentionChildConfig<Extra>>,
  config2: ReadonlyArray<PreparedMentionChildConfig<Extra>>
): boolean => {
  if (config1.length !== config2.length) {
    return false
  }

  return config1.every((leftConfig, index) => {
    const rightConfig = config2[index]

    return (
      getTriggerIdentity(leftConfig.trigger) === getTriggerIdentity(rightConfig.trigger) &&
      leftConfig.definition?.kind === rightConfig.definition?.kind &&
      (leftConfig.definition === undefined
        ? leftConfig.serializer.id === rightConfig.serializer.id
        : leftConfig.serializer === rightConfig.serializer) &&
      leftConfig.displayTransform === rightConfig.displayTransform &&
      getQueryIdentity(leftConfig) === getQueryIdentity(rightConfig)
    )
  })
}

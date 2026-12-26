import React from 'react'
import type { MentionComponentProps, PreparedMentionChildConfig } from './types'
import { isMentionElement } from './utils/isMentionElement'
import readConfigFromChildren, { collectMentionElements } from './utils/readConfigFromChildren'

export interface PreparedMentionsInputChildren<
  Extra extends Record<string, unknown> = Record<string, unknown>,
> {
  mentionChildren: React.ReactElement<MentionComponentProps<Extra>>[]
  config: PreparedMentionChildConfig<Extra>[]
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

export const prepareMentionsInputChildren = <Extra extends Record<string, unknown>>(
  children: React.ReactNode
): PreparedMentionsInputChildren<Extra> => {
  validateMentionChildTree<Extra>(children)
  const mentionChildren = collectMentionElements<Extra>(children)
  const config = readConfigFromChildren<Extra>(mentionChildren)

  return {
    mentionChildren,
    config,
  }
}

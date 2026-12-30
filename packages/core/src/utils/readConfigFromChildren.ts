import createInternalRegExp from './createInternalRegExp'
import React, { Children } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type {
  MentionComponentProps,
  PreparedMentionChildConfig,
  MentionQueryConfig,
  MentionTrigger,
} from '../types'
import { DEFAULT_MENTION_PROPS } from '../MentionDefaultProps'
import createMarkupSerializer from './createMarkupSerializer'
import { isMentionElement } from './isMentionElement'
import { ignoresAccents, makeTriggerRegex } from './makeTriggerRegex'
import PLACEHOLDERS from './placeholders'
import { stripStatefulRegexFlags } from './regexFlags'

/**
 * Generates a markup template based on the trigger character.
 * This ensures each trigger has a unique markup pattern to avoid collisions
 * when multiple Mentions use different triggers.
 */
export const generateMarkupForTrigger = (trigger: string | RegExp | undefined): string => {
  // For RegExp triggers or undefined, fall back to the default markup
  if (trigger === undefined || trigger instanceof RegExp) {
    return DEFAULT_MENTION_PROPS.markup
  }

  // If the trigger string contains placeholder patterns, it's likely being misused
  // as a markup template (legacy incorrect usage). Fall back to default markup.
  if (trigger.includes(PLACEHOLDERS.id) || trigger.includes(PLACEHOLDERS.display)) {
    return DEFAULT_MENTION_PROPS.markup
  }

  // Generate trigger-specific markup by using the trigger as a prefix
  return `${trigger}[${PLACEHOLDERS.display}](${PLACEHOLDERS.id})`
}

const isReactFragment = (child: unknown): child is ReactElement<{ children?: ReactNode }> =>
  React.isValidElement(child) && child.type === React.Fragment

export const createMentionQueryConfig = (trigger: MentionTrigger): MentionQueryConfig => {
  const source = typeof trigger === 'string' ? makeTriggerRegex(trigger) : trigger
  const regex = createInternalRegExp(
    source.source,
    `${stripStatefulRegexFlags(source.flags).replace('d', '')}d`
  )
  return {
    regex,
    ignoreAccents: ignoresAccents(source),
  }
}

export const collectMentionElements = <Extra extends Record<string, unknown>>(
  children: ReactNode
): ReactElement<MentionComponentProps<Extra>>[] =>
  Children.toArray(children).flatMap((child) => {
    if (isReactFragment(child)) {
      return collectMentionElements<Extra>(child.props.children)
    }

    if (isMentionElement<Extra>(child)) {
      return [child]
    }

    return []
  })

const readConfigFromChildren = <Extra extends Record<string, unknown> = Record<string, unknown>>(
  mentionChildren: ReadonlyArray<ReactElement<MentionComponentProps<Extra>>>
): PreparedMentionChildConfig<Extra>[] => {
  const seen = new Set<string>()
  // The formats taken from triggers, each with the kind that stores it.
  const derived = new Map<string, string>()
  return mentionChildren.map(({ props }) => {
    const trigger = props.trigger ?? DEFAULT_MENTION_PROPS.trigger
    const definition = props.definition
    if (definition?.kind === undefined && typeof trigger !== 'string') {
      throw new TypeError('RegExp triggers require a Mention definition with a kind')
    }
    const kind = definition?.kind ?? String(trigger)
    if (kind.trim().length === 0 || seen.has(kind)) {
      throw new TypeError('Expected distinct nonempty mention kinds')
    }
    seen.add(kind)
    const displayTransform = definition?.displayTransform ?? DEFAULT_MENTION_PROPS.displayTransform
    let serializer = definition?.serializer
    if (!serializer) {
      // Two mentions stored alike read back as one kind, and picks of the other are refused.
      const template = generateMarkupForTrigger(trigger)
      const other = derived.get(template)
      if (other !== undefined) {
        throw new TypeError(
          `Mentions ${JSON.stringify(other)} and ${JSON.stringify(kind)} have no serializer and would be stored alike: give one a definition with a serializer`
        )
      }
      derived.set(template, kind)
      serializer = createMarkupSerializer(template)
    }
    return {
      ...DEFAULT_MENTION_PROPS,
      ...props,
      trigger,
      displayTransform,
      query: createMentionQueryConfig(trigger),
      serializer,
    } satisfies PreparedMentionChildConfig<Extra>
  })
}

export default readConfigFromChildren

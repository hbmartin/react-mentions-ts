import * as fc from 'fast-check'
import {
  KNOWN_BUGS,
  REPLACEMENT_PATTERN_CHARS,
  avoids,
  containsPlaceholder,
  endsWithPlaceholder,
} from '../knownBugs'
import { anyConfig, childrenConfig } from './config'
import type { ConfigCase } from './config'
import { valueModel } from './value'
import type { MentionContentOptions, ValueModel } from './value'

// The default domain for properties over whole values: every config and value
// the generators can build, minus the input classes of known bugs that are
// still active (see knownBugs.ts).

const hitsKnownSerializerBug = (configCase: ConfigCase): boolean =>
  avoids(KNOWN_BUGS.trailingPlaceholder) &&
  configCase.templates.some(({ markup }) => endsWithPlaceholder(markup))

export const domainConfig: fc.Arbitrary<ConfigCase> = anyConfig.filter(
  (configCase) => !hitsKnownSerializerBug(configCase)
)

export const domainChildrenConfig: fc.Arbitrary<ConfigCase> = childrenConfig

export const domainContentOptions = (): MentionContentOptions => ({
  avoid: new Set(avoids(KNOWN_BUGS.replacementPatterns) ? REPLACEMENT_PATTERN_CHARS : []),
})

const hitsPlaceholderBug = (model: ValueModel): boolean =>
  avoids(KNOWN_BUGS.placeholderInId) &&
  model.segments.some((segment) => segment.kind === 'mention' && containsPlaceholder(segment.id))

export const domainValueModel = (
  configs: fc.Arbitrary<ConfigCase> = domainConfig,
  options: { maxSegments?: number } = {}
): fc.Arbitrary<ValueModel> =>
  configs
    .chain((configCase) => valueModel(configCase, { ...domainContentOptions(), ...options }))
    .filter((model) => !hitsPlaceholderBug(model))

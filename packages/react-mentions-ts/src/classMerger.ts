import { createContext } from 'react'

/**
 * A class merger: combines a slot's default classes with the classes an app passes, given
 * in that order. `twMerge` from tailwind-merge fits as it is.
 */
export type ClassMerger = (...classNames: Array<string | undefined>) => string

/** The default class merger: joins the classes in order and resolves no conflicts. */
export const joinClassNames: ClassMerger = (...classNames) =>
  classNames.filter((name): name is string => typeof name === 'string' && name.length > 0).join(' ')

/** Carries a `MentionsInput`'s class merger to the mentions it renders. */
export const ClassMergerContext = createContext<ClassMerger>(joinClassNames)

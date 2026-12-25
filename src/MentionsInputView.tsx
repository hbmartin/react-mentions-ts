import type React from 'react'
import type { CSSProperties } from 'react'
import { controlStructuralStyle } from './structuralStyles'

export interface MentionsInputViewProps {
  readonly rootRef: (element: HTMLDivElement | null) => void
  readonly rootClassName?: string
  readonly style?: CSSProperties
  readonly singleLine: boolean
  readonly controlClassName?: string
  readonly highlighter: React.ReactNode
  readonly input: React.ReactNode
  readonly inlineSuggestion: React.ReactNode
  readonly inlineSuggestionLiveRegion: React.ReactNode
  readonly suggestionsOverlay: React.ReactNode
  readonly measurementBridge: React.ReactNode
  readonly hiddenFormInput?: React.ReactNode
}

const MentionsInputView = ({
  rootRef,
  rootClassName,
  style,
  singleLine,
  controlClassName,
  highlighter,
  input,
  inlineSuggestion,
  inlineSuggestionLiveRegion,
  suggestionsOverlay,
  measurementBridge,
  hiddenFormInput,
}: MentionsInputViewProps) => (
  <div
    ref={rootRef}
    className={rootClassName}
    style={style}
    data-slot="root"
    data-single-line={singleLine ? 'true' : undefined}
    data-multi-line={singleLine ? undefined : 'true'}
  >
    <div className={controlClassName} style={controlStructuralStyle} data-slot="control">
      {highlighter}
      {input}
      {inlineSuggestion}
      {inlineSuggestionLiveRegion}
    </div>
    {suggestionsOverlay}
    {measurementBridge}
    {hiddenFormInput}
  </div>
)

export default MentionsInputView

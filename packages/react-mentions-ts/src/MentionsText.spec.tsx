import { render } from '@testing-library/react'
import { twMerge } from 'tailwind-merge'
import { MentionsText } from './index'

const value = 'Hi @[Walter White](walter),\nmeet @[Jesse](jesse)!'

describe('MentionsText with its default class', () => {
  it('keeps line breaks by default', () => {
    const { container } = render(<MentionsText value={value} />)

    expect(container.firstElementChild?.className).toBe('whitespace-pre-wrap')
    expect(container.querySelectorAll('strong[data-mention-id]')).toHaveLength(2)
  })

  it('joins className after the default class', () => {
    const { container } = render(<MentionsText value={value} className="whitespace-nowrap" />)

    expect(container.firstElementChild?.className).toBe('whitespace-pre-wrap whitespace-nowrap')
  })

  it('lets a class change how white space wraps when the class merger is twMerge', () => {
    const { container } = render(
      <MentionsText value={value} className="whitespace-nowrap text-sm" mergeClassNames={twMerge} />
    )
    const text = container.firstElementChild as HTMLElement

    expect(text.className).toBe('whitespace-nowrap text-sm')
    expect(text.style.whiteSpace).toBe('')
    expect(text.getAttributeNames()).toEqual(['class', 'data-slot'])
  })

  it('forwards the render options to the core', () => {
    const { container } = render(<MentionsText value={value} mentionClassName="mention-pill" />)

    expect(container.querySelector('strong[data-mention-id]')?.className).toBe('mention-pill')
  })
})

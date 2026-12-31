import { render } from '@testing-library/react'
import Mention from './Mention'
import MentionsInput from './MentionsInput'
import createPlainTextSerializer from './utils/createPlainTextSerializer'

describe('Mention', () => {
  it('keeps its structural styles over a style the app passes', () => {
    const { container } = render(
      <Mention
        trigger="@"
        data={[]}
        display="Walter White"
        className="chip"
        style={{ background: 'yellow', color: 'red', padding: 4 }}
      />
    )

    const chip = container.firstElementChild as HTMLElement
    expect(chip).toHaveClass('chip')
    // The app's look applies; anything that would move the text out of line does not.
    expect(chip).toHaveStyle({
      backgroundColor: 'rgb(255, 255, 0)',
      color: 'rgba(0, 0, 0, 0)',
      padding: '0px',
    })
    expect(chip.style.display).toBe('inline')
    expect(chip.style.fontFamily).toBe('inherit')
  })

  it('takes its class from a function of the mention the input renders it for', () => {
    const known = new Set(['alice'])
    const seen: unknown[] = []
    render(
      <MentionsInput value="@alice asked @bob">
        <Mention
          definition={{ serializer: createPlainTextSerializer('@') }}
          data={[]}
          className={(mention) => {
            seen.push(mention)
            return known.has(mention.id) ? 'known' : undefined
          }}
        />
      </MentionsInput>
    )

    const [alice, bob] = [...document.querySelectorAll('[data-slot="mention"]')]
    expect(alice).toHaveTextContent('@alice')
    expect(alice).toHaveClass('known')
    // No class at all, not an empty one.
    expect(bob).toHaveTextContent('@bob')
    expect(bob).not.toHaveAttribute('class')
    expect(seen).toEqual([
      { id: 'alice', display: '@alice' },
      { id: 'bob', display: '@bob' },
    ])
  })

  it('drops longhands of a structural shorthand from the app style', () => {
    const { container } = render(
      <Mention
        trigger="@"
        data={[]}
        display="Walter White"
        style={{ padding: 3, paddingLeft: 12, paddingInlineEnd: 6, background: 'yellow' }}
      />
    )

    const chip = container.firstElementChild as HTMLElement
    expect(chip.dataset.slot).toBe('mention')
    expect(chip.style.paddingLeft).toBe('0px')
    expect(chip.style.paddingInlineEnd).toBe('')
    expect(chip.style.background).toBe('yellow')
  })
})

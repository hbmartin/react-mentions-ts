import { render } from '@testing-library/react'
import Mention from './Mention'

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
    expect(chip).toHaveStyle({ background: 'yellow', color: 'rgba(0, 0, 0, 0)', padding: '0px' })
    expect(chip.style.display).toBe('inline')
    expect(chip.style.fontFamily).toBe('inherit')
  })
})

import { Mention } from 'react-mentions-ts'

const teams = [{ id: 'ops', display: 'Ops' }]

describe('the styled Mention', () => {
  it('keeps the rule for a RegExp trigger', () => {
    assertType(<Mention trigger="#" data={teams} />)
    // @ts-expect-error A RegExp trigger has no definition of its own.
    assertType(<Mention trigger={/(#(\w*))$/} data={teams} />)
  })
})

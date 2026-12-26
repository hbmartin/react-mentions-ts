import { act, render } from '@testing-library/react'
import { Mention } from './index'
import type { MentionValueSnapshot } from './MentionsInputDerived'
import type { MentionsInputProps } from './types'
import { useMentionValueSnapshot } from './useMentionValueSnapshot'

type SnapshotApi = ReturnType<typeof useMentionValueSnapshot>

interface SnapshotHarnessProps {
  readonly children: MentionsInputProps['children']
  readonly value?: string
  readonly onApi: (api: SnapshotApi) => void
}

function SnapshotHarness({ children, value, onApi }: SnapshotHarnessProps) {
  const api = useMentionValueSnapshot(children, value)
  onApi(api)
  return null
}

const userMention = <Mention trigger="@" data={[]} />
const tagMention = <Mention trigger="#" data={[]} />

const renderSnapshotHarness = ({
  children = userMention,
  value,
}: {
  readonly children?: MentionsInputProps['children']
  readonly value?: string
} = {}) => {
  let currentApi: SnapshotApi | null = null
  const onApi = (api: SnapshotApi) => {
    currentApi = api
  }
  const view = render(
    <SnapshotHarness value={value} onApi={onApi}>
      {children}
    </SnapshotHarness>
  )
  const getApi = (): SnapshotApi => {
    if (currentApi === null) {
      throw new Error('Snapshot harness did not render')
    }
    return currentApi
  }

  return { ...view, getApi, onApi }
}

describe('useMentionValueSnapshot', () => {
  it('uses cached snapshots when the value and mention config still match', () => {
    const cachedSnapshot: MentionValueSnapshot = {
      value: '',
      spans: [],
      plainText: 'cached plain text',
      idValue: 'cached id value',
      occurrences: [],
    }
    const { getApi, rerender, onApi } = renderSnapshotHarness({ value: 'seed' })

    act(() => {
      getApi().cacheSnapshot(cachedSnapshot)
    })

    rerender(
      <SnapshotHarness value={undefined} onApi={onApi}>
        {userMention}
      </SnapshotHarness>
    )

    expect(getApi().currentSnapshot).toBe(cachedSnapshot)
  })
  it('binds a new value and invalidates a proposed document when its definition changes', () => {
    const { getApi, rerender, onApi } = renderSnapshotHarness({ value: '@[Ada](1)' })
    rerender(
      <SnapshotHarness value="@[Grace](2)" onApi={onApi}>
        {userMention}
      </SnapshotHarness>
    )
    const proposal = getApi().currentSnapshot
    expect(proposal).toMatchObject({ plainText: 'Grace', idValue: '2' })
    getApi().cacheSnapshot(proposal)
    rerender(
      <SnapshotHarness value={proposal.value} onApi={onApi}>
        {tagMention}
      </SnapshotHarness>
    )
    expect(getApi().preparedChildren.config[0]?.trigger).toBe('#')
    expect(getApi().currentSnapshot).toMatchObject({ plainText: proposal.value, occurrences: [] })
  })
  it('reads the value again when the trigger of a definition without a serializer changes', () => {
    const definition = { kind: 'person' }
    const value = '@[Ada](1) #[Bo](2)'
    const { getApi, rerender, onApi } = renderSnapshotHarness({
      value,
      children: <Mention trigger="@" definition={definition} data={[]} />,
    })
    expect(getApi().currentSnapshot.plainText).toBe('Ada #[Bo](2)')
    rerender(
      <SnapshotHarness value={value} onApi={onApi}>
        <Mention trigger="#" definition={definition} data={[]} />
      </SnapshotHarness>
    )
    expect(getApi().currentSnapshot.plainText).toBe('@[Ada](1) Bo')
    const read = getApi().currentSnapshot
    rerender(
      <SnapshotHarness value={value} onApi={onApi}>
        <Mention trigger="#" definition={definition} data={[]} />
      </SnapshotHarness>
    )
    expect(getApi().currentSnapshot).toBe(read)
  })
  it('reparses when switching between string trigger "/@/" and RegExp trigger /@/, and reuses across RegExp triggers', () => {
    const definition = { kind: 'person' }
    const value = '/@/[Ada](1) @[Bo](2)'
    const { getApi, rerender, onApi } = renderSnapshotHarness({
      value,
      children: <Mention trigger="/@/" definition={definition} data={[]} />,
    })
    expect(getApi().currentSnapshot.plainText).toBe('Ada @[Bo](2)')
    rerender(
      <SnapshotHarness value={value} onApi={onApi}>
        <Mention trigger={/@/} definition={definition} data={[]} />
      </SnapshotHarness>
    )
    expect(getApi().currentSnapshot.plainText).toBe('/@/[Ada](1) Bo')
    const regexSnapshot = getApi().currentSnapshot
    // Two RegExp triggers without a serializer share the default template, so the snapshot is reused.
    rerender(
      <SnapshotHarness value={value} onApi={onApi}>
        <Mention trigger={/#/} definition={definition} data={[]} />
      </SnapshotHarness>
    )
    expect(getApi().currentSnapshot).toBe(regexSnapshot)
  })
  it('treats a runtime null serializer the same as omitted when comparing definitions', () => {
    const value = '@[Ada](1) #[Bo](2)'
    const withNull = { kind: 'person', serializer: null } as unknown as { kind: string }
    const { getApi, rerender, onApi } = renderSnapshotHarness({
      value,
      children: <Mention trigger="@" definition={withNull} data={[]} />,
    })
    expect(getApi().currentSnapshot.plainText).toBe('Ada #[Bo](2)')
    rerender(
      <SnapshotHarness value={value} onApi={onApi}>
        <Mention trigger="#" definition={withNull} data={[]} />
      </SnapshotHarness>
    )
    expect(getApi().currentSnapshot.plainText).toBe('@[Ada](1) Bo')
  })
})

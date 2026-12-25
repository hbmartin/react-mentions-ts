import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { Mention, MentionsInput, createMarkupSerializer, makeTriggerRegex } from 'react-mentions-ts'
import type { MentionDefinition } from 'react-mentions-ts'
import { TAILWIND_LAYOUT_CSS } from '../../../packages/core/tests/browser/tailwindLayoutCss'
import { DATA, FIXTURES } from './fixtures'
import type { Fixture } from './fixtures'
import { StateProbe, recordInputEvents, toProbeChange } from './StateProbe'
import type { ProbeState } from './StateProbe'

// The Bombadil harness page: one MentionsInput fixture, picked by ?fixture=.
// Served by Vite (`pnpm demo`) at /bombadil.html. Runs in development mode under
// StrictMode, so React's warnings reach the console, which the spec watches.

const displaysOf = (data: Fixture['mentions'][number]['data']): string[] => {
  const source = DATA[data]
  const items = typeof source === 'function' ? DATA.people : source
  return items.map((item) => String(item.display ?? item.id))
}

function FixturePage({ fixture }: Readonly<{ fixture: Fixture }>) {
  const [value, setValue] = useState('')
  const [change, setChange] = useState<ProbeState['change']>(null)
  // Built in render, not at module load: makeTriggerRegex threw for some
  // triggers in 6.0.0 (PBT-004), and a throw should surface the way it would in an app.
  const triggers = useMemo(
    () =>
      fixture.mentions.map(({ trigger, regexOptions }) =>
        regexOptions === undefined ? trigger : makeTriggerRegex(trigger, regexOptions)
      ),
    [fixture]
  )
  // v7 (README "Mention Props"): a regex trigger or a custom format takes a definition,
  // with stable references. A plain string trigger keeps the derived default
  // `${trigger}[__display__](__id__)`.
  const definitions = useMemo(
    () =>
      fixture.mentions.map(({ trigger, regexOptions, markup }): MentionDefinition | undefined =>
        regexOptions === undefined && markup === undefined
          ? undefined
          : {
              kind: trigger,
              serializer: createMarkupSerializer(markup ?? `${trigger}[__display__](__id__)`),
            }
      ),
    [fixture]
  )
  const probe: ProbeState = {
    fixture: fixture.id,
    inline: fixture.suggestionsDisplay === 'inline',
    change,
    triggers: fixture.mentions.map((setup) => ({
      trigger: setup.trigger,
      allowSpaceInQuery: setup.regexOptions?.allowSpaceInQuery ?? false,
      ignoreAccents: setup.regexOptions?.ignoreAccents ?? false,
      appendSpaceOnAdd: setup.appendSpaceOnAdd ?? false,
      showsDisplay: setup.markup?.includes('__display__') ?? true,
      staticData: typeof DATA[setup.data] !== 'function',
      displays: displaysOf(setup.data),
    })),
  }

  return (
    <main style={{ width: 480, padding: 24 }}>
      <style>{`${TAILWIND_LAYOUT_CSS}\n${fixture.css ?? ''}`}</style>
      <h1>Fixture: {fixture.id}</h1>
      <MentionsInput
        value={value}
        onMentionsChange={(event) => {
          setValue(event.value)
          setChange(toProbeChange(event, fixture.singleLine ?? false))
        }}
        a11ySuggestionsListLabel="Suggestions"
        singleLine={fixture.singleLine}
        autoResize={fixture.autoResize}
        suggestionsDisplay={fixture.suggestionsDisplay}
        classNames={fixture.classNames}
      >
        {fixture.mentions.map((setup, index) => (
          <Mention
            key={setup.trigger}
            trigger={triggers[index]}
            data={DATA[setup.data]}
            definition={definitions[index]}
            appendSpaceOnAdd={setup.appendSpaceOnAdd}
          />
        ))}
      </MentionsInput>
      <button type="button">Elsewhere</button>
      <StateProbe state={probe} />
    </main>
  )
}

const fixtureId = new URLSearchParams(window.location.search).get('fixture') ?? 'default'
const fixture = FIXTURES.find(({ id }) => id === fixtureId)
const container = document.getElementById('root')
if (container === null) {
  throw new Error('Root container not found')
}

// A file edited during a run reloads the page; patching it in place would
// run this module twice against one root.
import.meta.hot?.on('vite:beforeUpdate', () => {
  globalThis.location.reload()
})

recordInputEvents(document)

createRoot(container).render(
  <StrictMode>
    {fixture === undefined ? (
      <p>
        Unknown fixture {JSON.stringify(fixtureId)}. Fixtures:{' '}
        {FIXTURES.map(({ id }) => id).join(', ')}
      </p>
    ) : (
      <FixturePage fixture={fixture} />
    )}
  </StrictMode>
)

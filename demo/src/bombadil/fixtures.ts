import type {
  MentionDataItem,
  MentionSearchContext,
  MentionsInputClassNames,
} from 'react-mentions-ts'

// Fixtures for the Bombadil harness page (bombadil/mentions.spec.ts), one per
// `?fixture=` value. Each one sets up MentionsInput the way README shows. The
// data is local and fixed, so the page needs no network.
//
// `expected` maps the known bugs (packages/core/tests/property/knownBugs.ts) that the
// fixture's setup reaches on the current code to the properties they violate.
// The runner reports those violations as expected and any other as new. Ported
// to v7: PBT-002, -004, -012, -015 and -017 no longer show (strict runs too),
// and PBT-014's hidden line breaks are v7's documented single-line contract
// (README "Upgrading to v7"), which `changeMatchesInput` now allows for.

export interface MentionSetup {
  readonly trigger: string
  /** Passed to makeTriggerRegex. Without options the trigger stays a string. */
  readonly regexOptions?: { readonly allowSpaceInQuery?: boolean; readonly ignoreAccents?: boolean }
  readonly data: 'people' | 'people-async' | 'tags' | 'people-with-dollars'
  /** A custom template, passed as a v7 `definition` (README "Mention Props"). */
  readonly markup?: string
  readonly appendSpaceOnAdd?: boolean
}

export interface Fixture {
  readonly id: string
  readonly mentions: ReadonlyArray<MentionSetup>
  readonly singleLine?: boolean
  readonly autoResize?: boolean
  readonly suggestionsDisplay?: 'overlay' | 'inline'
  readonly classNames?: MentionsInputClassNames
  /** Consumer CSS for the class names above. */
  readonly extraCss?: string
  /**
   * The known bugs (packages/core/tests/property/knownBugs.ts) this fixture shows, each with
   * the properties of bombadil/mentions.spec.ts it violates.
   */
  readonly expected: Readonly<Record<string, ReadonlyArray<string>>>
}

// Names with spaces, accents, combining marks, emoji and other scripts. None
// contains a character that ends a placeholder of the default markup (`]` for
// the display, `)` for the id): README documents that limitation.
export const PEOPLE: ReadonlyArray<MentionDataItem> = [
  { id: 'alice', display: 'Alice Smith' },
  { id: 'bob', display: 'Bob' },
  { id: 'celine', display: 'Céline Jõe' },
  { id: 'dee', display: 'Dee 👍🏽' },
  { id: 'agent42', display: 'Agent 42' },
  { id: 'zoe', display: 'Zoe\u0308 Ñuñez' },
  { id: 'li', display: '李小龍' },
]

/** Names with `$` sequences, which String.prototype.replace treats as patterns. */
const PEOPLE_WITH_DOLLARS: ReadonlyArray<MentionDataItem> = [
  ...PEOPLE,
  { id: 'dollar', display: 'Dollar $& Sign' },
  { id: 'tick', display: 'Back $` Tick' },
]

export const TAGS: ReadonlyArray<MentionDataItem> = [
  { id: 'news', display: 'news' },
  { id: 'nested', display: 'nested-tag' },
  { id: 'fr', display: 'français' },
  { id: 'party', display: '🎉party' },
]

const matches = (items: ReadonlyArray<MentionDataItem>, query: string) =>
  items.filter((item) =>
    String(item.display ?? item.id)
      .toLowerCase()
      .includes(query.toLowerCase())
  )

let requests = 0

/**
 * A server that answers after a random delay, honouring the abort signal as
 * fetch does. It numbers its requests on the page's root element: `data-requests`
 * is the latest, `data-answered` the latest it answered. bombadil/mentions.spec.ts
 * reads them to tell one request from the next, and to see when MentionsInput
 * already has the answer it is loading.
 */
const peopleAsync = (
  query: string,
  { signal }: MentionSearchContext
): Promise<ReadonlyArray<MentionDataItem>> => {
  requests += 1
  const request = String(requests)
  document.documentElement.dataset.requests = request
  return new Promise((resolve, reject) => {
    const answer = () => {
      document.documentElement.dataset.answered = request
      resolve(matches(PEOPLE, query))
    }
    const timer = setTimeout(answer, Math.random() * 600)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('The request was aborted', 'AbortError'))
    })
  })
}

export const DATA = {
  people: PEOPLE,
  'people-async': peopleAsync,
  tags: TAGS,
  'people-with-dollars': PEOPLE_WITH_DOLLARS,
} as const

const STYLED_INPUT_CSS = `
.bombadil-input {
  padding: 11px 15px;
  border: 7px solid #444;
  font-family: 'Courier New', Courier, monospace;
  font-size: 18px;
  line-height: 26px;
  letter-spacing: 0.5px;
}
`

const people: MentionSetup = { trigger: '@', data: 'people' }

export const FIXTURES: ReadonlyArray<Fixture> = [
  { id: 'default', mentions: [people], expected: {} },
  {
    id: 'multi-trigger',
    mentions: [people, { trigger: '#', data: 'tags', appendSpaceOnAdd: true }],
    expected: {},
  },
  {
    id: 'accents',
    mentions: [{ trigger: '@', data: 'people', regexOptions: { ignoreAccents: true } }],
    expected: {},
  },
  {
    id: 'hash-accents',
    mentions: [people, { trigger: '#', data: 'tags', regexOptions: { ignoreAccents: true } }],
    expected: {},
  },
  {
    id: 'no-display-template',
    mentions: [{ trigger: '@', data: 'people', markup: '@<__id__>' }],
    expected: {},
  },
  {
    id: 'allow-space',
    mentions: [{ trigger: '@', data: 'people', regexOptions: { allowSpaceInQuery: true } }],
    expected: {},
  },
  {
    id: 'single-line',
    mentions: [{ trigger: '@', data: 'people', regexOptions: { allowSpaceInQuery: true } }],
    singleLine: true,
    expected: {},
  },
  { id: 'auto-resize', mentions: [people], autoResize: true, expected: {} },
  { id: 'async', mentions: [{ trigger: '@', data: 'people-async' }], expected: {} },
  { id: 'inline', mentions: [people], suggestionsDisplay: 'inline', expected: {} },
  {
    id: 'styled-input',
    mentions: [people],
    classNames: { input: 'bombadil-input' },
    extraCss: STYLED_INPUT_CSS,
    expected: {},
  },
  {
    id: 'control-border',
    mentions: [people],
    classNames: { control: 'bombadil-control' },
    extraCss: '.bombadil-control { border: 9px solid #888; }',
    expected: {},
  },
  {
    id: 'dollar-names',
    mentions: [{ trigger: '@', data: 'people-with-dollars' }],
    expected: {},
  },
]

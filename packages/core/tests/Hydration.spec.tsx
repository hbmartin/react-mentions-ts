import React, { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { fireEvent, render, screen } from '@testing-library/react'
import {
  Mention,
  MentionsInput,
  createMarkupSerializer,
  createPlainTextSerializer,
} from '../src/index'
import type {
  InputComponentProps,
  InputElement,
  MentionSerializer,
  MentionsInputChangeEvent,
  MentionsInputHandle,
  MentionsInputProps,
} from '../src/types'

const data = [
  { id: 'ada', display: 'Ada Lovelace' },
  { id: 'grace', display: 'Grace Hopper' },
]

type Changes = MentionsInputChangeEvent[]
type EditorProps = Partial<MentionsInputProps> & {
  readonly initial?: string
  readonly changes: Changes
}

const Controlled = ({ initial = '', changes, ...props }: EditorProps) => {
  const [value, setValue] = React.useState(initial)
  return (
    <MentionsInput
      aria-label="Message"
      {...props}
      value={value}
      onMentionsChange={(change) => {
        changes.push(change)
        setValue(change.value)
      }}
    >
      <Mention trigger="@" data={data} />
    </MentionsInput>
  )
}

const Uncontrolled = ({ initial = '', changes, ...props }: EditorProps) => (
  <MentionsInput
    aria-label="Message"
    name="message"
    {...props}
    defaultValue={initial}
    onMentionsChange={(change) => changes.push(change)}
  >
    <Mention trigger="@" data={data} />
  </MentionsInput>
)

/** The `useEvent` of React's RFC, which sets its handler in a layout effect and throws sooner. */
const useEvent = <Args extends unknown[]>(handler: (...args: Args) => void) => {
  const latest = React.useRef<(...args: Args) => void>(() => {
    throw new Error('Called before the layout effect that sets the handler')
  })
  React.useLayoutEffect(() => {
    latest.current = handler
  })
  return React.useCallback((...args: Args) => latest.current(...args), [])
}

const HandlerSetInLayoutEffect = ({ changes }: EditorProps) => {
  const [value, setValue] = React.useState('')
  const onChange = useEvent((change: MentionsInputChangeEvent) => {
    changes.push(change)
    setValue(change.value)
  })
  return (
    <MentionsInput aria-label="Message" value={value} onMentionsChange={onChange}>
      <Mention trigger="@" data={data} />
    </MentionsInput>
  )
}

/** Renders a second time from a layout effect, which is before any effect of the first. */
const RendersAgainInLayoutEffect = ({ changes }: EditorProps) => {
  const [value, setValue] = React.useState('')
  const [, setMeasured] = React.useState(false)
  React.useLayoutEffect(() => {
    setMeasured(true)
  }, [])
  return (
    <MentionsInput
      aria-label="Message"
      value={value}
      onMentionsChange={(change) => {
        changes.push(change)
        setValue(change.value)
      }}
    >
      <Mention trigger="@" data={data} />
    </MentionsInput>
  )
}

/** Adds to the text as it mounts, from a layout effect, which is before the input's effects. */
const InsertsAsItMounts = ({
  changes,
  selectOnMount = false,
}: EditorProps & {
  selectOnMount?: boolean
}) => {
  const [value, setValue] = React.useState('')
  const input = React.useRef<MentionsInputHandle>(null)
  const control = React.useRef<InputElement>(null)
  // Strict Mode runs the effect twice, and the command is for once.
  const inserted = React.useRef(false)
  React.useLayoutEffect(() => {
    if (!inserted.current) {
      inserted.current = true
      if (selectOnMount) {
        control.current?.setSelectionRange(1, 3)
      }
      input.current?.insertText('!')
      input.current?.insertText('?')
      if (selectOnMount) {
        control.current?.setSelectionRange(0, 0)
      }
    }
  }, [selectOnMount])
  // This layout effect publishes the owner callback after the commands above.
  const onChange = useEvent((change: MentionsInputChangeEvent) => {
    changes.push(change)
    setValue(change.value)
  })
  return (
    <MentionsInput
      ref={input}
      inputRef={control}
      aria-label="Message"
      value={value}
      onMentionsChange={onChange}
    >
      <Mention trigger="@" data={data} />
    </MentionsInput>
  )
}

/** Keeps the thread busy, as a timer would not: React's scheduler yields after 5ms of work. */
const work = (ms: number): void => {
  const end = performance.now() + ms
  while (performance.now() < end) {
    // Nothing to do but pass the time.
  }
}

describe('text typed before hydration', () => {
  const roots: Root[] = []
  const containers: HTMLElement[] = []

  afterEach(async () => {
    await act(async () => {
      for (const root of roots.splice(0)) {
        root.unmount()
      }
    })
    for (const container of containers.splice(0)) {
      container.remove()
    }
  })

  /** Renders on the server, lets `type` change the control as a person would, then hydrates. */
  const hydrate = async (
    element: React.ReactElement,
    type: (control: HTMLTextAreaElement | HTMLInputElement) => void
  ) => {
    const container = document.createElement('div')
    containers.push(container)
    container.innerHTML = renderToString(element)
    document.body.append(container)
    const control = container.querySelector<HTMLTextAreaElement | HTMLInputElement>(
      '[data-slot="input"]'
    )!
    type(control)
    await act(async () => {
      roots.push(hydrateRoot(container, element))
    })
    // The same element: React adopted the server's markup.
    expect(container.querySelector('[data-slot="input"]')).toBe(control)
    return { container, control }
  }

  it('keeps it and reports it as an edit to a controlled input', async () => {
    const changes: Changes = []
    const { control } = await hydrate(<Controlled changes={changes} />, (input) => {
      input.value = 'hello'
    })

    expect(control.value).toBe('hello')
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      value: 'hello',
      previousValue: '',
      plainTextValue: 'hello',
      cause: { type: 'input' },
      replaced: { start: 0, end: 0 },
      inserted: { start: 0, end: 5 },
      mentions: [],
    })
    expect(changes[0].nativeEvent).toBeUndefined()
  })

  it('keeps it in an uncontrolled input, with the value its form submits', async () => {
    const changes: Changes = []
    const { container, control } = await hydrate(<Uncontrolled changes={changes} />, (input) => {
      input.value = 'hello'
    })

    expect(control.value).toBe('hello')
    expect(changes.map((change) => change.value)).toEqual(['hello'])
    expect(container.querySelector<HTMLInputElement>('input[type="hidden"]')?.value).toBe('hello')
  })

  // React puts the server's text back into a textarea that had some, before any component
  // code can read it, so these use the single-line input, which it leaves as typed.
  describe('into text with mentions', () => {
    const initial = 'Hi @[Ada Lovelace](ada), meet @[Grace Hopper](grace)'
    const edited = async (text: string, caret?: number) => {
      const changes: Changes = []
      const { control } = await hydrate(
        <Controlled singleLine initial={initial} changes={changes} />,
        (input) => {
          expect(input.value).toBe('Hi Ada Lovelace, meet Grace Hopper')
          input.value = text
          if (caret !== undefined) {
            input.setSelectionRange(caret, caret)
          }
        }
      )
      expect(control.value).toBe(text)
      expect(changes).toHaveLength(1)
      expect(changes[0].previousValue).toBe(initial)
      expect(changes[0].plainTextValue).toBe(text)
      return changes[0]
    }
    const ids = (mentions: ReadonlyArray<{ id: string | number }>) =>
      mentions.map((mention) => mention.id)

    it('keeps the mentions around it', async () => {
      const change = await edited('Hi Ada Lovelace, please meet Grace Hopper')

      expect(change.value).toBe('Hi @[Ada Lovelace](ada), please meet @[Grace Hopper](grace)')
      expect(ids(change.mentions)).toEqual(['ada', 'grace'])
      expect(change.removedAtomic).toEqual([])
    })

    it('keeps them when the caret has since moved to before the text', async () => {
      const change = await edited('Hi Ada Lovelace, meet Grace Hopper today', 0)

      expect(change.value).toBe(`${initial} today`)
      expect(ids(change.mentions)).toEqual(['ada', 'grace'])
    })

    it('reads edits in two places as one, from the first to the last', async () => {
      const change = await edited('Hi Ada Lovelace, please meet Grace Hopper today')

      expect(change.value).toBe('Hi @[Ada Lovelace](ada), please meet Grace Hopper today')
      expect(ids(change.mentions)).toEqual(['ada'])
      expect(ids(change.removedAtomic)).toEqual(['grace'])
    })

    // A letter typed beside the same letter reads as typed on either side of it. Read as
    // typed inside a mention, it would replace the mention.
    describe.each([
      ['no caret set', undefined],
      ['the caret where the typing left it', 4],
      ['the caret moved to the start', 0],
    ])('with %s', (_name, caret) => {
      it('keeps a mention whose first letter was typed before it', async () => {
        const change = await edited('Hi AAda Lovelace, meet Grace Hopper', caret)

        expect(change.value).toBe('Hi A@[Ada Lovelace](ada), meet @[Grace Hopper](grace)')
        expect(change.removedAtomic).toEqual([])
      })

      it('keeps a mention whose last letter was typed after it', async () => {
        const change = await edited('Hi Ada Lovelacee, meet Grace Hopper', caret)

        expect(change.value).toBe('Hi @[Ada Lovelace](ada)e, meet @[Grace Hopper](grace)')
        expect(change.removedAtomic).toEqual([])
      })

      it('keeps a mention when a word that ends as it begins was typed before it', async () => {
        const change = await edited('Hi Ada Lovelace, meet Olga Grace Hopper', caret)

        expect(change.value).toBe('Hi @[Ada Lovelace](ada), meet Olga @[Grace Hopper](grace)')
        expect(change.removedAtomic).toEqual([])
      })
    })

    it('keeps a mention when the letter deleted before it is its first', async () => {
      const changes: Changes = []
      const { control } = await hydrate(
        <Controlled singleLine initial="xA@[Ada Lovelace](ada)" changes={changes} />,
        (input) => {
          expect(input.value).toBe('xAAda Lovelace')
          input.value = 'xAda Lovelace'
        }
      )

      expect(control.value).toBe('xAda Lovelace')
      expect(changes.map((change) => change.value)).toEqual(['x@[Ada Lovelace](ada)'])
    })

    it('keeps the edited text as plain text when a mention was typed into', async () => {
      const change = await edited('Hi Ada Lovelace, meet Grace M. Hopper')

      expect(change.value).toBe('Hi @[Ada Lovelace](ada), meet Grace M. Hopper')
      expect(ids(change.mentions)).toEqual(['ada'])
      expect(ids(change.removedAtomic)).toEqual(['grace'])
    })

    it.each([
      ['Alex', 'Hi Alex, meet @[Grace Hopper](grace)'],
      ['Anna', 'Hi Anna, meet @[Grace Hopper](grace)'],
      ['a', 'Hi a, meet @[Grace Hopper](grace)'],
      ['da', 'Hi da, meet @[Grace Hopper](grace)'],
    ])(
      'keeps all text when a mention is replaced with %s sharing its letters',
      async (replacement, expectedValue) => {
        const change = await edited(`Hi ${replacement}, meet Grace Hopper`)

        expect(change.value).toBe(expectedValue)
        expect(ids(change.removedAtomic)).toEqual(['ada'])
      }
    )

    it('keeps all text when letters are typed on both sides of a mention sharing its first letter', async () => {
      const change = await edited('Hi AAda Lovelace!, meet Grace Hopper')

      expect(change.value).toBe('Hi AAda Lovelace!, meet @[Grace Hopper](grace)')
      expect(ids(change.mentions)).toEqual(['grace'])
      expect(ids(change.removedAtomic)).toEqual(['ada'])
    })
  })

  // From React 19.3 on, Strict Mode runs layout effects twice in a root that it hydrates.
  describe('in Strict Mode', () => {
    it.each([
      ['a controlled', Controlled],
      ['an uncontrolled', Uncontrolled],
    ])('reports it once to %s input', async (_name, Editor) => {
      const changes: Changes = []
      const { control } = await hydrate(
        <React.StrictMode>
          <Editor changes={changes} />
        </React.StrictMode>,
        (input) => {
          input.value = 'hello'
        }
      )

      expect(control.value).toBe('hello')
      expect(changes.map((change) => change.value)).toEqual(['hello'])
    })

    it('reports it once beside mentions, which it keeps', async () => {
      const changes: Changes = []
      const { control } = await hydrate(
        <React.StrictMode>
          <Controlled singleLine initial="Hi @[Ada Lovelace](ada)" changes={changes} />
        </React.StrictMode>,
        (input) => {
          input.value = 'Hi Ada Lovelace, hello'
        }
      )

      expect(control.value).toBe('Hi Ada Lovelace, hello')
      expect(changes.map((change) => change.value)).toEqual(['Hi @[Ada Lovelace](ada), hello'])
    })

    it('reports it once when the app keeps the old value', async () => {
      const onMentionsChange = vi.fn()
      const { control } = await hydrate(
        <React.StrictMode>
          <MentionsInput value="" onMentionsChange={onMentionsChange}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        </React.StrictMode>,
        (input) => {
          input.value = 'hello'
        }
      )

      expect(onMentionsChange).toHaveBeenCalledTimes(1)
      expect(control.value).toBe('')
    })

    it('keeps suggestions interactive when a focused input holds a mention query', async () => {
      const changes: Changes = []
      const { control } = await hydrate(
        <React.StrictMode>
          <Controlled changes={changes} />
        </React.StrictMode>,
        (input) => {
          input.focus()
          input.value = '@'
          input.setSelectionRange(1, 1)
        }
      )

      const options = screen.getAllByRole('option')
      expect(options).toHaveLength(2)
      expect(options[0]).toHaveAttribute('aria-selected', 'true')

      fireEvent.keyDown(control, { key: 'ArrowDown' })
      expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    })

    it('resolves async suggestions when a focused input holds a mention query', async () => {
      const asyncData = vi.fn(async (query: string) =>
        data.filter((item) => item.display.toLowerCase().includes(query.toLowerCase()))
      )
      const AsyncControlled = () => {
        const [value, setValue] = React.useState('')
        return (
          <MentionsInput
            aria-label="Message"
            value={value}
            onMentionsChange={(change) => setValue(change.value)}
          >
            <Mention trigger="@" data={asyncData} />
          </MentionsInput>
        )
      }

      await hydrate(
        <React.StrictMode>
          <AsyncControlled />
        </React.StrictMode>,
        (input) => {
          input.focus()
          input.value = '@a'
          input.setSelectionRange(2, 2)
        }
      )

      expect(await screen.findByRole('option', { name: 'Ada Lovelace' })).toBeInTheDocument()
    })

    it('closes suggestions when a focused input holds a mention query and the app keeps the old value', async () => {
      const onMentionsChange = vi.fn()
      const { control } = await hydrate(
        <React.StrictMode>
          <MentionsInput value="" onMentionsChange={onMentionsChange}>
            <Mention trigger="@" data={data} />
          </MentionsInput>
        </React.StrictMode>,
        (input) => {
          input.focus()
          input.value = '@a'
          input.setSelectionRange(2, 2)
        }
      )

      expect(onMentionsChange).toHaveBeenCalledTimes(1)
      expect(control.value).toBe('')
      expect(control).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('option')).not.toBeInTheDocument()
    })
  })

  // A child's layout effects run before its parent's. Reported from one, the text reached the
  // parent before it was ready, and a handler that throws then took the whole form down.
  describe.each([
    ['', React.Fragment],
    [' in Strict Mode', React.StrictMode],
  ])('with a parent that is ready only after its layout effects%s', (_name, Mode) => {
    it.each([
      ['sets its handler in one', HandlerSetInLayoutEffect],
      ['renders again from one', RendersAgainInLayoutEffect],
    ])('keeps it and reports it once to a parent that %s', async (_parent, Editor) => {
      const changes: Changes = []
      const { control } = await hydrate(
        <Mode>
          <Editor changes={changes} />
        </Mode>,
        (input) => {
          input.value = 'hello'
        }
      )

      expect(control.value).toBe('hello')
      expect(changes.map((change) => change.value)).toEqual(['hello'])
    })

    it('reports the typing and queued commands after the owner installs its handler', async () => {
      const changes: Changes = []
      const { control } = await hydrate(
        <Mode>
          <InsertsAsItMounts changes={changes} />
        </Mode>,
        (input) => {
          input.focus()
          input.value = 'hello'
          input.setSelectionRange(5, 5)
        }
      )

      expect(control.value).toBe('hello!?')
      expect(changes.map((change) => change.value)).toEqual(['hello', 'hello!', 'hello!?'])
    })

    it('runs queued commands even when there was no early typing', async () => {
      const changes: Changes = []
      const { control } = await hydrate(
        <Mode>
          <InsertsAsItMounts changes={changes} />
        </Mode>,
        () => {}
      )

      expect(control.value).toBe('!?')
      expect(changes.map((change) => change.value)).toEqual(['!', '!?'])
    })
  })

  it('uses the first queued command’s selection even when a later layout step moves it', async () => {
    const changes: Changes = []
    const { control } = await hydrate(
      <InsertsAsItMounts selectOnMount changes={changes} />,
      (input) => {
        input.focus()
        input.value = 'hello'
        input.setSelectionRange(5, 5)
      }
    )

    expect(control.value).toBe('h!?lo')
    expect([control.selectionStart, control.selectionEnd]).toEqual([3, 3])
    expect(changes.map((change) => change.value)).toEqual(['hello', 'h!lo', 'h!?lo'])
  })

  // What happened while the field was editable is reported, typed or commanded.
  describe.each(['readOnly', 'disabled'] as const)(
    'when the owner sets %s during layout',
    (lock) => {
      const locked = async (issued: 'before' | 'after', text = '!', select = false) => {
        const changes: Changes = []
        const Editor = () => {
          const command = React.useRef<MentionsInputHandle>(null)
          const control = React.useRef<InputElement>(null)
          const [value, setValue] = React.useState('')
          React.useLayoutEffect(() => {
            if (issued === 'before') {
              command.current?.insertText(text)
            }
            control.current![lock] = true
            if (issued === 'after') {
              command.current?.insertText(text)
            }
          }, [])
          return (
            <MentionsInput
              ref={command}
              inputRef={control}
              value={value}
              onMentionsChange={(change) => {
                changes.push(change)
                setValue(change.value)
              }}
            >
              <Mention trigger="@" data={data} />
            </MentionsInput>
          )
        }
        const { control } = await hydrate(<Editor />, (input) => {
          input.focus()
          input.value = '@a'
          if (select) {
            input.setSelectionRange(0, 2)
          }
        })
        expect(control[lock]).toBe(true)
        expect(screen.queryByRole('option')).not.toBeInTheDocument()
        return { control, values: changes.map((change) => change.value) }
      }

      it('reports early typing and a command issued before the lock', async () => {
        const { control, values } = await locked('before')

        expect(values).toEqual(['@a', '@a!'])
        expect(control.value).toBe('@a!')
      })

      // Text put in place of the same text changes nothing, and leaves the caret after it: here
      // after a mention query, which a field that can no longer take a pick must not answer.
      it('moves the caret for a command issued before the lock, and opens no suggestions', async () => {
        const { control, values } = await locked('before', '@a', true)

        expect(values).toEqual(['@a'])
        expect([control.selectionStart, control.selectionEnd]).toEqual([2, 2])
        fireEvent.select(control)
        expect(screen.queryByRole('option')).not.toBeInTheDocument()
      })

      it('reports early typing, and drops a command issued after the lock', async () => {
        const { control, values } = await locked('after')

        expect(values).toEqual(['@a'])
        expect(control.value).toBe('@a')
      })
    }
  )

  // A command takes focus as it is issued, as it does after hydration, not when it runs.
  describe('focus of a command issued during layout', () => {
    type Step = (
      editors: Record<'first' | 'second', MentionsInputHandle>,
      title: HTMLElement,
      input: InputElement
    ) => void
    type OnFocus = (editor: MentionsInputHandle, input: InputElement) => void
    const Form = ({
      steps,
      onFocus,
      onChange,
      initial = '',
    }: {
      steps: Step
      onFocus?: OnFocus
      onChange?: (editor: MentionsInputHandle, change: MentionsInputChangeEvent) => void
      initial?: string
    }) => {
      const first = React.useRef<MentionsInputHandle>(null)
      const second = React.useRef<MentionsInputHandle>(null)
      const input = React.useRef<InputElement>(null)
      const title = React.useRef<HTMLInputElement>(null)
      const [values, setValues] = React.useState({ first: initial, second: '' })
      React.useLayoutEffect(() => {
        steps({ first: first.current!, second: second.current! }, title.current!, input.current!)
      }, [steps])
      return (
        <>
          <input ref={title} aria-label="Title" />
          {(['first', 'second'] as const).map((name) => (
            <MentionsInput
              key={name}
              ref={name === 'first' ? first : second}
              inputRef={name === 'first' ? input : undefined}
              aria-label={name}
              value={values[name]}
              onFocus={(event) =>
                onFocus?.((name === 'first' ? first : second).current!, event.currentTarget)
              }
              onMentionsChange={(change) => {
                setValues((held) => ({ ...held, [name]: change.value }))
                if (name === 'first') {
                  onChange?.(first.current!, change)
                }
              }}
            >
              <Mention trigger="@" data={data} />
            </MentionsInput>
          ))}
        </>
      )
    }
    const focused = async (
      steps: Step,
      onFocus?: OnFocus,
      initial?: string,
      onChange?: React.ComponentProps<typeof Form>['onChange']
    ) => {
      const { container } = await hydrate(
        <Form steps={steps} onFocus={onFocus} onChange={onChange} initial={initial} />,
        () => {}
      )
      const [first, second] = container.querySelectorAll<InputElement>('[data-slot="input"]')
      return { first, second, active: document.activeElement?.getAttribute('aria-label') }
    }

    it('stays where the owner moves it after the command', async () => {
      const { first, active } = await focused(({ first }, title) => {
        first.insertText('draft')
        title.focus()
      })

      expect(first.value).toBe('draft')
      expect(active).toBe('Title')
    })

    it('goes to the input when the owner focused something before the command', async () => {
      const { first, active } = await focused(({ first }, title) => {
        title.focus()
        first.insertText('draft')
      })

      expect(first.value).toBe('draft')
      expect(active).toBe('first')
    })

    it.each(['', 'draft'])(
      'keeps focus in the title for an empty insert after %j',
      async (text) => {
        const onFocus = vi.fn()
        const { first, active } = await focused(({ first }, title) => {
          if (text) {
            first.insertText(text)
          }
          title.focus()
          first.insertText('')
        }, onFocus)

        expect(first.value).toBe(text)
        expect(active).toBe('Title')
        expect(onFocus).toHaveBeenCalledTimes(text ? 1 : 0)
      }
    )

    it('deletes the selection and takes focus when inserting an empty string', async () => {
      const { first, active } = await focused(
        ({ first }, title, input) => {
          title.focus()
          input.setSelectionRange(0, 2)
          first.insertText('')
        },
        undefined,
        '@a'
      )

      expect(first.value).toBe('')
      expect(active).toBe('first')
    })

    it('applies a selection-only insert before focus and preserves the handler’s caret', async () => {
      const observed: Array<[number | null, number | null]> = []
      const { first } = await focused(
        ({ first }, _title, input) => {
          input.setSelectionRange(0, 2)
          first.insertText('@a')
        },
        (_editor, input) => {
          observed.push([input.selectionStart, input.selectionEnd])
          input.setSelectionRange(1, 1)
        },
        '@a'
      )

      expect(observed).toEqual([[2, 2]])
      expect([first.selectionStart, first.selectionEnd]).toEqual([1, 1])
    })

    it('ends on the input of the last command, whichever comes first in the tree', async () => {
      const { first, second, active } = await focused(({ first, second }) => {
        second.insertText('b')
        first.insertText('a')
      })

      expect([first.value, second.value]).toEqual(['a', 'b'])
      expect(active).toBe('first')
    })

    it('runs a command that an onFocus handler issues after the one that took focus', async () => {
      let issued = false
      const { first, active } = await focused(
        ({ first }) => first.insertText('!'),
        (editor) => {
          if (!issued) {
            issued = true
            editor.insertText('?')
          }
        }
      )

      expect(first.value).toBe('!?')
      expect(active).toBe('first')
    })
    it('puts an insert from a change handler after the commands already waiting', async () => {
      const values: string[] = []
      const { first, active } = await focused(
        ({ first }) => {
          first.insertText('!')
          first.insertText('?')
        },
        undefined,
        undefined,
        (editor, change) => {
          values.push(change.value)
          if (change.value === '!') {
            const title = screen.getByRole('textbox', { name: 'Title' })
            title.focus()
            editor.insertText('#')
            expect(screen.getByRole('combobox', { name: 'first' })).toHaveFocus()
            title.focus()
          }
        }
      )

      expect(values).toEqual(['!', '!?', '!?#'])
      expect(first.value).toBe('!?#')
      expect(active).toBe('Title')
    })

    it('keeps a same-display mention when onFocus issues an empty insert', async () => {
      const onFocus = vi.fn<OnFocus>((editor, input) => {
        screen.getByRole('textbox', { name: 'Title' }).focus()
        input.setSelectionRange(0, 1)
        editor.insertText('')
      })
      const { first, active } = await focused(
        ({ first }, _title, input) => {
          input.setSelectionRange(0, input.value.length)
          first.insertText('@[Ada Lovelace](ada)')
        },
        onFocus,
        'Ada Lovelace'
      )

      expect(first.value).toBe('Ada Lovelace')
      expect(onFocus).toHaveBeenCalledOnce()
      expect(
        screen.getByText('Ada Lovelace', { selector: '[data-slot="mention"]' })
      ).toBeInTheDocument()
      expect(active).toBe('Title')
    })
  })

  // A command that a serializer refuses changes nothing, so the next one is issued to the field
  // as the owner has it by then, as the first command is.
  describe('a command issued during layout after one that was refused', () => {
    const markup = createMarkupSerializer('@[__display__](__id__)')
    const serializer: MentionSerializer = {
      ...markup,
      findAll: (value) => {
        if (value.includes('BOOM')) {
          throw new RangeError('BOOM')
        }
        return markup.findAll(value)
      },
    }
    const definition = { kind: '@', serializer }
    type Step = (editor: MentionsInputHandle, input: InputElement) => void
    const issued = async (
      initial: string,
      steps: Step,
      onFocus?: Step,
      early?: {
        typed: string
        onChange?: (editor: MentionsInputHandle, change: MentionsInputChangeEvent) => void
        onRefusal?: (input: InputElement) => void
      }
    ) => {
      const changes: Changes = []
      const Editor = () => {
        const editor = React.useRef<MentionsInputHandle>(null)
        const input = React.useRef<InputElement>(null)
        const [value, setValue] = React.useState(initial)
        React.useLayoutEffect(() => {
          steps(editor.current!, input.current!)
        }, [])
        return (
          <MentionsInput
            ref={editor}
            inputRef={input}
            singleLine
            value={value}
            onFocus={(event) => onFocus?.(editor.current!, event.currentTarget)}
            onMentionsChange={(change) => {
              changes.push(change)
              setValue(change.value)
              early?.onChange?.(editor.current!, change)
            }}
          >
            <Mention trigger="@" definition={definition} data={data} />
          </MentionsInput>
        )
      }
      let serverInput: InputElement
      const reportError = vi.fn(() => early?.onRefusal?.(serverInput))
      vi.stubGlobal('reportError', reportError)
      try {
        const { control } = await hydrate(<Editor />, (input) => {
          serverInput = input
          if (early) {
            input.value = early.typed
          }
        })
        expect(reportError).toHaveBeenCalledOnce()
        expect(reportError).toHaveBeenCalledWith(expect.any(RangeError))
        return { control, values: changes.map((change) => change.value) }
      } finally {
        vi.unstubAllGlobals()
      }
    }

    it('deletes a selection that the owner made after the refusal', async () => {
      const { control, values } = await issued('abc', (editor, input) => {
        input.setSelectionRange(3, 3)
        editor.insertText('BOOM')
        input.setSelectionRange(0, 3)
        editor.insertText('')
      })

      expect(values).toEqual([''])
      expect(control.value).toBe('')
      expect(control).toHaveFocus()
    })

    it('uses that selection even when a later layout step moves it', async () => {
      const { control, values } = await issued('abc', (editor, input) => {
        editor.insertText('BOOM')
        input.setSelectionRange(1, 2)
        editor.insertText('!')
        editor.insertText('?')
        input.setSelectionRange(0, 0)
      })

      expect(values).toEqual(['a!c', 'a!?c'])
      expect(control.value).toBe('a!?c')
      expect([control.selectionStart, control.selectionEnd]).toEqual([3, 3])
    })

    // The command takes focus as it is issued, so the handler runs after its selection was read.
    it('uses that selection even when its onFocus handler moves it', async () => {
      const onFocus = vi.fn<Step>((_editor, input) => input.setSelectionRange(0, 0))
      const { control, values } = await issued(
        'abc',
        (editor, input) => {
          editor.insertText('BOOM')
          input.setSelectionRange(1, 2)
          editor.insertText('!')
          editor.insertText('?')
        },
        onFocus
      )

      expect(onFocus).toHaveBeenCalledOnce()
      expect(values).toEqual(['a!c', 'a!?c'])
      expect(control.value).toBe('a!?c')
      expect([control.selectionStart, control.selectionEnd]).toEqual([3, 3])
    })

    it('reads the selection made after a refusal that followed a caret-only command', async () => {
      const { control, values } = await issued('abc', (editor, input) => {
        input.setSelectionRange(0, 3)
        editor.insertText('abc')
        editor.insertText('BOOM')
        input.setSelectionRange(0, 1)
        editor.insertText('')
      })

      expect(values).toEqual(['bc'])
      expect(control.value).toBe('bc')
      expect([control.selectionStart, control.selectionEnd]).toEqual([0, 0])
    })

    // The refused command placed nothing, so the caret that replay restores is still that of
    // the command before it, which the owner has moved since.
    it('leaves the caret where the owner moved it after a refusal that followed a caret-only command', async () => {
      const { control, values } = await issued('abc', (editor, input) => {
        input.setSelectionRange(0, 3)
        editor.insertText('abc')
        editor.insertText('BOOM')
        input.setSelectionRange(1, 1)
      })

      expect(values).toEqual([])
      expect([control.selectionStart, control.selectionEnd]).toEqual([1, 1])
    })

    it('keeps a selection set by the refusal handler when early typing commits', async () => {
      const { control, values } = await issued(
        '',
        (editor, input) => {
          input.setSelectionRange(0, input.value.length)
          editor.insertText('abc')
          editor.insertText('BOOM')
          input.setSelectionRange(1, 1)
        },
        undefined,
        { typed: 'abc', onRefusal: (input) => input.setSelectionRange(2, 3) }
      )

      expect(values).toEqual(['abc'])
      expect(control.value).toBe('abc')
      expect([control.selectionStart, control.selectionEnd]).toEqual([2, 3])
    })

    // The owner answers the report of the typing by putting a mention in its place, which shows
    // the same text. The range that the command read lay in the letters: inside the mention, it
    // would take the whole of it.
    it('goes after a mention that the owner makes of the typing as it is reported', async () => {
      const { control, values } = await issued(
        '',
        (editor, input) => {
          editor.insertText('BOOM')
          input.setSelectionRange(0, 1)
          editor.insertText('!')
          editor.insertText('?')
          // The typing is reported with this selection, which the owner's command replaces.
          input.setSelectionRange(0, 12)
        },
        undefined,
        {
          typed: 'Ada Lovelace',
          onChange: (editor, { value }) => {
            if (value === 'Ada Lovelace') {
              editor.insertText('@[Ada Lovelace](ada)')
            } else if (value === '@[Ada Lovelace](ada)!') {
              editor.insertText('#')
            }
          },
        }
      )

      expect(values).toEqual([
        'Ada Lovelace',
        '@[Ada Lovelace](ada)',
        '@[Ada Lovelace](ada)!',
        '@[Ada Lovelace](ada)!?',
        '@[Ada Lovelace](ada)!?#',
      ])
      expect(control.value).toBe('Ada Lovelace!?#')
    })

    // The field still shows the label that the mention replaced, with the selection it had then.
    it('stays at the caret of an earlier command that changed the value but not the text', async () => {
      const { control, values } = await issued('Hi Ada Lovelace', (editor, input) => {
        input.setSelectionRange(3, 15)
        editor.insertText('@[Ada Lovelace](ada)')
        editor.insertText('BOOM')
        editor.insertText('!')
      })

      expect(values).toEqual(['Hi @[Ada Lovelace](ada)', 'Hi @[Ada Lovelace](ada)!'])
      expect(control.value).toBe('Hi Ada Lovelace!')
    })
  })

  // React can run an effect a task later than its commit, and a key pressed in between would
  // be reported ahead of the text typed before it. It is not so here: the input asks for a
  // render as its ref is set, and React runs a commit's effects before it renders again.
  it('reports it in the task that hydrates, before another event can reach the input', async () => {
    const changes: Changes = []
    const reported: number[] = []
    const Slow = () => {
      React.useLayoutEffect(() => {
        // Long enough that the scheduler leaves what it has left to a later task.
        work(10)
        // Runs when this task ends, which is the soonest that an event could be dispatched.
        queueMicrotask(() => reported.push(changes.length))
      }, [])
      return <Controlled changes={changes} />
    }
    const container = document.createElement('div')
    containers.push(container)
    container.innerHTML = renderToString(<Slow />)
    document.body.append(container)
    container.querySelector<HTMLTextAreaElement>('[data-slot="input"]')!.value = 'hello'

    // Without act, which would run the effects itself: React schedules them as it does in an app.
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    const acting = environment.IS_REACT_ACT_ENVIRONMENT
    environment.IS_REACT_ACT_ENVIRONMENT = false
    try {
      roots.push(hydrateRoot(container, <Slow />))
      await vi.waitFor(() => expect(reported).toHaveLength(1))
    } finally {
      environment.IS_REACT_ACT_ENVIRONMENT = acting
    }

    expect(reported).toEqual([1])
    expect(changes.map((change) => change.value)).toEqual(['hello'])
  })

  it('reads mentions stored as shown in the text that was typed', async () => {
    const changes: Changes = []
    const definition = { kind: 'member', serializer: createPlainTextSerializer('@') }
    const Editor = () => {
      const [value, setValue] = React.useState('')
      return (
        <MentionsInput
          value={value}
          onMentionsChange={(change) => {
            changes.push(change)
            setValue(change.value)
          }}
        >
          <Mention trigger="@" definition={definition} data={data} />
        </MentionsInput>
      )
    }
    const { control } = await hydrate(<Editor />, (input) => {
      input.value = 'ask @ada'
    })

    expect(control.value).toBe('ask @ada')
    expect(changes).toHaveLength(1)
    expect(changes[0].mentions).toMatchObject([{ id: 'ada', display: '@ada', kind: 'member' }])
  })

  it('keeps it in a single-line input', async () => {
    const changes: Changes = []
    const { control } = await hydrate(<Controlled singleLine changes={changes} />, (input) => {
      input.value = 'hello'
    })

    expect(control.localName).toBe('input')
    expect(control.value).toBe('hello')
    expect(changes.map((change) => change.value)).toEqual(['hello'])
  })

  it('reports nothing when the text is as the server rendered it', async () => {
    const changes: Changes = []
    const { control } = await hydrate(<Controlled initial="hello" changes={changes} />, () => {})

    expect(control.value).toBe('hello')
    expect(changes).toEqual([])
  })

  it('reports nothing for a read-only or disabled input, which shows its value again', async () => {
    for (const props of [{ readOnly: true }, { disabled: true }]) {
      const changes: Changes = []
      const { control } = await hydrate(
        <Controlled initial="saved" changes={changes} {...props} />,
        (input) => {
          input.value = 'typed'
        }
      )

      expect(changes).toEqual([])
      expect(control.value).toBe('saved')
    }
  })

  it('reports the text once when the app keeps the old value', async () => {
    const onMentionsChange = vi.fn()
    const element = (
      <MentionsInput value="" onMentionsChange={onMentionsChange}>
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )
    const { control } = await hydrate(element, (input) => {
      input.value = 'hello'
    })

    expect(onMentionsChange).toHaveBeenCalledTimes(1)
    // A controlled input shows what its owner holds.
    expect(control.value).toBe('')
  })
})

describe('a control that shows other text than its value on a client mount', () => {
  it('is not read as an edit', async () => {
    const onMentionsChange = vi.fn()
    // An input that applies its value late, as one that sets it from an effect does.
    const LateInput = ({ value, ...props }: InputComponentProps) => {
      const [shown, setShown] = React.useState('')
      React.useEffect(() => {
        setShown(String(value ?? ''))
      }, [value])
      return <textarea {...props} value={shown} />
    }

    render(
      <MentionsInput
        value="saved text"
        onMentionsChange={onMentionsChange}
        inputComponent={LateInput}
      >
        <Mention trigger="@" data={data} />
      </MentionsInput>
    )

    expect(screen.getByRole('combobox')).toHaveValue('saved text')
    expect(onMentionsChange).not.toHaveBeenCalled()
  })

  it('does not call a suggestionsPortalHost function during server rendering', () => {
    const getHost = vi.fn(() => {
      throw new Error('should not be called on the server')
    })

    expect(() =>
      renderToString(
        <MentionsInput value="" suggestionsPortalHost={getHost}>
          <Mention trigger="@" data={data} />
        </MentionsInput>
      )
    ).not.toThrow()
    expect(getHost).not.toHaveBeenCalled()
  })
})

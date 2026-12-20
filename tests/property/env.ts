// Reads a test setting from the environment. Node runs see process.env; browser
// runs see the variables vitest.browser.config.ts forwards through test.env,
// which Vitest exposes on import.meta.env.

export const PROPERTY_ENV_NAMES = [
  'FC_NUM_RUNS',
  'FC_BROWSER_NUM_RUNS',
  'FC_SEED',
  'FC_PATH',
  'FC_REPLAY_PATH',
  'FC_VERBOSE',
  'PBT_INCLUDE_KNOWN_BUGS',
  'PBT_SHOW_KNOWN_BUGS',
  'PBT_STATS',
] as const

type PropertyEnvName = (typeof PROPERTY_ENV_NAMES)[number]

export const readEnv = (name: PropertyEnvName): string | undefined => {
  const fromProcess = typeof process === 'undefined' ? undefined : process.env[name]
  const fromMeta = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env?.[name]
  const raw = fromProcess ?? (typeof fromMeta === 'string' ? fromMeta : undefined)
  return raw === undefined || raw === '' ? undefined : raw
}

export const readInteger = (name: PropertyEnvName): number | undefined => {
  const raw = readEnv(name)
  if (raw === undefined) {
    return undefined
  }
  const parsed = Number.parseInt(raw, 10)
  return Number.isNaN(parsed) ? undefined : parsed
}

export const isEnabled = (name: PropertyEnvName): boolean => readEnv(name) === '1'

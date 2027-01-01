import { useEffect, useState } from 'react'
import { factoryEffort } from '../domains/factory/effort'
import { z } from 'zod'
import type { AgentId } from '../domains/workspace/agents'
import { personalEndpoint } from '../domains/workspace/identity'

const models = z
  .array(
    z.object({
      id: z.string().min(1).max(120),
      label: z.string().min(1).max(120),
      default: z.boolean(),
      efforts: z.array(z.string().min(1)).optional(),
      defaultEffort: z.string().optional(),
    }),
  )
  .min(1)
type Catalog = { agent: AgentId; items?: z.infer<typeof models> }
const retry = '@retry'

function saved(key: string) {
  try {
    return localStorage.getItem(key) ?? undefined
  } catch {
    return undefined
  }
}

function effortLabel(value: string) {
  return value === 'xhigh'
    ? 'Extra high'
    : value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ')
}

type Defaults = { model: string; effort?: string; locked?: string }
export function useChatModel(agent: AgentId | undefined, workspace: string, defaults?: Defaults, factory = false) {
  const [catalog, setCatalog] = useState<Catalog>()
  const [reload, refresh] = useState(0)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const key = 'span.chat.model.v1.' + workspace + '.' + agent
  const modelChoice = agent && !defaults?.locked ? (choices[key] ?? saved(key)) : undefined
  const id = agent ? (modelChoice ?? defaults?.model ?? '') : ''
  useEffect(() => {
    setCatalog(undefined)
    if (!agent || defaults?.locked) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    let attempts = 0
    const load = async () => {
      try {
        const response = await fetch(personalEndpoint + '/agents/' + agent + '/models', {
          cache: 'no-store',
          signal,
        })
        if (signal.aborted) return
        if (response.status === 202 && ++attempts < 40) {
          timer = window.setTimeout(load, 250)
          return
        }
        if (response.status !== 200) throw Error()
        const items = models.parse(await response.json())
        if (!signal.aborted) setCatalog({ agent, items })
      } catch {
        if (!signal.aborted) setCatalog({ agent })
      }
    }
    void load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [agent, reload, defaults?.locked])
  // The worker checks the pinned model against its own catalog. A remote
  // worker can have a different Codex version from the coordinator.
  const current: Catalog | undefined = defaults?.locked && agent
    ? { agent, items: [{ id, label: defaults.locked, default: false, efforts: defaults.effort ? [defaults.effort] : [] }] }
    : catalog?.agent === agent ? catalog : undefined
  const items = current?.items ?? []
  const selected = items.find((m) => m.id === id)
  const standard = items.find((m) => m.default)
  function reasoning(model: string) {
    const item = model ? items.find((m) => m.id === model) : standard
    const levels = factory ? factoryEffort(item?.efforts ?? []) : (item?.efforts ?? [])
    const value = item?.defaultEffort
    return {
      levels,
      defaultValue: value,
      defaultLabel: value ? effortLabel(value) : 'Default',
      options: [
        { value: '', label: value ? 'Default · ' + effortLabel(value) : 'Default' },
        ...levels.map((level) => ({ value: level, label: effortLabel(level) })),
      ],
    }
  }
  const effort = reasoning(id)
  const effortKey = key + '.effort.' + (id || standard?.id || '')
  const effortChoice = defaults?.locked ? undefined : (choices[effortKey] ?? saved(effortKey))
  const preferred =
    effortChoice ??
    (defaults?.model === id || (factory && defaults?.effort === 'auto') ? defaults?.effort : '')
  const unsupported = factory && preferred && preferred !== 'default' && !effort.levels.includes(preferred)
  const level = preferred && (unsupported || effort.levels.includes(preferred)) ? preferred : ''
  const unavailable = (!!id && !selected) || (agent === 'codex' && !current)
  const effective = !id && factory && level === 'auto'
    ? (items.find((m) => m.id === 'gpt-6.3-astra') ?? standard)
    : standard
  const options = [
    { value: '', label: standard ? 'Default · ' + standard.label : 'Default' },
    ...items.map((m) => ({ value: m.id, label: m.label })),
    ...(!current?.items ? [{ value: retry, label: 'Retry loading models' }] : []),
  ]
  function remember(key: string, value: string) {
    if (!agent) return
    setChoices((previous) => ({ ...previous, [key]: value }))
    try {
      if (factory || value || defaults) localStorage.setItem(key, value)
      else localStorage.removeItem(key)
    } catch {
      // In-memory choices still work when storage is disabled.
    }
  }
  return {
    id,
    // Only explicit composer choices override a saved or queued Intake profile.
    // Empty strings are intentional Default selections, not missing values.
    overrides: { model: modelChoice, effort: effortChoice },
    options,
    choose: (value: string) => (value === retry ? refresh((n) => n + 1) : remember(key, value)),
    reasoning,
    effort: {
      ...effort,
      value: level,
      label: unsupported ? 'Unavailable' : level ? effortLabel(level) : effort.defaultLabel,
      choose: (value: string) => remember(effortKey, value),
    },
    unavailable,
    loading: !current,
    selected,
    label: selected?.label ?? (unavailable ? 'Unavailable' : (effective?.label ?? 'Default')),
    hint:
      unavailable && current
        ? 'Select another model or Default'
        : !current?.items && current
          ? 'Could not load models. Open to retry.'
          : effective && !id
            ? (effective === standard ? 'Default · ' : 'Auto · ') + effective.label
            : undefined,
  }
}

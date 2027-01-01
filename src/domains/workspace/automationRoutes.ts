import { connected, describe, templates, type Automation, type Listing, type Template } from './automation.ts'
import type { SourceId } from './syncReview.ts'
import { agentNames } from './agents.ts'

export type MapState = 'preview' | 'paused' | 'error' | 'active' | 'running'
export const stateLabels = {
  preview: 'Template',
  paused: 'Paused',
  error: 'Needs attention',
  active: 'Active',
  running: 'Running',
}
export const colors = {
  preview: '#ad9bff',
  paused: '#949bb2',
  error: '#ed8898',
  active: '#72d3ac',
  running: '#b599ff',
}
export type Route = {
  id: string
  label: string
  signal: MapState
  inputs: SourceId[]
  output: 'Briefing' | 'Review'
  schedule: string
  rule?: Automation
  template?: Template
  hint: string
}
export function automationRoutes(data: Listing): Route[] {
  if (!data.rules.length)
    return templates.map((t, i) => {
      const schedule = describe({ ...t, weekday: 4 })
      return {
        id: 'template-' + i,
        label: t.name,
        signal: 'preview',
        inputs: t.suggested.length ? t.suggested : data.available.map((s) => s.id),
        output: t.briefing ? 'Briefing' : 'Review',
        schedule,
        template: t,
        hint: 'Set up ' + t.name + ' · ' + schedule,
      }
    })
  return data.rules.map((r) => {
    const c = r.config
    const signal =
      data.active === r.id
        ? 'running'
        : r.last?.error || c.sources.some((s) => !connected(s, data.available))
          ? 'error'
          : c.enabled
            ? 'active'
            : 'paused'
    const schedule = describe(c)
    const output = c.briefing ? 'Briefing' : 'Review'
    return {
      id: 'rule-' + r.id,
      label: c.name,
      signal,
      inputs: c.sources.map((s) => s.id),
      output,
      schedule,
      rule: r,
      hint: [
        c.name,
        agentNames[c.agent],
        r.approval ? 'Needs approval' : stateLabels[signal],
        schedule,
        output,
      ].join(' · '),
    }
  })
}

// Only draw visible inputs. Preview paths use the same connected sources as the template draft.
export function overviewRoutes(data: Listing | undefined, visible: readonly SourceId[]) {
  if (!data) return []
  return automationRoutes(data)
    .map((route) => ({
      ...route,
      inputs: route.inputs.filter(
        (id) => visible.includes(id) && (route.rule || data.available.some((source) => source.id === id)),
      ),
    }))
    .filter((route) => route.inputs.length)
}

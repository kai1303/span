import type { RecordItem, Stage } from '../../workspace.ts'

// GitHub uses Unix seconds. Span status and deployment events use milliseconds.
export type PullFlow = {
  number: number
  title: string
  created: number
  merged: number | null
  sha: string | null
  head?: string
  draft: boolean
  waiting: boolean
  pending: number | null
  requested: number | null
  first: number | null
  approved: number | null
  changes: number
  partial: boolean
}
export type RepoPull = PullFlow & { repo: string }
export type Transitions = Record<string, [number, Stage][]>
export type FlowTask = {
  row: RecordItem
  events: [number, Stage][]
  opened?: number
  started?: number
  age?: number
  cycle?: number
  reopens: number
}
export type Journey = {
  id: string
  pr: RepoPull
  tasks: FlowTask[]
  release?: RecordItem
  team?: string
  pickup?: number
  review?: number
  merge?: number
  deploy?: number
  lead?: number
  pending?: number
}
export const hour = 3600000
export const elapsed = (ms?: number | null) =>
  ms == null
    ? '—'
    : ms === 0
      ? '0m'
      : ms < 60000
        ? '<1m'
        : ms < hour
          ? Math.round(ms / 60000) + 'm'
          : ms < 24 * hour
            ? +(ms / hour).toFixed(1) + 'h'
            : +(ms / (24 * hour)).toFixed(1) + 'd'
export const ref = (pr: RepoPull) => pr.repo + '#' + pr.number

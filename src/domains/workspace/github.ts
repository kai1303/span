export type Selection = {
  repos: string[]
  requests: boolean
  firstReview: boolean
  mergeTime: boolean
  delivery: boolean
  insights: boolean
  people?: boolean
  flow?: boolean
  personal?: boolean
  engineering?: boolean
}
export type GitHubUser = { id: string; login: string }
export type Contribution = {
  number: number
  title: string
  merged: number
  author: GitHubUser
  reviews: { user: GitHubUser; at: number }[]
}
export type PersonalPull = {
  number: number
  title: string
  author: string | null
  mine: boolean
  draft: boolean
  updated: number
  requestedAt: number | null
  requests: number
  decision: string | null
  checks: string | null
  merge: string
}
export type EngineeringActivity = {
  number: number
  mine: boolean
  reviewed: number[]
  earlierReviews: boolean
  decision: string | null
  head: string | null
  state: string | null
  checks: { name: string; state: string }[]
  moreChecks: boolean
}
export type Sample = {
  engineering?: EngineeringActivity[]
  personal?: { pulls: PersonalPull[]; partial: boolean }
  flow?: import('../insights/flowTypes.ts').PullFlow[]
  history?: Contribution[]
  repo: string
  open: number
  merged: number
  waiting: { number: number; title: string; created: number; requests: number }[]
  firstReview: number[]
  mergeTime: number[]
}
export const defaults: Selection = {
  repos: [],
  requests: true,
  firstReview: true,
  mergeTime: true,
  delivery: true,
  insights: true,
  people: false,
}
export function repositoryName(input: string) {
  const name = input
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/i, '')
  const parts = /^([a-z0-9-]{1,39})\/([a-z0-9._-]{1,100})$/i.exec(name)
  if (!parts || /^-|-$/.test(parts[1]) || ['.', '..'].includes(parts[2])) return ''
  return name
}
export function repositoryChoices(recent: string[], selected: string[], input: string) {
  const term = input.trim().toLowerCase()
  const full = repositoryName(input)
  const found = recent.filter((name) => name.toLowerCase().includes(term))
  if (full && !found.some((name) => name.toLowerCase() === full.toLowerCase())) found.unshift(full)
  const chosen = new Set(selected.map((name) => name.toLowerCase()))
  return found.filter((name) => !chosen.has(name.toLowerCase()))
}
export function median(times: number[]) {
  if (!times.length) return null
  const ordered = [...times].sort((a, b) => a - b)
  const mid = Math.floor(ordered.length / 2)
  return ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2
}
export function duration(seconds: number | null) {
  if (seconds === null) return '—'
  if (seconds < 60) return '<1m'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm'
  if (seconds < 86400) return +(seconds / 3600).toFixed(1) + 'h'
  return +(seconds / 86400).toFixed(1) + 'd'
}
export function summarize(samples: Sample[]) {
  const reviews = samples.flatMap((s) => s.firstReview)
  const merges = samples.flatMap((s) => s.mergeTime)
  return {
    waiting: samples
      .flatMap((s) => s.waiting.map((pr) => ({ ...pr, repo: s.repo })))
      .sort((a, b) => a.created - b.created),
    open: samples.reduce((sum, s) => sum + s.open, 0),
    first: duration(median(reviews)),
    reviewed: reviews.length,
    merge: duration(median(merges)),
    merged: merges.length,
  }
}

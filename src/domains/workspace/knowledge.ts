import type { AgentId } from './agents.ts'
import type { Source } from './syncReview.ts'

export const knowledgeApps = ['slack', 'googlemeet', 'notion', 'confluence'] as const
export const knowledgeNames = {
  slack: 'Slack',
  googlemeet: 'Google Meet',
  notion: 'Notion',
  confluence: 'Confluence Cloud',
  documents: 'Span documents',
}
export function canWait(id: string): id is 'slack' | 'googlemeet' {
  return id === 'slack' || id === 'googlemeet'
}

export const relations = {
  custom: 'related to',
  ownedBy: 'owned by',
  supports: 'supports',
  dependsOn: 'depends on',
  blockedBy: 'blocked by',
  committedTo: 'committed to',
  proposed: 'proposed',
  decided: 'decided',
} as const
export type Pattern = { from: string; verb: string; to: string }
export type Decision = {
  status: 'certified' | 'dismissed' | 'pending'
  description: string
  aliases: string[]
}
export type Revision = Decision & { builtin?: string; version: number; at: number; automatic?: boolean }
export type Definition = {
  id: string
  pattern: Pattern
  status: Decision['status']
  examples: Claim[]
  history: Revision[]
}
export function claimRelation(c: Pick<Claim, 'relation' | 'pattern'>) {
  return c.pattern?.verb ?? relations[c.relation]
}
export type Confidence = {
  score: number
  providers: number
  support: number
  recency: number
  citation: number
  review: number
}
export type KnowledgeGap = {
  kind: 'owner' | 'decision' | 'dependency' | 'corroboration' | 'evidence'
  concept?: [string, string]
  record?: string
  claim?: string
}
export type Claim = {
  confidence?: Confidence
  canonicalSubject?: string
  canonicalObject?: string
  validFrom?: string
  validUntil?: string
  temporalStatus?: 'past' | 'current' | 'scheduled'
  superseded?: boolean
  conflict?: boolean
  revision?: string
  pattern?: Pattern
  definition?: Revision
  id: string
  app: keyof typeof knowledgeNames
  title: string
  url: string
  subject: string
  relation: keyof typeof relations
  object: string
  quote: string
  automatic?: boolean
  approved: boolean
  observedAt: number
  subjectId?: string
  objectId?: string
}
type KnowledgeSource = Source & { id: (typeof knowledgeApps)[number] }
export type Selection = {
  agent: AgentId
  sources: KnowledgeSource[]
  documents: string[]
  allDocuments?: boolean
  waiting?: ('slack' | 'googlemeet')[]
}
export type Knowledge = {
  gaps?: KnowledgeGap[]
  automatic?: boolean
  ontology?: Definition[]
  claims: Claim[]
  available: KnowledgeSource[]
  selection: Selection | null
  next: number | null
  last: null | {
    at: number
    error?: string
    processed?: number
    added?: number
    targeted?: number
    revisited?: number
    remaining?: boolean
  }
}
export type KnowledgeChange =
  | {
      path: '/runs'
      method: 'POST'
      body: { selection: Selection; schedule: boolean; rediscover?: boolean; automatic?: boolean }
    }
  | { path: '/schedule'; method: 'DELETE' }
  | { path: `/claims/${string}`; method: 'PATCH'; body: { approve: boolean } }
  | { path: `/ontology/${string}`; method: 'PATCH'; body: Decision }

export function currentClaim(c: Claim) {
  return !c.conflict && (!c.temporalStatus || c.temporalStatus === 'current')
}
export function validity(c: Claim) {
  const status =
    c.temporalStatus === 'scheduled' ? 'Scheduled' : c.temporalStatus === 'past' ? 'Past' : 'Current'
  return [
    status,
    c.validFrom && 'from ' + c.validFrom,
    c.validUntil && (c.superseded && c.temporalStatus === 'past' ? 'replaced on ' : 'until ') + c.validUntil,
  ]
    .filter(Boolean)
    .join(' · ')
}
export const asksTimeline = (text: string) =>
  /\b(history|previous(?:ly)?|before|formerly|used to|was|were|did|changed?|timeline|scheduled|will|as of|20\d\d-\d{2}-\d{2})\b/i.test(
    text,
  )

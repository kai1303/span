import type { ActionReceipt, RecordItem } from '../../workspace.ts'
import { assessment, active, unresolved } from '../delivery/domain.ts'
import { baseline, simulate, type Dependency } from '../delivery/simulation.ts'
import { scenarioEdges } from './scenarioEvidence.ts'
import { deliveryPace } from '../delivery/forecast.ts'
import { recoveryOptions } from './recovery.ts'
import { readGraph } from './verifyRecommendation.ts'
import type { Claim } from './knowledge.ts'
import { knowledgeMap, visibleKnowledge } from './knowledgeMap.ts'
import { knowledgeQuality } from './qualityChecks.ts'
import { deliveryReview, followupId, followupKey, type Observation } from './recommendations.ts'
import type { BriefingInputs } from './home/briefingInputs.ts'
import { dailyBriefing, type Signal } from './home/briefingSignals.ts'

export type Checks = {
  sources?: import('./home/briefingSources.ts').BriefingSources
  rejectionKeys?: Map<string, string>
  calibration?: BriefingInputs['calibration']
  dependencies?: Dependency[]
  matches: Map<string, Observation>
  claims: ActionReceipt[]
  syncVersion?: number
  unavailable: boolean
  timelineMissing: boolean
  checkedAt: number
}
export async function checkActions(
  endpoint: string,
  items: RecordItem[],
  history: ActionReceipt[],
  today: string,
  inputs: BriefingInputs,
  signal: AbortSignal,
): Promise<Checks> {
  const checks: Checks = {
    matches: new Map(),
    claims: [],
    unavailable: false,
    timelineMissing: inputs.missing.includes('graph evidence'),
    checkedAt: Date.now(),
  }
  let raw: Claim[] = []
  if (/\/(personal|ic)$/.test(endpoint)) {
    try {
      const graph = await readGraph(endpoint, signal)
      raw = graph.claims
      checks.sources = graph.sources
      checks.claims = graph.actions
      checks.syncVersion = graph.version
    } catch {
      signal.throwIfAborted()
      checks.unavailable = true
    }
  }
  return matchActions(items, history, today, inputs, raw, checks)
}

// Both the browser and the unattended worker check the same finding identities.
export async function matchActions(
  items: RecordItem[],
  history: ActionReceipt[],
  today: string,
  inputs: BriefingInputs,
  raw: Claim[],
  checks: Checks,
  briefing?: Signal[],
): Promise<Checks> {
  checks.calibration = inputs.calibration
  if (!history.length && !checks.claims.length) return checks
  if (history.some((a) => a.field === 'scenario' && !a.undone))
    checks.dependencies = scenarioEdges(visibleKnowledge(items), inputs.claims, today)
  const candidates: Observation[] = briefing
    ? [...briefing]
    : dailyBriefing(items, today, inputs.claims, inputs.changes, inputs.calibration).flatMap((g) => g.items)
  if (checks.claims.length || history.some((a) => a.field === 'comparison' || a.key.startsWith('Ownership/')))
    candidates.push(...knowledgeQuality(knowledgeMap(items, raw), raw, today).issues)
  const rejections = new Set(history.filter((a) => a.field === 'rejected' && !a.undone).map((a) => a.key))
  if (rejections.size) {
    const identities = new Map<string, string>()
    const alternatives = candidates.flatMap((f) => ('category' in f ? recoveryOptions(f, items, today) : []))
    await Promise.all(
      alternatives.map(async (f) => {
        const identity = followupKey(f)
        const key = f.category + '/' + (await followupId(identity)).slice(0, 32)
        if (rejections.has(key)) identities.set(key + '/' + f.recovery.plan.kind, identity)
      }),
    )
    checks.rejectionKeys = identities
  }
  const keys = new Set([...history, ...checks.claims].map((a) => a.key))
  await Promise.all(
    candidates.map(async (f) => {
      const category = 'check' in f ? f.check : f.category
      const key = category + '/' + (await followupId(followupKey(f))).slice(0, 32)
      if (keys.has(key)) checks.matches.set(key, f)
    }),
  )
  return checks
}

type State = 'Rejected' | 'Resolved' | 'Follow up' | 'Monitoring' | 'Unverified' | 'Undone' | 'Superseded'
export type Outcome = {
  receipt: ActionReceipt
  row?: RecordItem
  subject?: RecordItem
  title: string
  ownerName?: string
  state: State
  detail: string
  canUndo: boolean
  syncVersion?: number
}

export function outcomes(
  items: RecordItem[],
  history: ActionReceipt[],
  today: string,
  now: number,
  checks?: Checks,
): Outcome[] {
  const visible = visibleKnowledge(items)
  const index = new Map(visible.map((r) => [r.id, r]))
  const latest = new Set<string>()
  const pendingReviews = new Set<string>()
  return [...history, ...(checks?.claims ?? [])]
    .sort((a, b) => b.at - a.at || b.id - a.id)
    .map((a) => {
      const category = a.key.split('/')[0]
      const row = a.record && a.field !== 'claim' ? index.get(a.record) : undefined
      const source = row?.kind === 'meeting' ? index.get(row.sourceId ?? '') : row
      const match = checks?.matches.get(a.key)
      const title =
        row?.title ??
        a.label ??
        match?.title ??
        (a.field === 'comparison'
          ? 'Duplicate comparison'
          : a.field === 'rejected'
            ? category + ' suggestion'
            : a.field === 'claim'
              ? category + ' · Graph claim' + (a.record ? ' ' + a.record.slice(0, 8) : '')
              : category + ' · ' + (a.record?.slice(0, 8) || 'Record unavailable'))
      const canUndo =
        !a.undone &&
        (a.field === 'rejected' ||
          (a.field === 'claim'
            ? !!a.record && checks?.syncVersion !== undefined
            : !!row &&
              a.updated === row.updated &&
              (!Array.isArray(a.before) ||
                a.before.every((edit) => index.get(edit.id)?.updated === edit.updated))))
      const result = (state: State, detail: string): Outcome => ({
        receipt: a,
        row,
        subject: source,
        title,
        ownerName: a.field === 'owner' && a.after ? index.get(a.after)?.title : undefined,
        state,
        detail,
        canUndo,
        syncVersion: a.field === 'claim' ? checks?.syncVersion : undefined,
      })
      if (a.undone)
        return result(
          'Undone',
          a.field === 'rejected'
            ? 'This rejection no longer affects suggestions.'
            : 'The approved change was reversed.',
        )
      if (a.field === 'rejected')
        return result('Rejected', 'Feedback saved. No changes were made to your records.')
      const key = a.key + '/' + a.field
      if (a.field !== 'claim' && latest.has(key))
        return result('Superseded', 'A newer action covers this finding.')
      latest.add(key)
      if (a.field === 'claim' || a.field === 'comparison') {
        if (
          !checks ||
          checks.unavailable ||
          (category === 'Decision' && checks.timelineMissing) ||
          (a.field === 'claim' && !a.record)
        )
          return result('Unverified', 'The original evidence is unavailable. Check the knowledge sources.')
        if (match)
          return result(
            'Follow up',
            a.field === 'comparison'
              ? 'Similar entries still exist. Review their connections before consolidating.'
              : 'Other evidence still raises this finding. Review the remaining claims.',
          )
        return result('Resolved', 'The check no longer flags this finding.')
      }
      if (!row) return result('Unverified', 'The affected record is no longer available.')
      if (a.field === 'scenario') {
        if (row.status === 'Completed') return result('Resolved', 'The project is complete.')
        if (row.status === 'Canceled') return result('Unverified', 'The project was canceled.')
        if (match || (row.target && row.target <= today))
          return result('Follow up', 'Delivery is still at risk. Review the revised plan.')
        if (!checks?.dependencies || checks.timelineMissing)
          return result('Unverified', 'Waiting for current dependency evidence.')
        try {
          const { after, affected } = simulate(
            visible,
            checks.dependencies,
            baseline(row),
            today,
            checks.calibration,
          )
          if (after.own.late || after.measured.stalled || after.gap)
            return result('Follow up', 'The current pace or a dependency still puts delivery at risk.')
          if (affected.some((p) => p.after.late))
            return result('Follow up', 'Downstream work may still miss its deadline. Review dependent dates.')
        } catch {
          return result('Unverified', 'Review the dependency chain before checking the plan again.')
        }
        return result('Monitoring', 'Tracking delivery against the approved plan.')
      }
      if (a.field === 'owner')
        return row.owner && index.has(row.owner)
          ? result('Resolved', 'Owner confirmed · ' + index.get(row.owner)!.title)
          : result('Follow up', 'Ownership is missing again. Assign a new owner.')
      if (a.field === 'status') {
        if (!checks || checks.timelineMissing) return result('Unverified', 'Waiting for decision evidence.')
        return match || row.status !== 'Canceled'
          ? result('Follow up', 'Review the decision again. Its status or evidence changed.')
          : result('Resolved', 'Decision canceled. The original conflict is no longer flagged.')
      }
      if (a.field === 'created' && row.kind === 'risk' && !unresolved(row, visible)) {
        if (!checks || checks.timelineMissing)
          return result('Unverified', 'The risk is closed. Waiting for the original blocker check.')
        if (match)
          return result(
            'Follow up',
            'The risk is closed, but the source still reports a blocker. Review the evidence.',
          )
      }
      if (source?.kind === 'incident' && source.incident?.resolvedAt != null)
        return result('Resolved', 'Service recovery was recorded on the incident.')
      if (source?.status === 'Completed') return result('Resolved', 'The linked work is complete.')
      if (source?.kind === 'risk' && !unresolved(source, visible))
        return result('Resolved', 'The risk is closed or its upstream project is complete.')
      if (
        source?.kind === 'project' &&
        category === 'Risk' &&
        !match &&
        !assessment(source, visible, today).signals.some((s) => s.subject === source)
      ) {
        const pace = deliveryPace(source, visible, today, checks?.calibration)
        if (pace === 'on pace') return result('Resolved', 'The current scope fits the measured pace.')
        if (!pace) {
          if (row.kind === 'meeting' && row.title.startsWith(deliveryReview + ' · '))
            return result('Unverified', 'There is no longer enough evidence to verify the delivery forecast.')
          return result('Resolved', 'The project is no longer flagged by this check.')
        }
      }
      if (row.kind === 'meeting') {
        if (row.sourceId && !source) return result('Unverified', 'The original record is unavailable.')
        if (!active(row) || Date.parse(row.start + 'T' + row.time) + (row.minutes ?? 15) * 60000 <= now)
          return result(
            'Follow up',
            'The review ended or was canceled. Confirm the outcome and update the original record.',
          )
        pendingReviews.add(a.key)
        return result('Monitoring', 'Check again after the review on ' + row.start + ' at ' + row.time + '.')
      }
      if (pendingReviews.has(a.key)) return result('Monitoring', 'A review is scheduled for this finding.')
      if (row.status === 'Canceled')
        return result(
          'Follow up',
          'The commitment was canceled. Confirm that the recipient no longer needs it.',
        )
      if (!row.target || row.target <= today)
        return result(
          'Follow up',
          row.kind === 'risk'
            ? 'The risk remains open. Confirm mitigation or escalate it.'
            : 'Delivery is still unconfirmed. Check with the owner and record the result.',
        )
      return result('Monitoring', 'The work remains open. Check again by ' + row.target + '.')
    })
}

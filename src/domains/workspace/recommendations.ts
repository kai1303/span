import { moveDay } from '../../design-system/dates.ts'
import { active } from '../delivery/domain.ts'
import type { RecordItem } from '../../workspace.ts'
import type { Signal } from './home/briefingSignals.ts'
import type { Finding } from './qualityChecks.ts'
import type { Claim } from './knowledge.ts'

export type Observation = Signal | Finding
export type Plan = { steps: string } & (
  | { kind: 'date'; row: RecordItem; target: string; minimum?: string; prerequisite?: string }
  | { kind: 'assign'; row: RecordItem; suggested?: string }
  | { kind: 'retire'; decisions: RecordItem[] }
  | { kind: 'dismiss'; claims: Claim[] }
  | { kind: 'compare'; finding: Finding }
  | { kind: 'calendar'; title: string; day: string; source?: RecordItem; deadline?: string }
  | { kind: 'register'; title: string; subject?: RecordItem; upstream?: RecordItem }
)

export const deliveryReview = 'Delivery review'
export const eligibleOwner = (r: RecordItem) => r.kind === 'person' || r.kind === 'stakeholder'

// A commitment and its recovery preview use the same known prerequisite dates.
export function deliveryDate(
  signal: Signal,
  row: RecordItem,
  rows: Map<string, RecordItem>,
  today: string,
): Plan | undefined {
  const roots = signal.impact?.roots.flatMap((p) => p.ids) ?? []
  const path = signal.impact?.affected.find((p) => p.id === row.id)
  const upstream = [...roots, ...(path?.ids ?? [])]
    .map((k) => rows.get(k))
    .filter(
      (r): r is RecordItem =>
        r?.kind === 'project' && active(r) && !!r.target && r.target > row.target && r.id !== row.projectId,
    )
    .sort((a, b) => b.target.localeCompare(a.target))[0]
  if (!upstream && row.target >= today) return
  const minimum = upstream ? moveDay(upstream.target, 1) : today
  const target = [row.start, moveDay(today, 1), minimum].sort().at(-1)!
  return {
    kind: 'date',
    row,
    target,
    minimum,
    ...(upstream ? { prerequisite: upstream.target } : {}),
    steps:
      'Propose ' +
      target +
      ' for “' +
      row.title +
      '”' +
      (upstream
        ? ' after ' + upstream.title + ' is due on ' + upstream.target
        : ' because delivery is overdue') +
      '. ' +
      (row.owner ? 'Confirm the date with the owner.' : 'This commitment has no owner yet.'),
  }
}

// Actions are selected from trusted finding types and record IDs. Never execute source text.
export function recommend(f: Observation, today: string, items: RecordItem[]): Plan {
  function calendar(label: string, steps: string, source?: RecordItem, day = today, deadline?: string): Plan {
    return { kind: 'calendar', title: (label + ' · ' + f.title).slice(0, 500), day, source, steps, deadline }
  }
  function owner(row?: RecordItem, suggested?: string): Plan {
    if (row && !row.owner && items.some(eligibleOwner)) {
      return {
        kind: 'assign',
        row,
        suggested: items.find((r) => r.id === suggested && eligibleOwner(r))?.id,
        steps: 'Assign a maintainer directly on the saved record. Choose the new owner before approval.',
      }
    }
    return calendar(
      'Ownership review',
      'Reserve 15 minutes in Span to identify a maintainer. No owner will be inferred.',
      row,
    )
  }
  const dismiss: Plan = {
    kind: 'dismiss',
    claims: f.claims,
    steps: 'Dismiss one incorrect source claim. The original source and saved records stay unchanged.',
  }
  if ('check' in f) {
    switch (f.check) {
      case 'Ownership':
        return owner(f.entries[0]?.row)
      case 'Duplicates':
        return {
          kind: 'compare',
          finding: f,
          steps:
            'Compare identifiers, owners and shared connections in the current graph. Keep the entries separate.',
        }
      case 'Conflicts':
        return dismiss
      case 'Age':
        return {
          ...dismiss,
          steps:
            'Remove a link only if you have verified it is outdated. Age alone does not mean it expired.',
        }
    }
  }
  if (f.recovery) return f.recovery.plan
  const row = f.records[0]
  switch (f.category) {
    case 'Risk': {
      if (f.forecast) {
        const forecast = f.forecast
        const purpose =
          forecast.kind === 'stall'
            ? 'identify what stopped delivery and agree on the next task'
            : 'check capacity and decide whether to defer ' +
              forecast.scopeGap +
              (forecast.scopeGap === 1 ? ' task' : ' tasks')
        return calendar(
          deliveryReview,
          'Reserve 15 minutes in Span to ' + purpose + ' by ' + forecast.target + '.',
          row,
          today,
          forecast.target,
        )
      }
      if (row?.kind === 'incident' && f.id === 'Risk:' + row.id) {
        const cause = f.impact?.roots.find((r) => r.recordedCause)
        return calendar(
          'Incident recovery',
          'Reserve 15 minutes to ' +
            (cause
              ? 'compare error rates before and after ' + cause.title + ' and review rollback readiness'
              : 'check the incident timeline and identify the triggering change') +
            '. Verify recovery on ' +
            (f.impact?.affected
              .filter((r) => r.kind === 'service')
              .slice(0, 3)
              .map((r) => r.title)
              .join(', ') || 'the affected service') +
            '.',
          row,
        )
      }
      if (row?.kind === 'risk' && f.id === 'Risk:' + row.id) {
        const target = row.start > today ? row.start : today
        if (row.target === target)
          return calendar(
            'Risk review',
            'Reserve 15 minutes in Span to review mitigation and next steps.',
            row,
            target,
          )
        return {
          kind: 'date',
          row,
          target,
          steps: 'Move the risk review to ' + target + ' while keeping the risk open.',
        }
      }
      const link = f.claims.find((c) => c.relation === 'blockedBy' || c.relation === 'dependsOn')
      if (link) {
        const subject = f.records.find((r) => r.id === link.subjectId)
        const upstream = f.records.find(
          (r) =>
            r.id === link.objectId &&
            r.kind === 'project' &&
            r.id !== subject?.id &&
            r.id !== subject?.projectId,
        )
        return {
          kind: 'register',
          title: f.title.slice(0, 500),
          subject,
          upstream,
          steps: 'Add this blocker to the risk register with a review date and its known dependencies.',
        }
      }
      return calendar(
        'Recovery checkpoint',
        'Reserve 15 minutes in Span to review the missed milestone and recovery plan.',
        row,
      )
    }
    case 'Ownership': {
      if (row && !row.owner) return owner(row, f.claims.find((c) => c.temporalStatus !== 'past')?.objectId)
      return calendar(
        'Handoff review',
        'Reserve 15 minutes in Span for the handoff (' + f.context + ') to check open work and deadlines.',
        row,
      )
    }
    case 'Decision': {
      const decisions = f.records.filter((r) => r.kind === 'decision' && r.status !== 'Canceled')
      if (new Set(decisions.map((r) => r.id)).size === 2)
        return {
          kind: 'retire',
          decisions,
          steps:
            'Choose the superseded decision to mark Canceled. The other decision and both rationales stay intact.',
        }
      return dismiss
    }
    case 'Commitment': {
      if (row?.kind === 'commitment' && row.target) {
        if (f.impact?.cycle || f.impact?.limited)
          return calendar(
            'Dependency review',
            'Verify the incomplete or circular dependency path before changing delivery.',
            row,
          )
        const date = deliveryDate(f, row, new Map(items.map((r) => [r.id, r])), today)
        if (date) return date
      }
      const day = f.day && f.day > today ? moveDay(f.day, -1) : today
      return calendar(
        'Delivery check',
        'Reserve 15 minutes in Span to check delivery readiness for the ' + f.day + ' deadline.',
        row,
        day,
        f.day,
      )
    }
  }
}
// A renamed or completed task still belongs to the same finding. A later handoff is a new event.
export function followupKey(f: Observation) {
  return JSON.stringify([
    'check' in f ? 'quality' : 'briefing',
    // Recovery dates and meetings share the target record's follow-up and duplicate guard.
    'recovery' in f && f.recovery && f.recovery.plan.kind !== 'assign'
      ? f.category + ':' + f.records[0].id
      : f.id,
    'category' in f && f.category === 'Ownership' ? [f.day, f.context] : null,
  ])
}

export async function followupId(key: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return (
    Array.from(new Uint8Array(bytes, 0, 16), (n) => n.toString(16).padStart(2, '0')).join('') + '-followup'
  )
}

export function evidenceVersion(f: Observation) {
  return JSON.stringify([
    followupKey(f),
    f.title,
    f.detail,
    'records' in f
      ? [f.context, f.day, f.records.map((r) => [r.id, r.updated])]
      : f.entries.map((e) => [e.id, e.label, e.row?.updated]),
    f.claims,
    'records' in f ? [f.impact, f.forecast, f.recovery?.parentId, f.recovery?.plan.steps] : null,
  ])
}

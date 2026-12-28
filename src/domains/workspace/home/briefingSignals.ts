import { dateKey, moveDay, parseDay } from '../../../design-system/dates.ts'
import type { RecordItem } from '../../../workspace.ts'
import { active, assessment } from '../../delivery/domain.ts'
import { deliveryForecast, forecastSummary, type DeliveryForecast } from '../../delivery/forecast.ts'
import { riskRegister } from '../../delivery/risks/riskReview.ts'
import { currentClaim, type Claim } from '../knowledge.ts'
import { visibleKnowledge } from '../knowledgeMap.ts'
import { usableClaims } from '../reviewedKnowledge.ts'
import { impactIndex, openIncident, type Impact } from './impactAnalysis.ts'
import type { Recovery } from '../recovery.ts'
import { decisionConflicts, type BriefingEvidence } from './decisionConflicts.ts'

export type Handoff = { id: string; before: string; after: string; at: number }
export const categories = ['Risk', 'Ownership', 'Decision', 'Commitment'] as const
export type Signal = BriefingEvidence & {
  category: (typeof categories)[number]
  id: string
  context: string
  day?: string
  rank: number
  forecast?: DeliveryForecast
  impact?: Impact
  recovery?: Recovery
}
const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && dateKey(parseDay(day)) === day
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

// A start date, last edit or observation time is never a deadline.
function deadline(c: Claim) {
  const match = /\b(?:by|due(?: on)?|no later than)\s+(\d{4}-\d{2}-\d{2})\b/i.exec(c.quote)
  return match && validDay(match[1]) && c.quote.match(/\d{4}-\d{2}-\d{2}/g)?.length === 1
    ? match[1]
    : undefined
}

export function dailyBriefing(
  items: RecordItem[],
  today: string,
  raw: Claim[],
  changes: Handoff[],
  calibration?: import('../../delivery/calibration.ts').Calibration,
) {
  const visible = visibleKnowledge(items)
  const records = new Map(visible.map((r) => [r.id, r]))
  const timeline = usableClaims(visible, raw, true)
  const claims = timeline.filter(
    (c) =>
      currentClaim(c) &&
      !c.superseded &&
      (!c.validFrom || c.validFrom <= today) &&
      (!c.validUntil || c.validUntil > today),
  )
  const since = moveDay(today, -6),
    until = moveDay(today, 7)
  const signals = new Map<string, Signal>()
  const flaggedProjects = new Set<string>()
  const rows = (...ids: (string | undefined)[]) =>
    [...new Set(ids)].flatMap((id) => (id && records.has(id) ? [records.get(id)!] : []))
  const name = (id?: string) => (id ? records.get(id)?.title : '')
  const context = (r: RecordItem) => [name(r.projectId), name(r.owner)].filter(Boolean).join(' · ')
  function add(
    category: Signal['category'],
    id: string,
    info: BriefingEvidence,
    context: string,
    rank = 1,
    day?: string,
  ) {
    const identity = category + ':' + id
    const prior = signals.get(identity)
    if (prior) {
      for (const c of info.claims) if (!prior.claims.includes(c)) prior.claims.push(c)
      return
    }
    signals.set(identity, { ...info, id: identity, category, context, rank, day })
  }

  for (const { item, project, upstream, dependency, open, severity, overdue } of riskRegister(
    visible,
    today,
  )) {
    if (!open || (project && !active(project))) continue
    const reason = dependency
      ? 'Blocked by ' + (upstream?.title || 'an external dependency')
      : severity + ' risk'
    add(
      'Risk',
      item.id,
      {
        title: item.title,
        detail: [reason, overdue ? 'Review overdue' : '', context(item)].filter(Boolean).join(' · '),
        records: rows(item.id, item.projectId, upstream?.id),
        claims: [],
      },
      [severity, project?.title].filter(Boolean).join(' · '),
      severity === 'Critical' ? 0 : overdue || severity === 'High' ? 1 : 3,
      item.target || undefined,
    )
  }
  for (const row of visible) {
    if (!active(row)) continue
    if (openIncident(row)) {
      const incident = row.incident!
      const service = records.get(incident.serviceId)
      if (service?.kind === 'service' && active(service))
        add(
          'Risk',
          row.id,
          {
            title: row.title,
            detail: 'Open production incident on ' + service.title + '. Confirm recovery before closing it.',
            records: [row, service],
            claims: [],
          },
          incident.severity + ' · ' + service.title,
          incident.severity === 'SEV1' ? 0 : 2,
        )
    }
    if (row.kind === 'project') {
      const issue = assessment(row, visible, today).signals.find((s) => s.subject === row)
      if (issue) flaggedProjects.add(row.id)
      const forecast = deliveryForecast(row, visible, today, calibration)
      if (issue || forecast) {
        const slip = forecast?.kind === 'delay' && forecast.slipDays
        const warning =
          forecast?.kind === 'stall'
            ? 'Pace stalled'
            : slip
              ? 'Forecast · ' + slip + (slip === 1 ? ' day late' : ' days late')
              : 'Delay forecast'
        add(
          'Risk',
          row.id,
          {
            title: row.title,
            detail: [issue && issue.reason + ' · ' + issue.level, forecast && forecastSummary(forecast)]
              .filter(Boolean)
              .join('. '),
            claims: [],
            records: [row],
          },
          issue?.level ?? warning,
          issue?.level === 'Off track' || (forecast && row.target <= until) ? 1 : 2,
          row.target || undefined,
        )
        if (forecast) signals.get('Risk:' + row.id)!.forecast = forecast
      }
    }
    if (row.kind === 'commitment' && validDay(row.target) && row.target <= until) {
      const late = row.target < today
      add(
        'Commitment',
        row.id,
        {
          title: row.title,
          detail: [row.health, context(row), 'Due ' + row.target].filter(Boolean).join(' · '),
          records: rows(row.id, row.projectId),
          claims: [],
        },
        [late ? 'Overdue' : '', context(row)].filter(Boolean).join(' · '),
        late ? 0 : 1,
        row.target,
      )
    }
  }
  for (const c of claims) {
    const subject = c.subjectId ? records.get(c.subjectId) : undefined
    const object = c.objectId ? records.get(c.objectId) : undefined
    if (
      c.relation === 'dependsOn' &&
      subject &&
      active(subject) &&
      object?.kind === 'project' &&
      active(object)
    ) {
      const upstream = signals.get('Risk:' + object.id)
      const conflict =
        subject.kind !== 'risk' &&
        validDay(subject.target) &&
        validDay(object.target) &&
        object.target > subject.target
      if (conflict || flaggedProjects.has(object.id))
        add(
          'Risk',
          JSON.stringify(['dependency', subject.id, object.id]),
          {
            title: subject.title + ' depends on ' + object.title,
            detail: conflict
              ? 'The upstream target of ' +
                object.target +
                ' falls after ' +
                subject.title +
                ' is due on ' +
                subject.target +
                '.'
              : upstream!.detail + '. Check the downstream impact before changing dates.',
            records: [subject, object],
            claims: [c],
          },
          'Upstream risk',
          2,
          object.target || undefined,
        )
    }
    if (c.relation === 'blockedBy' && (!subject || active(subject)) && (!object || active(object))) {
      const risk = object?.kind === 'risk' ? object : subject?.kind === 'risk' ? subject : undefined
      if (risk && !signals.has('Risk:' + risk.id)) continue
      add(
        'Risk',
        risk?.id ?? JSON.stringify([c.subjectId || key(c.subject), c.objectId || key(c.object)]),
        {
          title: c.subject + ' is blocked by ' + c.object,
          detail: 'Confirm the blocker and agree on the next step.',
          records: rows(c.subjectId, c.objectId),
          claims: [c],
        },
        'Blocked',
        1,
      )
    }
    if (c.relation === 'committedTo') {
      if (object?.kind === 'commitment' && (!active(object) || object.target)) {
        const due = deadline(c)
        if ((!due || due === object.target) && (!object.owner || object.owner === c.subjectId))
          signals.get('Commitment:' + object.id)?.claims.push(c)
        continue
      }
      const day = deadline(c)
      if (day && day >= today && day <= until && (!object || active(object)))
        add(
          'Commitment',
          JSON.stringify([key(c.subject), key(c.object), day]),
          {
            title: c.object,
            detail: c.subject + ' committed to this by ' + day + '.',
            claims: [c],
            records: rows(c.objectId),
          },
          c.subject,
          1,
          day,
        )
    }
  }
  const saved = new Map<string, Handoff>()
  for (const h of changes) {
    const row = records.get(h.id)
    const day = dateKey(new Date(h.at))
    if (
      !row ||
      !active(row) ||
      !validDay(day) ||
      day < since ||
      day > today ||
      (row.owner || '') !== h.after ||
      h.before === h.after
    )
      continue
    const from = h.before ? name(h.before) : 'Unassigned',
      to = h.after ? name(h.after) : 'Unassigned'
    if (!from || !to) continue
    saved.set(row.id, h)
    add(
      'Ownership',
      row.id,
      { title: row.title, detail: 'Saved owner changed on ' + day + '.', records: [row], claims: [] },
      from + ' → ' + to,
      0,
      day,
    )
  }
  for (const c of claims) {
    if (c.relation !== 'ownedBy' || !c.validFrom || c.validFrom < since || c.validFrom > today) continue
    const id = c.subjectId || 'name:' + key(c.subject)
    if (c.subjectId && !active(records.get(c.subjectId)!)) continue
    const prior = timeline.find(
      (p) =>
        p.relation === 'ownedBy' &&
        p.temporalStatus === 'past' &&
        p.validUntil === c.validFrom &&
        (p.subjectId || 'name:' + key(p.subject)) === id &&
        (p.objectId && c.objectId ? p.objectId !== c.objectId : key(p.object) !== key(c.object)),
    )
    if (!prior) continue
    const handoff = c.subjectId && saved.get(c.subjectId)
    if (
      handoff &&
      (handoff.before !== prior.objectId ||
        handoff.after !== c.objectId ||
        dateKey(new Date(handoff.at)) !== c.validFrom)
    )
      continue
    add(
      'Ownership',
      id,
      {
        title: c.subject,
        detail: 'Ownership transferred on ' + c.validFrom + '.',
        records: rows(c.subjectId),
        claims: [prior, c],
      },
      prior.object + ' → ' + c.object,
      0,
      c.validFrom,
    )
  }
  for (const [id, conflict] of decisionConflicts(records, claims))
    add(
      'Decision',
      id,
      conflict,
      conflict.claims[0]?.relation === 'decided'
        ? conflict.claims[0].subject
        : conflict.claims.length
          ? 'Reported conflict'
          : 'Possible conflict',
    )

  const analyze = impactIndex(visible, claims, today)
  for (const signal of signals.values()) signal.impact = analyze(signal)

  return categories.map((category) => ({
    category,
    items: [...signals.values()]
      .filter((s) => s.category === category)
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (category === 'Ownership'
            ? (b.day || '').localeCompare(a.day || '')
            : (a.day || '~').localeCompare(b.day || '~')) ||
          a.title.localeCompare(b.title),
      ),
  }))
}

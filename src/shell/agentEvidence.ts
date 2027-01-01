import { scenarioQuestion } from './scenarioQuestion.ts'
import { signalEvidence, type ImpactPath } from '../domains/workspace/home/impactAnalysis.ts'
import { rankedActions, actionRationale, rankingEvidence } from '../domains/workspace/learning.ts'
import { managementOverview } from '../domains/workspace/home/management.ts'
import { dailyBriefing } from '../domains/workspace/home/briefingSignals.ts'
import { matchingExcerpts } from '../domains/workspace/graphRetrieval.ts'
import { asksTimeline } from '../domains/workspace/knowledge.ts'
import { visibleKnowledge } from '../domains/workspace/knowledgeMap.ts'
import { claimEvidence, usableClaims } from '../domains/workspace/reviewedKnowledge.ts'
import { hasWorkflow } from '../collections/filters.ts'
import { agentContext, currentArticle, scopedRows, type AgentSource } from './agentContext.ts'
import { describe, pageFacts } from './agentFacts.ts'
import { agentGraph, allowTraversal } from './agentGraph.ts'
import { attachedTrace, resolveMentions } from './agentEntities.ts'
import { routeFor } from './navigation.ts'
import { identifier } from '../editor/identifier.ts'
import { isOneOnOne } from '../domains/people/domain.ts'
import type { Relation } from '../domains/workspace/knowledgeGraph.ts'
import { names, type RecordItem } from '../workspace.ts'

export const asksForecast = (question: string) =>
  /\b(?:forecasts?|early warnings?|projected delays?|delivery risks?|slip(?:ping)?)\b/i.test(question)

function candidates(source: AgentSource) {
  const { page, item, items, today } = source
  const rows = scopedRows(source)
  if (item) {
    if (page.memberTab && page.memberTab !== 'overview') return rows
    return rows.filter(
      (r) => r.kind !== 'growth' && (!isOneOnOne(r) || item.kind === 'person' || item.kind === 'stakeholder'),
    )
  }
  if (source.view?.rows) return rows
  if (page.key === 'home') {
    return [
      ...new Set([
        ...rows,
        ...items.filter(
          (r) =>
            r.kind === 'project' ||
            r.kind === 'objective' ||
            r.kind === 'person' ||
            r.pinned ||
            (r.kind === 'meeting' && r.start === today) ||
            r.focusDate === today,
        ),
      ]),
    ]
  }
  if (page.key === 'calendar') return [...rows, ...items.filter((r) => r.kind === 'issue' && r.focusDate)]
  return rows
}

// Additional graph nodes carry identity and workflow metadata only.
function reference(row: RecordItem, page: AgentSource['page']) {
  return {
    code: identifier(row),
    href: '#/' + routeFor(row, page),
    type: names[row.kind],
    title: row.title.slice(0, 240),
    status: hasWorkflow(row.kind) ? row.status : undefined,
    severity: row.incident?.severity,
    outcome: row.deployment?.outcome,
    environment: row.incident?.environment ?? row.deployment?.environment,
  }
}

// Project only the attached view, at send time. Never serialize the workspace or raw navigation state.
export function evidence(source: AgentSource, question: string, mentions: string[] = []) {
  const scope = agentContext(source)
  if (!scope) return
  const article = currentArticle(source)?.snapshot(question)
  const { page, today, item } = source
  const details = describe(source)
  const selected = resolveMentions(source, mentions)
  const trace = source.briefing ? undefined : attachedTrace(source, question, selected)
  // The trace already has an approved graph and an exact set of records. Reuse
  // both so unrelated matches cannot displace a step or expand a private view.
  const briefing =
    source.briefing &&
    (page.key === 'home' || (page.key === 'inbox' && source.view?.layout === 'Daily briefing')) &&
    !item
      ? dailyBriefing(
          source.items,
          today,
          source.claims ?? [],
          source.briefing.changes,
          source.briefing.calibration,
        )
      : undefined
  const scenario = briefing && scenarioQuestion(source, question)
  const asked = question.toLowerCase()
  const forecastQuery = asksForecast(question)
  const priorities =
    briefing &&
    page.key === 'home' &&
    source.role !== 'ic' &&
    !scenario &&
    !forecastQuery &&
    /priorit|act on first|focus on|most important/i.test(question)
      ? managementOverview(
          briefing.flatMap((g) => g.items),
          today,
          source.preferences?.followups,
        ).priorities.slice(0, 4)
      : undefined
  const highlights =
    priorities?.map((p) => p.signal) ??
    briefing?.flatMap((g) => {
      if (scenario) return []
      const candidates = forecastQuery ? g.items.filter((s) => s.forecast) : g.items
      const match = candidates.find((s) => s.title.length >= 4 && asked.includes(s.title.toLowerCase()))
      return match ? [match] : candidates.slice(0, forecastQuery ? 3 : 1)
    })
  const scopeRows = trace
    ? trace.rows
    : highlights
      ? [...new Set(highlights.flatMap((s) => s.records))]
      : candidates(source)
  const { rows, scoped, edges, claims, anchors } = trace
    ? {
        ...trace.graph,
        rows: [...new Set([...selected, ...trace.rows])],
        scoped: new Set(selected),
        anchors: new Set<string>(),
      }
    : agentGraph(source, question, selected, scopeRows)
  const view = source.view
  const positions =
    !trace && !item && view?.rows ? new Map(scopeRows.map((r, i) => [r.id, i + 1])) : undefined
  const records: (Record<string, unknown> & { node: number })[] = []
  const relationships: { from: number; relation: Relation; to: number }[] = []
  // A generic match against a document title (e.g. "Team") is not
  // evidence that its unrelated quotes answer a Knowledge question.
  const quoteAnchors =
    page.key === 'knowledge' && !item && !trace ? new Set(selected.map((r) => r.id)) : anchors
  const pathEvidence = (p: ImpactPath) => ({
    reason: p.reason,
    recordedCause: p.recordedCause || undefined,
    path: p.path.join(' → ').slice(0, 180),
    title: p.title.slice(0, 80),
    owner: p.owner?.slice(0, 60),
    due: p.target,
  })
  const quotes = highlights && [...new Map(highlights.flatMap(signalEvidence).map((c) => [c.id, c])).values()]
  const reviewed = quotes
    ? claimEvidence(quotes, new Set(), question, new Set(quotes.map((c) => c.id)))
    : claimEvidence(claims, quoteAnchors, question, trace?.citations ?? view?.selectedClaimId, trace?.steps)
  if (
    !reviewed.length &&
    !trace &&
    !item &&
    !selected.length &&
    !view?.selectedClaimId &&
    !view?.filters?.length &&
    !view?.summary?.selectedSection &&
    page.key === 'knowledge'
  ) {
    reviewed.push(...claimEvidence(claims, quoteAnchors, question, matchingExcerpts(claims, question)))
  }
  if (!briefing && asksTimeline(question) && allowTraversal(source) && source.claims?.length) {
    const dated = usableClaims(visibleKnowledge(source.items), source.claims, true).filter(
      (c) => c.temporalStatus,
    )
    const focus = new Set([...quoteAnchors, ...selected.map((r) => r.id)])
    if (item) focus.add(item.id)
    const origin = trace?.snapshot.origin
    const names = origin ? [origin.title, ...(origin.aliases ?? [])] : []
    // Once a trace resolves a subject, a shared destination in the question
    // (such as Production) must not pull in other subjects' timelines.
    const historical = claimEvidence(
      dated,
      focus,
      origin ? names.join(' ') : question,
      undefined,
      trace?.steps,
    )
    const asOf = question.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
    if (asOf) {
      const covers = (c: (typeof historical)[number]) =>
        !!c.validFrom && c.validFrom <= asOf && (!c.validUntil || c.validUntil > asOf)
      historical.sort((a, b) => Number(covers(b)) - Number(covers(a)))
    }
    // Include both ends of a transition before duplicate citations from other apps.
    const seen = new Set<string>()
    const timeline = historical.filter((c) => {
      const key = JSON.stringify([c.subject, c.pattern, c.relation, c.object, c.validFrom, c.validUntil])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const evidenceKey = (c: (typeof historical)[number]) => JSON.stringify([c.app, c.url, c.title, c.quote])
    const added = new Set(timeline.map(evidenceKey))
    reviewed.splice(0, reviewed.length, ...timeline, ...reviewed.filter((c) => !added.has(evidenceKey(c))))
  }
  const knowledge: typeof reviewed = []
  const context = {
    today,
    graphTrace: trace?.snapshot,
    domain: page.group,
    page: page.label,
    selection: scope.title.slice(0, 280),
    currentView: {
      role: source.role,
      surface: source.surface ?? (item ? 'record' : 'page'),
      layout: view?.layout ?? (page.key === 'hiring' ? page.hiringView : undefined),
      filters: view?.filters?.slice(0, 8).map((filter) => filter.slice(0, 120)),
      matchingRecords: positions?.size,
    },
    currentRecord: item ? { ...details(item, true), node: 0 } : undefined,
    summary: briefing
      ? {
          calibration: source.briefing?.calibration,
          simulation: scenario,
          dailyBriefing: highlights?.map((s) => {
            const { best, ranked, explanation, reason } = rankedActions(
              s,
              source.items,
              today,
              source.preferences,
            )
            return {
              category: s.category,
              priorityReasons: priorities?.find((p) => p.signal === s)?.reasons,
              title: s.title.slice(0, 200),
              context: s.context.slice(0, 120),
              detail: s.detail.slice(0, 160),
              date: s.day,
              forecast: s.forecast,
              analysis: s.impact && {
                possibleCauses: s.impact.roots.slice(0, 2).map(pathEvidence),
                reportedBlocker: s.impact.reported?.slice(0, 150),
                potentiallyAffected: s.impact.affected.length,
                downstream: s.impact.affected.slice(0, 3).map(pathEvidence),
                circular: s.impact.cycle,
                limited: s.impact.limited || s.impact.affected.length > 3 || s.impact.roots.length > 2,
                recovery: ranked
                  .filter((r) => r !== best && !r.rejected)
                  .slice(0, 3)
                  .map((r) => r.plan.steps.slice(0, 150)),
              },
              requiresApproval: true,
              suggestedAction: best.rejected
                ? 'Previous suggestion rejected. Ask before proposing an alternative.'
                : best.plan.steps.slice(0, 240),
              rationale: best.rejected ? undefined : actionRationale(best.option, best.plan),
              preference:
                explanation ??
                (ranked.length > 1 && best.stats ? reason + ' ' + rankingEvidence(best) : reason),
            }
          }),
          forecastCount: briefing.flatMap((g) => g.items).filter((s) => s.forecast).length,
          counts: Object.fromEntries(briefing.map((g) => [g.category, g.items.length])),
          unavailable: source.briefing?.missing,
        }
      : (article ?? view?.summary ?? (item ? undefined : pageFacts(source))),
    totalCandidates: rows.length,
    records,
    relationships,
    knowledge,
    partial:
      !!article?.partial ||
      !!trace?.snapshot.partial ||
      !!highlights?.some(
        (s) => s.impact && (s.impact.limited || s.impact.affected.length > 3 || s.impact.roots.length > 2),
      ) ||
      !!briefing?.some((g) => g.items.length > 1) ||
      !!source.briefing?.missing.length,
  }
  const nodes = new Map<string, number>()
  if (item) nodes.set(item.id, 0)
  const limit = 10500
  if (item && JSON.stringify(context).length > limit) {
    context.currentRecord = { ...reference(item, page), node: 0 }
    // Preserve the reported symptoms when a long thread would otherwise leave just a title.
    if (trace && 'issueInvestigation' in trace.snapshot && trace.snapshot.issueInvestigation) {
      const budget = limit - JSON.stringify(context).length - 100
      let description = item.body.slice(0, 1400)
      while (description && JSON.stringify(description).length > budget)
        description = description.slice(0, Math.floor(description.length / 2))
      Object.assign(context.currentRecord, {
        description,
        descriptionTruncated: description.length < item.body.length,
      })
    }
    context.partial = true
  }
  let remaining = limit - JSON.stringify(context).length
  for (const fact of reviewed.slice(0, 5)) {
    const size = JSON.stringify(fact).length + 1
    if (size > remaining || size + JSON.stringify(knowledge).length > 3200) break
    knowledge.push(fact)
    remaining -= size
  }
  context.partial ||= knowledge.length < reviewed.length
  for (const row of rows.slice(0, 24)) {
    const node = records.length + 1
    nodes.set(row.id, node)
    const links = edges(row.id).flatMap(({ from, relation, to, pattern }) =>
      nodes.has(from) && nodes.has(to)
        ? [{ from: nodes.get(from)!, relation, ...(pattern ? { pattern } : {}), to: nodes.get(to)! }]
        : [],
    )
    const entry = {
      ...(scoped.has(row) ? details(row) : reference(row, page)),
      node,
      viewPosition: positions?.get(row.id),
      selected: source.picked?.has(row.id) || undefined,
      onScreen: source.visible?.has(row.id) || undefined,
    }
    remaining -=
      JSON.stringify(entry).length + 1 + links.reduce((sum, link) => sum + JSON.stringify(link).length + 1, 0)
    if (remaining < 0) break
    records.push(entry)
    relationships.push(...links)
  }
  context.partial ||= records.length < rows.length
  return context
}

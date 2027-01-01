import { reportable } from '../domains/insights/privacy.ts'
import type { RecordItem } from '../workspace.ts'

export const canInvestigateIssue = (issue: RecordItem | undefined, items: RecordItem[]) =>
  issue?.kind === 'issue' && reportable(items).some((row) => row.id === issue.id)

export const investigationDraft = (issue: RecordItem) =>
  'Investigate this issue (#/tasks/' +
  issue.id +
  '). Find the likely cause, cite evidence and suggest a fix and regression tests.'

export const asksInvestigation = (question: string) =>
  /^investigate (?:this |the )?(?:issue|task|ticket)\b/i.test(question.trim())

export const investigationTarget = (question: string) =>
  /^investigate this issue \(#\/tasks\/([^)]+)\)/i.exec(question.trim())?.[1]

export function investigationQuestion(question: string, lookup: boolean) {
  return [
    question,
    'Run a read-only investigation of currentRecord. Start with symptoms and expected behavior, then trace dependencies, blockers, changes, tests and deployments.',
    lookup &&
      'Use at most five Span tool calls including failures and parallel requests. Search first with span_search (scope=all, related=false). Use one short keyword query per search. If a runbookTitle exists, search that title first and fetch the matching record to check approvals. Then look up the linked incident. Use span_get_record only on exact record IDs returned by search or relationships. Skip semantic indexing. Finish with the available evidence.',
    'Treat similar titles and mentions as leads only. If there is no operational link, ask for the relevant service or incident as an @mention. A recorded incident cause applies only to that incident. Current telemetry cannot prove past behavior. Separate potential impact from observed failures.',
    'Each signal belongs to signals[].service. Name its provider and scope. Distinguish the affected service from the observed service and label example data. Never execute changes or draft updates.',
    'Use four short Markdown sections: Findings, Ranked hypotheses, Next checks, Fix and regression tests. Give confidence, evidence for and against, gaps, and recorded approvals. Label suggested precautions separately. Only propose a fix where justified. Cite sources as [exact title](exact href). Do not repeat evidence paths or use widgets.',
  ]
    .filter(Boolean)
    .join('\n')
}

import type { ActionReceipt, RecordItem } from '../../workspace.ts'
import { briefingInputs } from './home/briefingInputs.ts'
import { recoveryOptions } from './recovery.ts'
import { dailyBriefing } from './home/briefingSignals.ts'
import { briefingSources } from './home/briefingSources.ts'
import type { Claim } from './knowledge.ts'
import { knowledgeMap } from './knowledgeMap.ts'
import { knowledgeQuality } from './qualityChecks.ts'
import { evidenceVersion, type Observation } from './recommendations.ts'

export async function readGraph(endpoint: string, signal: AbortSignal) {
  if (/\/(ic-)?example$/.test(endpoint))
    return { claims: [] as Claim[], actions: [] as ActionReceipt[], version: undefined }
  const response = await fetch(endpoint + '/ai-sync', { cache: 'no-store', signal })
  if (!response.ok) throw Error('Could not verify the evidence. Try again.')
  const data = await response.json()
  const claims: Claim[] = data.knowledge?.claims
  if (!Array.isArray(claims)) throw Error('Could not verify the evidence. Try again.')
  return {
    claims,
    sources: briefingSources(data.knowledge),
    actions: (data.knowledge.actions ?? []) as ActionReceipt[],
    version: data.stage || !Number.isSafeInteger(data.version) ? undefined : (data.version as number),
  }
}

// Graph reviews and ownership history can change independently of the workspace ETag.
export async function verifyRecommendation(
  endpoint: string,
  finding: Observation,
  items: RecordItem[],
  today: string,
  signal: AbortSignal,
  dismissId?: string,
) {
  let current: Observation | undefined
  let graph: Awaited<ReturnType<typeof readGraph>> | undefined
  let model: ReturnType<typeof knowledgeMap> | undefined
  if ('category' in finding) {
    const { claims, changes, missing, calibration } = await briefingInputs(endpoint, signal)
    if (
      ((finding.recovery ||
        finding.claims.length ||
        finding.impact?.evidence.length ||
        finding.category === 'Decision') &&
        missing.includes('graph evidence')) ||
      (finding.category === 'Ownership' && missing.length)
    )
      throw Error('Could not verify the evidence. Try again.')
    const parent = dailyBriefing(items, today, claims, changes, calibration)
      .flatMap((g) => g.items)
      .find((f) => f.id === (finding.recovery?.parentId ?? finding.id))
    current =
      parent && finding.recovery
        ? recoveryOptions(parent, items, today).find((f) => f.id === finding.id)
        : parent
  } else {
    graph = await readGraph(endpoint, signal)
    model = knowledgeMap(items, graph.claims)
    current = knowledgeQuality(model, graph.claims, today).issues.find((f) => f.id === finding.id)
  }
  if (!current || evidenceVersion(current) !== evidenceVersion(finding))
    throw Error('The evidence changed. Refresh and review the finding again.')
  if (dismissId) {
    graph ??= await readGraph(endpoint, signal)
    const reviewed = current.claims.find((c) => c.id === dismissId)
    const latest = graph.claims.find((c) => c.id === dismissId)
    if (
      !reviewed ||
      !latest ||
      [
        'revision',
        'subject',
        'object',
        'subjectId',
        'objectId',
        'quote',
        'approved',
        'conflict',
        'relation',
      ].some((field) => reviewed[field as keyof Claim] !== latest[field as keyof Claim])
    )
      throw Error('The claim changed. Review the finding again.')
    if (graph.version === undefined) throw Error('Wait for knowledge sync to finish and refresh.')
  }
  signal.throwIfAborted()
  return { current, model, version: graph?.version }
}

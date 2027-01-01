import { answerText } from '../../../shell/agentClient'
import type { AgentId } from '../agents'
import { endpoint, example } from '../repository'
import type { Architecture, Saved } from './understanding'

export type RecordState = { version: number; tag: string; saved: Saved | null }
export async function architectureRecord(
  repo: string,
  signal: AbortSignal,
  change?: { record: RecordState; graph: Architecture },
): Promise<RecordState> {
  if (example || !/^[a-f0-9]{24}$/.test(repo)) throw Error('Choose a registered repository.')
  const response = await fetch(endpoint + '/integrations/repositories/' + repo + '/code/architecture', {
    cache: 'no-store',
    signal,
    ...(change
      ? {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'If-Match': change.record.tag },
          body: JSON.stringify({ version: change.record.version, graph: change.graph }),
        }
      : {}),
  })
  const data = await response.json().catch(() => null)
  const tag = response.headers.get('ETag')
  if (!response.ok || !tag || !Number.isSafeInteger(data?.version) || !('saved' in data))
    throw Error(data?.title || 'Could not load the architecture. Check the local API and refresh.')
  return { ...data, tag }
}

export async function runAgent(agent: AgentId, question: string, context: object, signal: AbortSignal) {
  if (example) throw Error('Example mode is offline.')
  const response = await fetch(endpoint + '/answers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ agent, question, context }),
  })
  let output = ''
  for await (const text of answerText(response, {
    onReplace: (value) => {
      output = value
    },
  })) {
    output += text
    if (output.length > 50000) throw Error('The agent returned too much data. Try again.')
  }
  return output
}

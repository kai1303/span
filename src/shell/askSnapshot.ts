import { answerText } from './agentClient.ts'
import type { AgentId } from '../domains/workspace/agents.ts'
export function askSnapshot(endpoint: string) {
  return async (payload: { question: string; context: object }, agent: AgentId, signal: AbortSignal) => {
    const response = await fetch(endpoint + '/answers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, agent }),
      cache: 'no-store',
      signal,
    })
    let stream = '',
      last = ''
    for await (const text of answerText(response, {
      onReplace: (text) => {
        stream = text
      },
      onResponse: (result) => {
        last =
          result.messages.filter((m) => m.phase !== 'commentary' && m.status === 'complete').at(-1)?.text ??
          ''
      },
    }))
      stream += text
    return last || stream
  }
}

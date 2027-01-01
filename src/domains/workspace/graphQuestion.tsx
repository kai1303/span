import { MessageSquare } from 'lucide-react'
import type { Entry } from './knowledgeMap'

export type GraphGroup = { domain: string; branch?: string }
export type QuestionNode = Pick<Entry, 'id' | 'label'> & { group?: GraphGroup }
export type AskGraph = (prompt: string, node?: QuestionNode) => void

export function askNode(ask: AskGraph, { id, label }: Entry) {
  return {
    label: 'Ask agent',
    icon: <MessageSquare />,
    run: () =>
      ask(
        'Investigate this node and its connections. What could be affected? Cite the evidence, flag uncertainty, and suggest what to check next.',
        { id, label },
      ),
  }
}

export function askGroup(ask: AskGraph, domain: string, branch?: string) {
  const kind = branch ? 'branch' : 'domain'
  return {
    label: 'Ask agent',
    icon: <MessageSquare />,
    run: () =>
      ask(
        'Investigate this ' +
          kind +
          ' and its connections. Summarize what is linked, flag gaps, and cite the evidence. If coverage is partial, say so.',
        {
          id: kind + ':' + JSON.stringify([domain, branch]),
          label: branch ? domain + ' / ' + branch : domain,
          group: { domain, branch },
        },
      ),
  }
}

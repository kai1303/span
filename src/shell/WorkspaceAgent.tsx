import { agentNames, defaultAgent, type AgentId } from '../domains/workspace/agents'
import { AgentPicker } from '../domains/workspace/AgentPicker'
import { endpoint } from '../domains/workspace/repository'
import { askAgent } from './agentClient'
import { useMemo, useState } from 'react'
import { identifier } from '../editor/identifier'
import { routeFor } from './navigation'
import { AlignLeft, History, Link2, Box, FileText, UserRound, CircleDashed } from 'lucide-react'
import { AgentPanel, type CornerMode } from '../design-system/corner'
import { agentContext, localReply, type AgentSource } from './agentContext'

const icons = { project: Box, document: FileText, issue: CircleDashed, person: UserRound }
export function WorkspaceAgent({ drawer, ...source }: AgentSource & { drawer: boolean }) {
  const [mode, setMode] = useState<CornerMode>('closed')
  const [chosen, choose] = useState<AgentId>()
  const agent = chosen ?? defaultAgent()
  const name = agentNames[agent]
  const context = agentContext(source)
  const mentions = useMemo(() => {
    if (mode === 'closed' || mode === 'minimized') return []
    return source.items.flatMap((item) => {
      const kind = item.kind
      if (item.id === source.item?.id || !['issue', 'project', 'person', 'document'].includes(kind)) return []
      const id = identifier(item)
      return [
        {
          id,
          title: item.title || id,
          icon: icons[kind as keyof typeof icons],
          href: '#/' + routeFor(item, source.page),
          mention: kind === 'issue' ? id : item.title || id,
        },
      ]
    })
  }, [mode, source.items, source.item?.id, source.page])
  const list = source.item ? 'Related items' : 'Recent items'
  return (
    <AgentPanel
      allowTools={agent === 'codex' ? true : undefined}
      agentLabel={name}
      picker={(pending, resetTools) => (
        <AgentPicker
          value={agent}
          label="Span chat agent"
          disabled={pending}
          choose={(id) => {
            if (id !== agent) {
              resetTools()
              choose(id)
            }
          }}
        />
      )}
      mode={drawer ? 'minimized' : mode}
      onChange={(next) => {
        if (next === 'closed') choose(undefined)
        else if (mode === 'closed') choose(agent)
        setMode(next)
      }}
      context={context}
      mentions={mentions}
      welcome={{
        heading: 'Span Agent',
        description: name + ' receives your question and attached context.',
        suggestions: [
          {
            label: 'Summary',
            prompt:
              'Summarize this ' +
              (source.item ? 'record' : 'page') +
              ' and flag anything that needs attention.',
            icon: AlignLeft,
          },
          { label: list, prompt: list, icon: source.item ? Link2 : History },
        ],
      }}
      placeholder={'Ask ' + name + ' or @mention a record'}
      notice={'Check important details · History stays with each agent'}
      ask={(query) => askAgent(endpoint, source, query, agent)}
      respond={(text) => (text === list ? localReply(source, text) : undefined)}
    />
  )
}

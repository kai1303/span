import { useMemo, useState } from 'react'
import type { AgentDraft } from './agent'
import type { ChatHistory } from './chatStatus'

export const empty: AgentDraft = { text: '', context: true }

// Keep File objects in memory only. The workspace adapter stores the text,
// selected mention atoms and quoted passage for this tab.
export function useChatDraft(current: string, archive?: ChatHistory) {
  const [drafts, setDrafts] = useState<Record<string, AgentDraft>>({})
  function get(id: string): AgentDraft {
    return (
      drafts[id] ??
      archive?.draft(id) ?? {
        ...empty,
        context: id && id === archive?.initial.id ? archive.initial.context : true,
      }
    )
  }
  const draft = useMemo(() => get(current), [current, drafts, archive])
  function put(value: AgentDraft, id = current) {
    setDrafts((all) => ({ ...all, [id]: value }))
    archive?.saveDraft(id, value)
  }
  return {
    draft,
    get,
    put,
    update: (patch: Partial<AgentDraft>) => put({ ...draft, ...patch }),
    reset: () => put({ ...empty, context: draft.context }),
  }
}

import { canWait, knowledgeApps, knowledgeNames, type Knowledge } from '../knowledge.ts'

// Keep account bindings, document IDs, provider errors and excerpts out of the summary.
export function briefingSources(knowledge: Knowledge) {
  const { selection, next, last } = knowledge
  const scheduled = typeof next === 'number' && next > 0 && Number.isSafeInteger(next) ? next : undefined
  const apps = knowledgeApps.map((id) => {
    const saved = selection?.sources?.find((s) => s.id === id)
    const available = knowledge.available?.find((s) => s.id === id)
    const status = saved
      ? available && saved.binding === available.binding && saved.scope === available.scope
        ? 'Selected'
        : 'Review selection'
      : canWait(id) && selection?.waiting?.includes(id)
        ? available
          ? 'Awaiting sync'
          : 'Waiting for connection'
        : 'Not selected'
    return {
      id,
      label:
        id === 'slack'
          ? (saved ?? available)?.scope.startsWith('Channel history')
            ? 'Slack channels and threads'
            : 'Slack mentions'
          : id === 'googlemeet'
            ? 'Google Meet transcripts'
            : knowledgeNames[id] + ' pages',
      status,
    }
  })
  return {
    apps,
    documents: selection?.allDocuments
      ? 'All eligible documents'
      : selection?.documents?.length
        ? selection.documents.length + ' selected'
        : 'Not selected',
    waiting: apps.filter((a) => a.status === 'Waiting for connection').length,
    review: apps.some((a) => a.status === 'Review selection') || !!last?.error,
    scheduled,
    configured: !!selection,
  }
}

export type BriefingSources = ReturnType<typeof briefingSources>

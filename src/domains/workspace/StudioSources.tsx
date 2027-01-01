import { useEffect, useState } from 'react'
import { Button, Disclosure, Notice, Select } from '../../design-system'
import { reportable } from '../insights/privacy'
import { usableClaims } from './reviewedKnowledge'
import { claimRelation, type Claim } from './knowledge'
import { endpoint, example, type Snapshot } from './repository'
import { bounded } from './studioRequests'
import type { Sample, Selection } from './github'

type Source = { id: string; title: string; text: string }
type Feed = { paused: boolean; error?: string; selection?: Selection; samples: Sample[] }

async function catalog(signal: AbortSignal) {
  async function read<T>(path: string): Promise<T> {
    const response = await fetch(endpoint + path, { signal, cache: 'no-store' })
    if (!response.ok) throw Error('Could not read workspace sources.')
    return response.json()
  }
  const [snapshot, graph, feed] = await Promise.all([
    read<Snapshot>(''),
    example ? [] : read<Claim[]>('/ai-sync/knowledge').catch(() => []),
    example ? null : read<Feed>('/integrations/github/pull-requests').catch(() => null),
  ])
  const records = reportable(snapshot.data.items)
  const options: Source[] = records
    .filter((r) => r.kind === 'issue' || r.kind === 'document')
    .map((r) => ({
      id: r.kind + ':' + r.id,
      title: (r.kind === 'issue' ? 'Ticket' : 'Document') + ' · ' + r.title,
      text: [r.status, r.body].filter(Boolean).join('\n'),
    }))
  for (const c of usableClaims(records, Array.isArray(graph) ? graph : [])) {
    options.push({
      id: 'claim:' + c.id,
      title: 'Knowledge · ' + c.subject + ' ' + claimRelation(c) + ' ' + c.object,
      text: c.title + '\n' + c.quote,
    })
  }
  if (feed?.selection && !feed.paused && !feed.error)
    for (const repo of feed.samples) {
      if (!feed.selection.repos.includes(repo.repo)) continue
      options.push({
        id: 'repo:' + repo.repo,
        title: 'GitHub · ' + repo.repo,
        text: [
          repo.open + ' open PRs · ' + repo.merged + ' merged',
          ...repo.waiting.slice(0, 6).map((p) => '#' + p.number + ' ' + p.title),
        ].join('\n'),
      })
    }
  return options
}

export function useStudioSources(links: string[], enabled: boolean) {
  const [open, browse] = useState(false)
  const [items, list] = useState<Source[]>()
  const [epoch, refresh] = useState(0)
  const [error, fail] = useState('')
  const active = open || (enabled && !!links.length)
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    fail('')
    list(undefined)
    catalog(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) list(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message)
      })
    return () => controller.abort()
  }, [active, epoch])
  const selected = links.map((id) => items?.find((s) => s.id === id))
  const missing = selected.some((s) => !s)
  const text = selected.map((s) => (s ? bounded(s.title + '\n' + s.text, 900) : '')).join('\n\n')
  return {
    open,
    browse,
    items,
    error,
    selected,
    text,
    blocked: enabled && missing,
    refresh: () => refresh((n) => n + 1),
  }
}

export function StudioSources({
  links,
  change,
  source,
  disabled,
}: {
  links: string[]
  change: (ids: string[]) => void
  source: ReturnType<typeof useStudioSources>
  disabled: boolean
}) {
  const choices = source.items?.filter((item) => !links.includes(item.id)) ?? []
  return (
    <>
      <div className="line studio-tools">
        <strong>Knowledge sources · {links.length}/4</strong>
        {!source.open ? (
          <Button variant="action" disabled={disabled} onClick={() => source.browse(true)}>
            Browse sources
          </Button>
        ) : (
          <Button variant="quiet" disabled={disabled} onClick={source.refresh}>
            Refresh sources
          </Button>
        )}
      </div>
      {source.error && <Notice>{source.error}</Notice>}
      {source.open && !source.items && !source.error && <small role="status">Loading sources…</small>}
      {source.open &&
        source.items &&
        links.length < 4 &&
        (choices.length ? (
          <Select
            label="Knowledge source"
            value=""
            triggerLabel="Link a source"
            disabled={disabled}
            options={choices.map((s) => ({ value: s.id, label: s.title }))}
            onChange={(id) => change([...links, id])}
          />
        ) : (
          <small>No other sources available.</small>
        ))}
      {links.map((key, i) => (
        <div className="pub-preview" key={key}>
          {source.selected[i] ? (
            <Disclosure label={source.selected[i]!.title}>
              <div className="studio-result">
                {bounded(source.selected[i]!.title + '\n' + source.selected[i]!.text, 900)}
              </div>
            </Disclosure>
          ) : (
            <small>{source.items ? 'Source unavailable' : key.split(':')[0] + ' · Not loaded'}</small>
          )}
          <Button
            variant="quiet"
            disabled={disabled}
            onClick={() => change(links.filter((id) => id !== key))}
          >
            Unlink
          </Button>
        </div>
      ))}
      <small>
        Documents, tickets, synced repository summaries and approved facts refresh when you open the agent.
        Each linked excerpt uses up to 900 characters. Saved runs retain the text sent.
      </small>
    </>
  )
}

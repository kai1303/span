import { useEffect, useState } from 'react'
import { IssueActivity } from '../design-system/detail/IssueActivity'
import { ActivityFeed } from '../design-system/detail'
import { activity, type Change } from '../domains/workspace/repository'
import { names, type RecordItem } from '../workspace'
import type { Draft } from './drafts'
const labels: Record<string, string> = {
  body: 'description',
  projectId: 'project',
  sourceId: 'related record',
  objectiveId: 'objective',
  target: 'due date',
  pinned: 'pin',
  minutes: 'duration',
}
function describe(change: Change, item: RecordItem) {
  if (change.created) return 'You created this ' + names[item.kind]
  const fields = change.fields.map(
    (key) => labels[key] ?? key.replace(/[A-Z]/g, (l) => ' ' + l.toLowerCase()),
  )
  return 'You updated ' + new Intl.ListFormat('en').format(fields)
}

export function Activity({ item, update, commit, issue }: Draft & { issue?: boolean }) {
  const [changes, set] = useState<Change[]>([])
  const [error, fail] = useState(false)
  const { id, kind, updated } = item
  useEffect(() => {
    let active = true
    fail(false)
    activity(item).then(
      (value) => {
        if (active) set(value)
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [id, kind, updated])

  const history = changes.map((change) => ({
    id: 'revision-' + change.revision,
    at: change.at,
    body: issue && change.created ? 'You created' : describe(change, item),
  }))
  if (issue)
    return (
      <IssueActivity
        changes={history}
        error={error ? 'Couldn’t load change history.' : undefined}
        data={item}
        update={(patch) => {
          update(patch)
          void commit()
        }}
      />
    )
  const events = [
    ...history,
    ...(item.comments ?? []).map((comment) => ({ ...comment, author: 'You' })),
  ].sort((a, b) => a.at - b.at)
  function submit(body: string) {
    update({ comments: [...(item.comments ?? []), { id: crypto.randomUUID(), at: Date.now(), body }] })
    void commit()
  }
  return (
    <ActivityFeed
      events={events}
      error={error ? 'Couldn’t load change history.' : undefined}
      onComment={submit}
    />
  )
}

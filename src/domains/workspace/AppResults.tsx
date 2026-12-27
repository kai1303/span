import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { Anchor, Button, Panel, Pill, useControlMotion } from '../../design-system'
import type { SummaryProps } from '../contracts'
import { catalog } from './integrationCatalog'
import { IntegrationLogo } from './IntegrationLogo'
import { useApps } from './appsClient'
import { syncDate } from './githubClient'
import type { Feed, Row, RemoteApp } from './appConnections'
import './app-results.css'

type Props = Pick<SummaryProps, 'create' | 'page' | 'today'>
function Result({ row, create, page, today, followUp }: { row: Row; followUp: boolean } & Props) {
  const note = page === 'documents' || page === 'projects'
  const [show, toggle] = useState(false)
  const { reveal } = useControlMotion()
  return (
    <div className="ia-result">
      <div className="line">
        <div className="ia-name">
          {row.url ? (
            <Anchor href={row.url} target="_blank" rel="noreferrer">
              {row.title} <ArrowUpRight />
            </Anchor>
          ) : (
            row.title
          )}
          {row.detail && <small>{row.detail}</small>}
        </div>
        {row.body && (
          <Button variant="quiet" aria-expanded={show} onClick={() => toggle(!show)}>
            {show ? 'Hide' : 'Details'}
          </Button>
        )}
        <Button
          variant="action"
          onClick={() =>
            create(note ? 'document' : 'issue', {
              title: row.title,
              ...(followUp ? { target: today } : {}),
              body: [row.detail, row.body, row.url].filter(Boolean).join('\n\n'),
            })
          }
        >
          <Plus />
          {note ? 'Document' : followUp ? 'Follow up today' : 'Task'}
        </Button>
      </div>
      {show && (
        <motion.div {...reveal} className="ia-preview">
          {row.body}
        </motion.div>
      )}
    </div>
  )
}
function Source({ app, feed, offline, ...props }: Props & { app: RemoteApp; feed: Feed; offline: boolean }) {
  const [open, expand] = useState(false)
  const [limit, more] = useState(5)
  const { reveal } = useControlMotion()
  return (
    <Panel className="ia-panel">
      <div className="line">
        <Button className="line ia-toggle" aria-expanded={open} onClick={() => expand(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}
          <IntegrationLogo id={app.id} />
          {app.name} · {app.source}
          <Pill tone="accent">{feed.rows.length}</Pill>
        </Button>
        {feed.paused && <Pill tone="warning">Paused</Pill>}
        <Anchor href="#/integrations" className="end">
          Synced {syncDate(feed.synced)}
        </Anchor>
      </div>
      {(feed.error || offline) && (
        <small role="alert">{offline ? 'Unable to update. Showing the saved snapshot.' : feed.error}</small>
      )}
      {open && (
        <motion.div {...reveal}>
          {!feed.rows.length && <small>No matching items in this snapshot.</small>}
          {feed.rows.slice(0, limit).map((row, i) => (
            <Result key={feed.synced + '-' + i} row={row} followUp={feed.followUp} {...props} />
          ))}
          {feed.rows.length > 5 && (
            <Button variant="quiet" onClick={() => more(limit >= feed.rows.length ? 5 : limit + 10)}>
              {limit >= feed.rows.length ? 'Show fewer' : 'Show more'}
            </Button>
          )}
        </motion.div>
      )}
    </Panel>
  )
}
export function AppResults(props: Props) {
  const { data, offline } = useApps<Feed>('/feeds/' + props.page)
  if (!data) return null
  return (
    <>
      {catalog.map((app) => {
        if (app.id === 'github' || app.id === 'googlecalendar') return null
        const feed = data[app.id]
        return feed ? <Source key={app.id} app={app} feed={feed} offline={offline} {...props} /> : null
      })}
    </>
  )
}

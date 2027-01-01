import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { Button, EmptyState, Initials, MotionButton, Panel, Pill } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'
import { state, type Catalog } from './catalog'
import { duration, eventTime, serviceId, timestamp } from './domain'

export function Status({ label }: { label: string }) {
  const tone = [
    'Open',
    'Incident open',
    'Pipeline failed',
    'Needs attention',
    'Intervention required',
  ].includes(label)
    ? 'negative'
    : ['Rolled back', 'Linked failure'].includes(label)
      ? 'warning'
      : ['Deployed', 'Resolved', 'No open incidents'].includes(label)
        ? 'positive'
        : 'neutral'
  return <Pill tone={tone}>{label}</Pill>
}
const headings = {
  services: ['Service', 'Team', 'Owner', 'Tier', 'Last production deploy', 'Production incidents'],
  deployments: ['Release', 'Service', 'Environment', 'Lead time', 'Deployed / attempted', 'Outcome'],
  incidents: ['Incident', 'Service', 'Environment', 'Severity', 'Started', 'Status'],
}
export type List = keyof typeof headings
export function Rows({
  rows,
  page,
  c,
  open,
}: {
  rows: RecordItem[]
  page: List
  c: Catalog
  open: SummaryProps['open']
}) {
  const { interactiveRow, update } = useControlMotion()
  const [limit, more] = useState(30)
  if (!rows.length) return <EmptyState variant="card">No matching {page}</EmptyState>
  return (
    <Panel className="ops-list" data-list={page} aria-label={page}>
      <div className="ops-row ops-head">
        {headings[page].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
      <motion.div key={page + rows[0].id} {...update}>
        {rows.slice(0, limit).map((r) => {
          const { service: s, deployment: d, incident: i } = r
          const lead =
            d?.committedAt != null && d.outcome !== 'Pipeline failed' && d.at <= c.now
              ? duration(d.at - d.committedAt)
              : undefined
          const remediation = d?.fixes && d.outcome !== 'Pipeline failed'
          const linked = c.byCause.get(r.id) ?? []
          const latest = c.latest.get(r.id)
          const owner = c.name(r.owner)
          return (
            <MotionButton {...interactiveRow} className="ops-row" key={r.id} onClick={() => open(r)}>
              <span className="clip">
                <strong>{r.title}</strong>
                {d?.revision && <code>{d.revision.slice(0, 9)}</code>}
              </span>
              {s ? (
                <>
                  <span className="clip">{s.teamName}</span>
                  <span className="line">
                    {owner && <Initials name={owner} />}
                    <span className="clip">{owner ?? 'Unassigned'}</span>
                  </span>
                  <span>{s.tier}</span>
                  <span className="clip">{latest ? timestamp(eventTime(latest)) : '—'}</span>
                </>
              ) : (
                <>
                  <span className="clip">{c.name(serviceId(r))}</span>
                  <span>
                    {(d ?? i)?.environment}
                    {lead && <small className="release-short-lead"> · {lead} lead</small>}
                  </span>
                  <span>
                    {i ? (
                      <Pill
                        tone={
                          i.severity === 'SEV1' ? 'negative' : i.severity === 'SEV2' ? 'warning' : 'neutral'
                        }
                      >
                        {i.severity}
                      </Pill>
                    ) : (
                      (lead ?? '—')
                    )}
                  </span>
                  <span>{timestamp(eventTime(r))}</span>
                </>
              )}
              <span>
                <Status label={state(r, c)} />
                {d && (linked.length > 0 || remediation) && (
                  <small className="release-links">
                    {remediation && (
                      <span>
                        <TwoToneIcon {...workspaceGlyphs.fix} size="auto" /> Remediation
                      </span>
                    )}
                    {linked.length > 0 && (
                      <span>
                        <TwoToneIcon {...workspaceGlyphs.incidents} size={14} /> {linked.length}{' '}
                        {linked.length === 1 ? 'incident' : 'incidents'}
                      </span>
                    )}
                  </small>
                )}
              </span>
              <ChevronRight />
            </MotionButton>
          )
        })}
      </motion.div>
      {limit < rows.length && (
        <Button variant="quiet" onClick={() => more(limit + 30)}>
          Show more · {rows.length - limit} remaining
        </Button>
      )}
    </Panel>
  )
}

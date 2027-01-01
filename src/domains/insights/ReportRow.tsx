import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { ArrowUpRight } from 'lucide-react'
import { Button, Pill } from '../../design-system'
import { shortDate } from '../../collections/labels'
import type { SummaryProps } from '../contracts'
import type { ReportLine } from './report'

type Props = Pick<SummaryProps, 'open' | 'today'> & { line: ReportLine }
export function ReportRow({ line, today, open }: Props) {
  const { item, project, owner, health, due, measure } = line
  if (!item) return <p>{line.text}</p>
  const late = !!due && due < today
  return (
    <Button data-record-link={item.id} className="line ins-source" onClick={() => open(item)}>
      <span>
        {item.title}
        {project && <small>{project}</small>}
      </span>
      {(health || owner || due || measure) && (
        <span className="ins-tags">
          {health && (
            <Pill tone={health === 'On track' ? 'positive' : health === 'Off track' ? 'negative' : 'warning'}>
              {health}
            </Pill>
          )}
          {due && (
            <Pill title={due} tone={late ? 'negative' : due === today ? 'warning' : 'neutral'}>
              {due === today ? 'Due today' : (late ? 'Overdue · ' : 'Due ') + shortDate(due, today)}
            </Pill>
          )}
          {measure && <Pill tone="accent">{measure}</Pill>}
          {owner && (
            <Pill>
              <TwoToneIcon {...workspaceGlyphs.person} size="auto" />
              {owner}
            </Pill>
          )}
        </span>
      )}
      <ArrowUpRight className="end" aria-hidden />
    </Button>
  )
}

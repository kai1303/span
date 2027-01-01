import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Glyph } from '../../../controls/Status'
import { ArrowRight } from 'lucide-react'
import { Button, HealthIndicator, Network3D, useControlMotion } from '../../../design-system'
import { motion } from 'motion/react'
import { useRecordRows } from '../../../collections/useRecordRows'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import { active, projectHealth } from '../domain'
import { colors } from '../colors'
import { dependencyGraph } from './dependencyGraph'
import { dependencyGroups } from './riskReview'
import { Due, Owner, Severity, type ViewProps } from './RiskCells'
import './dependency-map.css'

type Props = ViewProps & { items: RecordItem[] }

function Destination({
  project,
  items,
  today,
  open,
}: { project?: RecordItem } & Pick<Props, 'items' | 'today' | 'open'>) {
  if (!project) return <span className="rk-node rk-missing">No affected project assigned</span>
  const health = projectHealth(project, items, today)
  return (
    <Button data-record-link={project.id} className="rk-node rk-target" onClick={() => open(project)}>
      <span className="line">
        <Glyph item={project} />
        Affected project
      </span>
      <strong>{project.title}</strong>
      <span className="line">
        {active(project) ? (
          <HealthIndicator label={health} color={colors[health]} />
        ) : (
          <small>{project.status}</small>
        )}
        {project.target && <small>{shortDate(project.target, today)}</small>}
      </span>
    </Button>
  )
}

export function DependencyMap(props: Props) {
  const { rows, open } = props
  const { dependencies, projects, edges } = dependencyGraph(rows)
  const nodes = [
    ...dependencies.map((row) => ({
      id: row.item.id,
      label: row.item.title,
      detail: row.source + ' · ' + row.severity + ' · ' + (row.open ? 'Open' : row.item.status),
      color: !row.open ? 'var(--muted)' : row.severity === 'Critical' ? 'var(--negative)' : 'var(--warning)',
      open: () => open(row.item),
    })),
    ...projects.map((project) => ({
      id: project.id,
      label: project.title,
      detail: 'Project · ' + project.status,
      color: 'var(--accent-icon)',
      open: () => open(project),
    })),
  ]
  return (
    <Network3D
      label="Project dependencies"
      height={nodes.length <= 3 ? 230 : 330}
      nodes={nodes}
      edges={edges}
    >
      <Flow {...props} />
    </Network3D>
  )
}
function Flow({ rows, items, open, selected, today, inspect }: Props) {
  const record = useRecordRows()
  const { reveal } = useControlMotion()
  return (
    <div className="rk-map" data-record-group>
      {dependencyGroups(rows).map(({ key, edges, project }) => (
        <motion.div className="rk-flow" key={key} {...reveal}>
          <div className="rk-sources">
            {edges.map((row) => (
              <div key={row.item.id} className="rk-branch">
                <Button
                  className="rk-node rk-source"
                  {...record(row.item, (button) => inspect(row.item.id, button))}
                  aria-expanded={selected === row.item.id}
                  onClick={() => open(row.item)}
                >
                  <span className="line">
                    <TwoToneIcon
                      {...(row.upstream ? workspaceGlyphs.link : workspaceGlyphs.cloud)}
                      size={14}
                    />
                    {row.source}
                  </span>
                  <strong>{row.item.title}</strong>
                  {!row.open && <small>{row.item.status === 'Canceled' ? 'Canceled' : 'Resolved'}</small>}
                  <span className="line">
                    <Severity row={row} />
                    <Owner row={row} />
                    <Due {...{ row, today }} />
                  </span>
                </Button>
              </div>
            ))}
          </div>
          <span className="rk-connector">
            <span>
              {!project
                ? 'Unlinked'
                : edges.every((e) => e.open)
                  ? 'Blocks'
                  : edges.some((e) => e.open)
                    ? 'Affects'
                    : 'Linked to'}
            </span>
            {project && <ArrowRight />}
          </span>
          <Destination {...{ project, items, today, open }} />
        </motion.div>
      ))}
    </div>
  )
}

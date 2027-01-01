import { useState } from 'react'
import { Play } from 'lucide-react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { motion } from 'motion/react'
import { Button, Panel, Pill, Select } from '../../../design-system/primitives'
import { useControlMotion } from '../../../design-system/motion'
import type { SummaryProps } from '../../contracts'
import { timestamp } from '../../operations/domain'
import { useEngineering } from '../developmentSource'
import { ciStatus, nextAction, resumeTasks, taskChanges } from '../engineering'
import '../task-context.css'

export function ResumeWork({ items, open }: Pick<SummaryProps, 'items' | 'open'>) {
  const [selected, select] = useState('')
  const { update } = useControlMotion()
  const source = useEngineering()
  const tasks = resumeTasks(items)
  const task = tasks.find((r) => r.id === selected) ?? tasks[0]
  if (!source || !task) return null
  const changes = taskChanges(task, source.index)
  const failed = changes.filter((c) => ciStatus(c) === 'Checks failed' && !c.flow?.merged)
  const project = items.find((r) => r.id === task.projectId)
  const note = task.checkpoint?.note.trim()
  return (
    <Panel className="ic-resume pane" aria-label="Resume work">
      <div className="line">
        <TwoToneIcon {...workspaceGlyphs.resume} />
        <h2>Resume work</h2>
        {tasks.length > 1 && (
          <Select
            className="end"
            label="Choose task to resume"
            triggerLabel="Switch task"
            value={task.id}
            options={tasks.map((r) => ({ value: r.id, label: r.title }))}
            onChange={select}
          />
        )}
      </div>
      <motion.div {...update} key={task.id} className="ic-resume-content">
        <div>
          <div className="line">
            <Button className="ic-resume-title" onClick={() => open(task)}>
              <strong>{task.title}</strong>
            </Button>
            {failed.length > 0 && <Pill tone="negative">{failed[0].key} · Checks failed</Pill>}
          </div>
          <p>{nextAction(task, changes)}</p>
          <small>
            {project && project.title + ' · '}
            {note
              ? 'Next step saved ' + timestamp(task.checkpoint!.at)
              : task.updated <= source.now
                ? 'Updated ' + timestamp(task.updated)
                : task.status}
            {changes.length > 0 && ' · ' + changes.length + ' linked PR' + (changes.length === 1 ? '' : 's')}
          </small>
        </div>
        <Button variant="pill" onClick={() => open(task)}>
          <Play /> Resume
        </Button>
      </motion.div>
    </Panel>
  )
}

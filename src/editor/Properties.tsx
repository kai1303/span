import { useId, useState } from 'react'
import { motion, useIsPresent } from 'motion/react'
import { ChevronRight, CircleAlert, Ellipsis, SignalHigh, SignalLow, SignalMedium } from 'lucide-react'
import { useControlMotion } from '../design-system/motion'
import { priorityOptions } from '../design-system/priorityOptions'
import {
  Collapse,
  Field,
  MotionButton,
  Panel,
  Select,
  Toggle,
  type MenuOption,
} from '../design-system/primitives'
import type { FieldProps } from '../domains/contracts'
import type { RecordItem } from '../workspace'
import { domainFields } from './fields'
import { canLinkProject, OwnerLink, ProjectLink, RelatedLinks } from './Links'
import { RecordLabels } from './RecordLabels'
import { Schedule, Workflow } from './Timing'
import './properties.css'

type Priority = NonNullable<RecordItem['priority']> | ''
const priorities: MenuOption<Priority>[] = [
  { value: '', label: 'No priority', icon: <Ellipsis />, shortcut: '0' },
  { value: 'Urgent', label: 'Urgent', icon: <CircleAlert color="var(--negative)" />, shortcut: '1' },
  { value: 'High', label: 'High', icon: <SignalHigh />, shortcut: '2' },
  { value: 'Medium', label: 'Medium', icon: <SignalMedium />, shortcut: '3' },
  { value: 'Low', label: 'Low', icon: <SignalLow />, shortcut: '4' },
]

export function Properties(props: FieldProps) {
  const present = useIsPresent()
  const { item, update } = props
  return (
    <div className="ed-properties" inert={!present}>
      <Panel>
        <h2>Properties</h2>
        <Workflow {...props} />
        <Select<Priority>
          label="Priority"
          options={item.kind === 'project' ? priorityOptions : priorities}
          value={item.priority ?? ''}
          onChange={(priority) => update({ priority: priority || undefined })}
        />
        <OwnerLink {...props} />
      </Panel>
      <Panel>
        <h2>Labels</h2>
        <RecordLabels key={item.id} {...props} />
      </Panel>
      {canLinkProject(item.kind) && (
        <Panel>
          <h2>Project</h2>
          <ProjectLink {...props} />
        </Panel>
      )}
      <MoreProperties key={item.id} {...props} />
    </div>
  )
}

function MoreProperties(props: FieldProps) {
  const { item, update } = props
  const Fields = domainFields[item.kind]
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const { interactive, transition } = useControlMotion()
  return (
    <Panel>
      <MotionButton
        {...interactive}
        className="line ed-expand"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() => setExpanded(!expanded)}
      >
        <motion.span
          initial={false}
          animate={{ rotate: expanded ? 90 : 0 }}
          transition={transition}
          style={{ display: 'inline-flex' }}
        >
          <ChevronRight />
        </motion.span>
        {expanded ? 'Fewer properties' : 'More properties'}
      </MotionButton>
      <Collapse id={id} open={expanded} className="ed-extra">
        <Schedule {...props} />
        {Fields && <Fields {...props} />}
        <RelatedLinks {...props} />
        {['document', 'link'].includes(item.kind) && (
          <Field className="line">
            <Toggle checked={item.pinned} onChange={(e) => update({ pinned: e.target.checked })} />
            Pin to Home
          </Field>
        )}
      </Collapse>
    </Panel>
  )
}

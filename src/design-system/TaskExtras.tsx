import { X } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Field, Input, Select } from './primitives'
import { useControlMotion } from './motion'
import type { TaskPlan, Repeat } from '../domains/workspace/taskPlan'

type Props = {
  plan: TaskPlan
  change: (patch: Partial<TaskPlan>) => void
  estimate: boolean
  link?: string
  setLink: (value?: string) => void
}
export function TaskExtras({ plan, change, estimate, link, setLink }: Props) {
  const { reveal } = useControlMotion()
  const { task, children, repeat, count } = plan
  return (
    <>
      {estimate && (
        <motion.div {...reveal} className="line tc-extra">
          <Field className="line">
            Focus estimate
            <Input
              type="number"
              min={1}
              max={1440}
              required
              value={task.minutes ?? ''}
              onChange={(e) =>
                change({ task: { ...task, minutes: e.target.value ? e.target.valueAsNumber : undefined } })
              }
            />{' '}
            minutes
          </Field>
        </motion.div>
      )}
      {repeat && (
        <motion.div {...reveal} className="line tc-extra">
          <Select<Repeat>
            label="Repeat"
            value={repeat}
            options={(['Daily', 'Weekly', 'Monthly'] as const).map((value) => ({ label: value, value }))}
            onChange={(repeat) => change({ repeat })}
          />
          <Field className="line">
            Occurrences
            <Input
              required
              type="number"
              min={2}
              max={52}
              value={count || ''}
              onChange={(e) => change({ count: Number(e.target.value) })}
            />
          </Field>
          <Button
            variant="quiet"
            aria-label="Remove recurrence"
            onClick={() => change({ repeat: undefined, count: 2 })}
          >
            <X />
          </Button>
          <small>{task.target ? 'Starts on the due date' : 'Choose a first due date below'}</small>
        </motion.div>
      )}
      {link !== undefined && (
        <motion.div {...reveal} className="line tc-extra">
          <Input
            type="url"
            required
            data-extra="link"
            aria-label="Link"
            placeholder="https://"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <Button variant="quiet" aria-label="Remove link" onClick={() => setLink()}>
            <X />
          </Button>
        </motion.div>
      )}
      {children.map((value, i) => (
        <motion.div {...reveal} key={i} className="line tc-extra">
          <Input
            required
            maxLength={500}
            data-extra="child"
            aria-label={'Sub-issue ' + (i + 1)}
            placeholder="Sub-issue title"
            value={value}
            onChange={(e) => change({ children: children.map((v, j) => (i === j ? e.target.value : v)) })}
          />
          <Button
            variant="quiet"
            aria-label={'Remove sub-issue ' + (i + 1)}
            onClick={() => change({ children: children.filter((_, j) => j !== i) })}
          >
            <X />
          </Button>
        </motion.div>
      ))}
    </>
  )
}

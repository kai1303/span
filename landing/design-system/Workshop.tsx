import { useState } from 'react'
import { ArrowRight, RotateCcw } from 'lucide-react'
import { motion } from 'motion/react'
import { AgentWorkshop, type Station } from '../../src/design-system/AgentWorkshop'
import { ScrambleAction } from './ScrambleAction'
import { useControlMotion } from '../../src/design-system/motion'

export type TaskStep = { at: Station; label: string; detail: string; action: string }

export function Workshop({ steps }: { steps: TaskStep[] }) {
  const [index, setIndex] = useState(0)
  const { reduced, update } = useControlMotion()
  const step = steps[index]
  const done = index === steps.length - 1
  return (
    <div className="workshop">
      <AgentWorkshop
        at={step.at}
        result={done ? 'pass' : 'pending'}
        instant={reduced}
        available={steps.map((item) => item.at)}
        select={(at) => setIndex(steps.findIndex((item) => item.at === at))}
      />
      <div className="work-steps" role="group" aria-label="Example stages">
        {steps.map(({ label }, i) => (
          <ScrambleAction key={label} pressed={index === i} onClick={() => setIndex(i)} label={label} />
        ))}
      </div>
      <div className="work-update">
        <div aria-live="polite">
          <motion.p key={step.at} {...update}>
            {step.detail}
          </motion.p>
        </div>
        <ScrambleAction
          className="action primary"
          onClick={() => setIndex(done ? 0 : index + 1)}
          label={step.action}
          trailing={done ? <RotateCcw size={15} /> : <ArrowRight size={15} />}
        />
      </div>
    </div>
  )
}

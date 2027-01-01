import { ScrambleAction } from './design-system/ScrambleAction'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Modal } from '../src/design-system/primitives/Modal'
import { MotionButton } from '../src/design-system/primitives/actions'
import { useControlMotion } from '../src/design-system/motion'
import home from './home.png'
import knowledge from './knowledge.png'
import factory from './factory.png'
import infrastructure from './infrastructure.png'

export const overview = {
  image: home,
  title: 'Home',
  alt: 'Priorities for the payment migration alongside a graph of related work and today’s calendar.',
  detail:
    'Start with an overdue decision. See which people and projects it affects before you plan your day.',
}
export const features = [
  {
    image: knowledge,
    title: 'Knowledge graph',
    alt: 'A ring of connections between people, projects, code and operations.',
    detail: 'Trace a blocked release back to a decision, its owner, and the services that depend on it.',
  },
  {
    image: factory,
    title: 'Software Factory',
    alt: 'Agent activity across intake, coding, testing, review and delivery.',
    detail: 'Review the code and tests from AI agents before you approve a pull request.',
  },
  {
    image: infrastructure,
    title: 'Infrastructure',
    alt: 'A topology map linking workloads, services and operational records.',
    detail: 'Follow an incident through the affected services to find the right owner and runbook.',
  },
]
const tour = [overview, ...features]

export function Tour({ close }: { close: () => void }) {
  const [index, select] = useState(0)
  const { update, interactive } = useControlMotion()
  const slide = tour[index]
  return (
    <Modal
      title="Workspace tour"
      onClose={close}
      footer={
        <>
          <span aria-live="polite">
            {index + 1} / {tour.length}
          </span>
          <MotionButton
            {...interactive}
            aria-label="Previous view"
            disabled={index === 0}
            onClick={() => select(index - 1)}
          >
            <ArrowLeft size={17} />
          </MotionButton>
          <ScrambleAction
            className="action primary"
            onClick={() => (index === tour.length - 1 ? close() : select(index + 1))}
            label={index === tour.length - 1 ? 'Done' : 'Next'}
            trailing={<ArrowRight size={15} />}
          />
        </>
      }
    >
      <motion.div className="slide" key={index} {...update}>
        <div aria-live="polite">
          <h2>{slide.title}</h2>
          <p>{slide.detail}</p>
        </div>
        <a
          href={slide.image}
          aria-label={'Open full-size ' + slide.title + ' screenshot'}
          target="_blank"
          rel="noreferrer"
        >
          <img src={slide.image} alt={slide.alt} width={1320} height={810} />
        </a>
      </motion.div>
    </Modal>
  )
}

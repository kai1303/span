import { useEffect } from 'react'
import { ArrowRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Anchor } from '../design-system/primitives/actions'
import { SpanBrand } from '../design-system/SpanBrand'
import { useControlMotion } from '../design-system/motion'
import { workspaceLink } from './entry'
import './choose-role.css'

const choices = [
  ['em', 'Engineering manager', 'Prepare for 1:1s, track project health and review team goals.'],
  ['ic', 'Individual contributor', 'Plan your day, track open tasks and make time for focused work.'],
] as const

export function ChooseRole({ example }: { example: boolean }) {
  const { reveal } = useControlMotion()
  useEffect(() => {
    document.title = 'Choose your role · Span'
  }, [])

  return (
    <main className="dm role-entry">
      <motion.div className="role-picker" {...reveal}>
        <div className="role-brand">
          <SpanBrand />
          <span aria-hidden="true">Span</span>
        </div>
        <h1>Choose your role</h1>
        <p>
          {example
            ? 'Explore a sample workspace for each role.'
            : 'Each workspace has its own records and integrations.'}
        </p>
        <div className="role-options">
          {choices.map(([role, title, description]) => (
            <Anchor
              key={role}
              className="role-option pane"
              data-role={role}
              href={workspaceLink(example, role)}
            >
              <span className="role-art" aria-hidden="true">
                <span className="role-icon">
                  {Array.from({ length: role === 'em' ? 3 : 1 }, (_, index) => (
                    <span className="role-cube" key={index}>
                      <span className="cube-top" />
                      <span className="cube-left" />
                      <span className="cube-front" />
                      <span className="cube-right" />
                    </span>
                  ))}
                </span>
              </span>
              <span className="role-label">
                {title}
                <ArrowRight aria-hidden />
              </span>
              <span className="role-description">{description}</span>
            </Anchor>
          ))}
        </div>
        <small>You can switch roles in the sidebar anytime.</small>
      </motion.div>
    </main>
  )
}

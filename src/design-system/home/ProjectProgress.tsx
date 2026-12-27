import { ProgressBar } from '../primitives/ProgressBar'
import { motion, useReducedMotion } from 'motion/react'
import { color, number, blank } from './chartTheme'
export function ProjectProgress({
  projects,
}: {
  projects: { id: string; label: string; completed: number; total: number; color?: string }[]
}) {
  const reduced = useReducedMotion()
  if (!projects.length) return blank
  return (
    <div className="hm-projects">
      {projects.map(({ id, label, completed, total, color: fill }, index) => {
        const percent = total > 0 ? Math.min(100, Math.max(0, Math.round((completed / total) * 100))) : null
        const count = number(completed) + ' of ' + number(total)
        return (
          <motion.div
            className="hm-project"
            key={id}
            whileHover={{ filter: 'brightness(1.16)' }}
            transition={{ duration: reduced ? 0 : 0.14 }}
          >
            <span>{label}</span>
            <small>{count}</small>
            <ProgressBar
              className="hm-meter"
              label={label}
              value={percent}
              color={fill ?? color(index)}
              valueText={total > 0 ? count + ' issues complete' : 'No issues'}
            />
            <strong>{percent === null ? '—' : percent + '%'}</strong>
          </motion.div>
        )
      })}
    </div>
  )
}

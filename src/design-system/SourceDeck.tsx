import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { Button } from './primitives'
import './source-deck.css'

type Source = { title: string; kind: string; note: string; detail: ReactNode }

export function SourceDeck({ sources }: { sources: Source[] }) {
  const [index, select] = useState(0)
  const { update, reduced, transition } = useControlMotion()
  const current = sources[index] ? index : 0
  const source = sources[current]
  if (!source) return null
  return (
    <div className="ds-source-deck">
      <div role="group" aria-label="Sources">
        {sources.map(({ title, note }, i) => (
          <Button key={i} aria-pressed={i === current} onClick={() => select(i)}>
            <span>{i + 1}</span>
            <span className="clip">{title}</span>
            <small>{note}</small>
          </Button>
        ))}
      </div>
      <div className="ds-source-sheet">
        <svg aria-hidden viewBox="0 0 84 72" fill="var(--raised)" stroke="var(--dim)" strokeLinejoin="round">
          {[0, 1, 2].map((i) => (
            <motion.g
              key={i}
              initial={false}
              animate={{ y: i === current % 3 && !reduced ? -8 : 0 }}
              transition={transition}
              stroke={i === current % 3 ? 'var(--link)' : 'var(--dim)'}
            >
              <g transform={'translate(' + (4 + i * 9) + ' ' + (9 + i * 8) + ')'}>
                <path d="M0 14 49 0v31L0 45Z" />
                <path d="M7 20l32-9M7 26l24-7M7 32l15-4" strokeWidth="2" />
              </g>
            </motion.g>
          ))}
          <path d="M22 51l49-14v15L22 66Z" fill="var(--pane)" />
          <path d="M39 54l14-4" stroke="var(--link)" strokeWidth="3" />
        </svg>
        <motion.div key={current} {...update}>
          <small role="status">
            {current + 1} · {source.kind}
          </small>
          {source.detail}
        </motion.div>
      </div>
    </div>
  )
}

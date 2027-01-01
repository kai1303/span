import { useEffect, useRef, useState } from 'react'
import { useInView } from 'motion/react'
import { useControlMotion } from '../../src/design-system/motion'
import { AgentWorkshop } from '../../src/design-system/AgentWorkshop'
import pipeline from './ci-pipeline.svg?raw'
import gateway from './api-gateway.svg?raw'
import history from './version-control.svg?raw'
import privacy from './encryption.svg?raw'
import './features.css'

// Only bundled, self-contained free illustrations can enter the artwork slot.
const artwork = { pipeline, gateway, history, privacy }
type Props = { art: keyof typeof artwork | 'agent'; title: string; detail: string }

const stops = ['plan', 'write', 'test', 'sum'] as const

function AgentLoop({ running, reduced }: { running: boolean; reduced: boolean }) {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setStep((i) => (i + 1) % stops.length), 1450)
    return () => window.clearInterval(timer)
  }, [running])
  return (
    <AgentWorkshop
      at={reduced ? 'plan' : stops[step]}
      instant={!running}
      result="pass"
      available={[]}
      select={() => {}}
    />
  )
}

export function FeatureTile({ art, title, detail }: Props) {
  const { reduced } = useControlMotion()
  const tile = useRef<HTMLElement>(null)
  const visible = useInView(tile)
  const running = visible && !reduced
  return (
    <article ref={tile} className={'feature-tile ' + art} data-running={running}>
      <h3>{title}</h3>
      <span className="tile-copy">{detail}</span>
      {art === 'agent' ? (
        <AgentLoop running={running} reduced={reduced} />
      ) : (
        <span className="tile-art" aria-hidden="true" dangerouslySetInnerHTML={{ __html: artwork[art] }} />
      )}
    </article>
  )
}

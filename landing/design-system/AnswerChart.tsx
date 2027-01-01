import { useState } from 'react'
import { motion } from 'motion/react'
import { ChartNoAxesColumn, ChartSpline, ChartPie } from 'lucide-react'
import { ShaderField, glow, soft, type Spot } from '../../src/design-system/IllosField'
import { ScrambleAction } from './ScrambleAction'
import { useControlMotion } from '../../src/design-system/motion'
import './answers.css'

export type Answer = {
  question: string
  summary: string
  shape: 'line' | 'columns' | 'ring'
  labels: string[]
  values: number[]
  unit: string
}

const icons = { line: ChartSpline, columns: ChartNoAxesColumn, ring: ChartPie }

// Blend the three density fields in the same cells as the selection changes.
function density({ x, y, w, h, v }: Spot) {
  const u = x / w
  const level = 1 - y / h
  const count = v.length - 3
  const i = Math.min(count - 1, Math.floor(u * count))
  const index = Math.max(0, Math.min(count - 1, u * count - 0.5))
  const base = Math.floor(index)
  const line = v[base + 3] + (index - base) * (v[Math.min(count - 1, base + 1) + 3] - v[base + 3])
  const bar = v[i + 3]
  const shade = (value: number) =>
    soft(value + 0.01, value - 0.035, level) * (0.17 + 0.57 * level) + glow(value - level, 0.023) * 0.8
  const radius = Math.hypot(x - w / 2, y - h / 2) / Math.min(w, h)
  const angle = (Math.atan2(y - h / 2, x - w / 2) / (Math.PI * 2) + 1.25) % 1
  const ring = soft(0.26, 0.29, radius) * soft(0.48, 0.45, radius) * (angle < v[3] ? 0.96 : 0.21)
  return v[0] * shade(line) + v[1] * shade(bar) * Number(Math.abs(u * count - i - 0.5) < 0.36) + v[2] * ring
}

export function AnswerChart({ answers }: { answers: Answer[] }) {
  const [index, select] = useState(0)
  const { update } = useControlMotion()
  const { shape, labels, summary, values, unit } = answers[index]
  const ring = shape === 'ring'
  const max = Math.max(1, ...values)
  const normalized = values.map((n) => (ring ? n / 100 : (0.82 * n) / max))
  const target = [Number(shape === 'line'), Number(shape === 'columns'), Number(ring), ...normalized]
  return (
    <div className="answers">
      <div className="questions">
        <h2>Ask about delivery.</h2>
        <p>Explore an example team’s release history.</p>
        <div role="group" aria-label="Example questions">
          {answers.map(({ question, shape }, i) => {
            const Icon = icons[shape]
            return (
              <ScrambleAction
                key={question}
                pressed={i === index}
                onClick={() => select(i)}
                leading={<Icon size={17} />}
                label={question}
              />
            )
          })}
        </div>
      </div>
      <div className="answer-panel">
        <div aria-live="polite">
          <motion.p key={summary} {...update}>
            {summary}
          </motion.p>
        </div>
        <div className="plot">
          <ShaderField field={density} to={target} />
          {ring ? (
            <strong>{values[0]}%</strong>
          ) : (
            <div className="plot-labels">
              {labels.map((label, i) => (
                <div key={label}>
                  <span style={{ bottom: normalized[i] * 100 + '%' }}>
                    {values[i]}
                    {unit}
                  </span>
                  <small>{label}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

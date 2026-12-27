import type { ComponentType } from 'react'
import { MotionButton } from '../primitives'
import { useControlMotion } from '../motion'
import { AgentMark } from './AgentMark'

export type Welcome = {
  heading: string
  description: string
  suggestions: { label: string; icon: ComponentType; prompt: string }[]
}
export function AgentWelcome({
  heading,
  description,
  suggestions,
  choose,
}: Welcome & { choose: (prompt: string) => void }) {
  const { interactive } = useControlMotion()
  return (
    <div className="cp-welcome">
      <AgentMark />
      <h2>{heading}</h2>
      <p>{description}</p>
      <div className="line cp-prompts">
        {suggestions.map(({ label, icon: Icon, prompt }) => (
          <MotionButton key={label} variant="pill" {...interactive} onClick={() => choose(prompt)}>
            <Icon />
            {label}
          </MotionButton>
        ))}
      </div>
    </div>
  )
}

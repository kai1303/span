import { TwoToneIcon, type TwoToneGlyph } from '../TwoToneIcon'
import { MotionButton } from '../primitives'
import { useControlMotion } from '../motion'
import { useWelcomeEffect } from './useWelcomeEffect'

export type Welcome = {
  heading: string
  description?: string
  suggestions: { label: string; icon: TwoToneGlyph; prompt: string; preview?: string }[]
}

export function AgentWelcome({ heading, description }: Pick<Welcome, 'heading' | 'description'>) {
  const { canvas, effect, events, reduced } = useWelcomeEffect()
  return (
    <div className="cp-welcome" role="group" aria-label={heading} {...events}>
      {!reduced && <canvas ref={canvas} data-effect={effect} aria-hidden="true" width={0} height={0} />}
      {description && <p>{description}</p>}
    </div>
  )
}

export function AgentSuggestions({
  suggestions,
  choose,
}: Pick<Welcome, 'suggestions'> & { choose: (prompt: string) => void }) {
  const { interactive } = useControlMotion()
  return (
    <div className="cp-prompts" role="group" aria-label="Suggested prompts">
      {suggestions.map(({ label, icon, prompt, preview }) => {
        const detail = preview ?? (prompt.startsWith(label + ' ') ? prompt.slice(label.length + 1) : prompt)
        return (
          <MotionButton
            key={label}
            variant="pill"
            {...interactive}
            aria-label={label}
            aria-description={detail}
            onClick={() => choose(prompt)}
          >
            <TwoToneIcon {...icon} size="auto" />
            <span className="clip">{label}</span>
            <span className="cp-prompt-detail">— {detail}</span>
          </MotionButton>
        )
      })}
    </div>
  )
}

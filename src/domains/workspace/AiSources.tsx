import { useState } from 'react'
import { motion } from 'motion/react'
import { ChevronDown } from 'lucide-react'
import { Button, Checkbox, Field, Pill, useControlMotion } from '../../design-system'
import { IntegrationLogo } from './IntegrationLogo'
import { sources, type Source, type SourceId } from './syncReview'

type Props = {
  automated?: boolean
  agentName: string
  available: Source[]
  selected: Source[]
  calendarDetails: boolean
  shareCalendar: (value: boolean) => void
  text: boolean
  busy: boolean
  select: (selection: Source[]) => void
  include: (value: boolean) => void
  setup: (id: SourceId) => void
}

export function AiSources({
  automated,
  agentName,
  available,
  selected,
  text,
  busy,
  select,
  include,
  calendarDetails,
  shareCalendar,
  setup,
}: Props) {
  const [more, showMore] = useState(false)
  const { reveal, transition } = useControlMotion()
  const others = (Object.keys(sources) as SourceId[]).filter((id) => !available.some((s) => s.id === id))
  return (
    <>
      {!automated && (
        <div className="ai-intro">
          {available.length
            ? 'Only selected data goes to ' + agentName + '. You review suggestions before saving tasks.'
            : 'Connect or resume a source to start a sync.'}
        </div>
      )}
      {available.map((source) => {
        const { id, scope } = source
        const { name, detail } = sources[id]
        const chosen = selected.some((s) => s.id === id && s.binding === source.binding && s.scope === scope)
        return (
          <div key={id} className="ai-choice" data-chosen={chosen}>
            <Field className="ai-row">
              <IntegrationLogo id={id} />
              <span className="ai-copy">
                <span className="ai-identity">
                  <strong>{name}</strong>
                  <small>{scope}</small>
                </span>
                <small id={'ai-read-' + id}>
                  {id === 'gmail' && chosen && text
                    ? 'Up to 6 messages with text excerpts. Google approval is required. Attachments stay in Gmail.'
                    : detail}
                </small>
              </span>
              <Checkbox
                aria-label={'Include ' + name}
                aria-describedby={'ai-read-' + id}
                checked={chosen}
                disabled={busy}
                onChange={(e) => {
                  const rest = selected.filter((s) => s.id !== id)
                  select(e.target.checked ? [...rest, source] : rest)
                  if (id === 'gmail') include(false)
                  if (id === 'googlecalendar') shareCalendar(false)
                }}
              />
            </Field>
            {id === 'googlecalendar' && chosen && (
              <motion.div {...reveal} className="ai-permission">
                <Field className="line">
                  <Checkbox
                    checked={calendarDetails}
                    disabled={busy}
                    aria-describedby="calendar-details-scope"
                    onChange={(e) => shareCalendar(e.target.checked)}
                  />
                  {automated ? 'Include event details on every run' : 'Include event details for this run'}
                </Field>
                <small id="calendar-details-scope">
                  Share description excerpts and meeting format with {agentName} for more specific preparation
                  tasks. Descriptions may contain private information.
                </small>
              </motion.div>
            )}
            {!automated && id === 'gmail' && chosen && (
              <motion.div {...reveal} className="ai-permission">
                <Field className="line">
                  <Checkbox checked={text} disabled={busy} onChange={(e) => include(e.target.checked)} />
                  Include Gmail message text for this run
                </Field>
              </motion.div>
            )}
          </div>
        )
      })}
      {!automated && !!others.length && !!available.length && (
        <Button className="ai-more" variant="quiet" aria-expanded={more} onClick={() => showMore(!more)}>
          <motion.span animate={{ rotate: more ? 180 : 0 }} transition={transition}>
            <ChevronDown size={14} />
          </motion.span>
          Other sources <Pill>{others.length}</Pill>
        </Button>
      )}
      {!automated && !!others.length && (!available.length || more) && (
        <motion.div {...reveal} className="ai-others">
          {others.map((id) => (
            <Button
              variant="quiet"
              className="ai-setup"
              key={id}
              disabled={busy}
              aria-label={'Set up ' + sources[id].name}
              onClick={() => setup(id)}
            >
              <IntegrationLogo id={id} />
              {sources[id].name}
              <small>Set up</small>
            </Button>
          ))}
        </motion.div>
      )}
    </>
  )
}

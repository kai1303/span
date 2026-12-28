import { useState } from 'react'
import { ExternalLink, Plus } from 'lucide-react'
import { Anchor, Button, Field, Input, Modal, Panel } from '../../design-system/primitives'
import { active, matchSkills, type Candidate, type Position } from './model'

type Props = {
  position: Position
  candidates: Candidate[]
  add: (id: string) => void
  close: () => void
  open: (candidate: Candidate) => void
}
export function Sourcing({ position, candidates, add, close, open }: Props) {
  const [keywords, edit] = useState(
    [position.title, ...position.position.skills.split(',')]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' '),
  )
  const [github, query] = useState('')
  const pool = candidates.filter((r) => active(r) && !r.candidate.positionId)
  return (
    <Modal
      title={'Source candidates · ' + position.title}
      onClose={close}
      footer={
        <Button
          variant="primary"
          onClick={() => {
            close()
            add(position.id)
          }}
        >
          <Plus />
          Add candidate
        </Button>
      }
    >
      <div className="hi-form">
        <small>
          Review your search terms before opening either site. Only the search text goes to that site. Add
          promising profiles manually.
        </small>
        <Field className="em-field">
          LinkedIn keywords
          <Input value={keywords} onChange={(e) => edit(e.target.value)} maxLength={500} />
        </Field>
        <div className="hi-links">
          {keywords.trim() && (
            <Anchor
              target="_blank"
              rel="noreferrer"
              href={
                'https://www.linkedin.com/search/results/people/?' +
                new URLSearchParams({ keywords: keywords.trim() })
              }
            >
              Search LinkedIn
              <ExternalLink />
            </Anchor>
          )}
        </div>
        <Field className="em-field">
          GitHub user search
          <Input
            value={github}
            onChange={(e) => query(e.target.value)}
            placeholder="language:Go location:Vietnam"
            maxLength={500}
          />
        </Field>
        <div className="hi-links">
          {github.trim() && (
            <Anchor
              target="_blank"
              rel="noreferrer"
              href={'https://github.com/search?' + new URLSearchParams({ type: 'users', q: github.trim() })}
            >
              Search GitHub
              <ExternalLink />
            </Anchor>
          )}
        </div>
        <Panel className="hi-steps hi-record">
          <h2>Talent pool · {pool.length}</h2>
          {!pool.length && <small>Candidates without a position appear here.</small>}
          {pool.map((r) => {
            const { matched, total } = matchSkills(r.candidate.skills, position.position.skills)
            return (
              <Button
                key={r.id}
                className="line hi-tools"
                onClick={() => {
                  close()
                  open(r)
                }}
              >
                {r.title}
                <small className="end">
                  {total ? matched.length + ' of ' + total + ' skills listed' : r.candidate.source}
                </small>
              </Button>
            )
          })}
        </Panel>
      </div>
    </Modal>
  )
}

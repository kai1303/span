import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { recordGlyphs, workspaceGlyphs } from '../design-system/workspaceGlyphs'
import { Glyph } from '../controls/Status'
import { X } from 'lucide-react'
import { Button, Select, MultiSelect, Initials } from '../design-system/primitives'
import type { FieldProps } from '../domains/contracts'
import type { Kind } from '../workspace'

export const canLinkProject = (kind: Kind) =>
  !['person', 'stakeholder', 'objective', 'project'].includes(kind)
const canAssign = (kind: Kind) =>
  [
    'project',
    'issue',
    'risk',
    'decision',
    'commitment',
    'strategy',
    'objective',
    'service',
    'incident',
    'deployment',
  ].includes(kind)

export function ProjectLink({ item, items, update }: FieldProps) {
  return (
    <Select<string>
      label="Project"
      value={item.projectId}
      options={[
        { value: '', label: 'No project', icon: <TwoToneIcon {...recordGlyphs.project} size={16} /> },
        ...items
          .filter((r) => r.kind === 'project')
          .map((r) => ({ value: r.id, label: r.title, icon: <Glyph item={r} /> })),
      ]}
      onChange={(projectId) => update({ projectId })}
    />
  )
}

export function OwnerLink({ item, items, update }: FieldProps) {
  if (!canAssign(item.kind)) return null
  return (
    <Select<string>
      label="Owner"
      value={item.owner ?? ''}
      options={[
        {
          value: '',
          label: item.owner ? 'Unassigned' : 'Assign',
          icon: <TwoToneIcon {...workspaceGlyphs.person} size={16} />,
        },
        ...items
          .filter((r) => r.kind === 'person' || r.kind === 'stakeholder')
          .map((r) => ({ value: r.id, label: r.title, icon: <Initials name={r.title} /> })),
      ]}
      onChange={(owner) => update({ owner: owner || undefined })}
    />
  )
}

export function Links(props: FieldProps) {
  return (
    <>
      {canLinkProject(props.item.kind) && (
        <div className="em-field">
          <span>Project</span>
          <ProjectLink {...props} />
        </div>
      )}
      {canAssign(props.item.kind) && (
        <div className="em-field">
          <span>Owner</span>
          <OwnerLink {...props} />
        </div>
      )}
      {!['service', 'incident', 'deployment'].includes(props.item.kind) && (
        <RelatedLinks {...props} compact={['issue', 'link', 'document'].includes(props.item.kind)} />
      )}
    </>
  )
}

export function RelatedLinks({ item, items, update, compact }: FieldProps & { compact?: boolean }) {
  const { kind } = item
  if (kind === 'person' || kind === 'stakeholder' || kind === 'delegation') return null
  const contacts = items.filter((r) => r.kind === 'person' || (r.kind === 'stakeholder' && kind !== 'growth'))
  const single = kind === 'growth' || (kind === 'meeting' && item.category === '1:1')
  const people = item.people ?? []
  const selected = contacts.filter((r) => people.includes(r.id))
  return (
    <>
      {['project', 'strategy', 'metric'].includes(kind) && (
        <div className="em-field">
          Objective
          <Select
            label="Objective"
            value={item.objectiveId ?? ''}
            options={[
              { value: '', label: 'No objective' },
              ...items.filter((r) => r.kind === 'objective').map((r) => ({ value: r.id, label: r.title })),
            ]}
            onChange={(value) => update({ objectiveId: value || undefined })}
          />
        </div>
      )}
      {single ? (
        <div className="em-field">
          {kind === 'growth' ? 'Team member' : 'Participant'}
          <Select
            label={kind === 'growth' ? 'Team member' : 'Participant'}
            value={people.length === 1 ? people[0] : ''}
            options={[
              {
                value: '',
                disabled: true,
                icon: <TwoToneIcon {...workspaceGlyphs.person} size={16} />,
                label: contacts.length ? 'Choose one person' : 'Add a team member first',
              },
              ...contacts.map((r) => ({ value: r.id, label: r.title, icon: <Initials name={r.title} /> })),
            ]}
            onChange={(value) =>
              update({ people: [value], ...(kind === 'growth' ? { sourceId: undefined } : {}) })
            }
            required
          />
        </div>
      ) : (
        (!compact || contacts.length > 0) &&
        !['pulse', 'budget', 'metric', 'report'].includes(kind) && (
          <>
            <div className="em-field">
              <span>{kind === 'meeting' ? 'Participants' : 'People'}</span>
              <MultiSelect
                label={kind === 'meeting' ? 'Participants' : 'People'}
                value={people}
                options={contacts.map((r) => ({
                  value: r.id,
                  label: r.title,
                  icon: <Initials name={r.title} />,
                }))}
                onChange={(people) => update({ people })}
                disabled={!contacts.length}
              />
              {!contacts.length && <small>No people yet</small>}
            </div>
            {selected.length > 0 && (
              <div className="line em-wide em-contacts">
                {selected.map((r) => (
                  <Button
                    key={r.id}
                    aria-label={'Remove ' + r.title}
                    variant="pill"
                    onClick={() => update({ people: people.filter((id) => id !== r.id) })}
                  >
                    <span className="clip">{r.title}</span>
                    <X />
                  </Button>
                ))}
              </div>
            )}
          </>
        )
      )}
    </>
  )
}

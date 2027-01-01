import { useState } from 'react'
import { Button, Modal, Panel, Pill, Select } from '../../design-system'
import { agentNames } from './agents'
import { changedFields, type Snapshot, type Version } from './studioFeatures'

function Details({ title, data }: { title: string; data: Snapshot }) {
  return (
    <Panel className="pub-body studio-column">
      <strong>{title}</strong>
      <div>
        {data.profile.name} · {agentNames[data.profile.agent]}
      </div>
      <small>Skill · {data.skill?.name ?? 'None'}</small>
      <small>Instructions</small>
      <div className="studio-result">{data.profile.instructions}</div>
      <small>Knowledge · {data.links?.length ?? 0} linked sources</small>
      <div className="studio-result">{data.knowledge || 'None'}</div>
      <small>Memory</small>
      <div className="studio-result">{data.memory || 'None'}</div>
      <small>Test suite · {data.scenarios.length}</small>
      {data.scenarios.map((item, index) => (
        <div className="studio-result" key={index}>
          <strong>{item.name}</strong>
          {'\n' + item.input}
          {item.expected && '\nExpected text · ' + item.expected}
        </div>
      ))}
      <small>Allowed in Studio</small>
      <div>
        {[
          data.permissions.memory && 'Memory',
          data.permissions.knowledge && 'Knowledge',
          data.permissions.workspace && 'Span MCP with opt-in',
          data.permissions.delegation && 'Delegation',
        ]
          .filter(Boolean)
          .join(' · ') || 'None'}
      </div>
    </Panel>
  )
}

export function StudioVersions({
  versions,
  draft,
  restore,
  close,
}: {
  versions: Version[]
  draft: Snapshot
  restore: (v: Version) => void
  close: () => void
}) {
  const [index, select] = useState(0)
  const version = versions[index]
  const changes = version ? changedFields(version, draft) : []
  return (
    <Modal
      title="Agent versions"
      size="project"
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close}>
            Back
          </Button>
          {version && (
            <Button variant="primary" disabled={!changes.length} onClick={() => restore(version)}>
              Restore to draft
            </Button>
          )}
        </>
      }
    >
      <div className="pub-body studio-comparison">
        <small>
          Saving a configuration change keeps the last five versions. Restoring replaces your draft. Save the
          profile to apply it. Run history and pricing stay unchanged.
        </small>
        {version ? (
          <>
            <div className="line studio-tools">
              <Select
                label="Saved version"
                value={String(index)}
                options={versions.map((v, i) => ({
                  value: String(i),
                  label: 'Version ' + v.number + ' · ' + new Date(v.at).toLocaleString(),
                }))}
                onChange={(id) => select(Number(id))}
              />
              {changes.length ? (
                changes.map((label) => <Pill key={label}>{label}</Pill>)
              ) : (
                <small>Matches this draft</small>
              )}
            </div>
            <div className="studio-workspace">
              <Details title={'Version ' + version.number} data={version} />
              <Details title="Current draft" data={draft} />
            </div>
          </>
        ) : (
          <strong>No earlier versions yet.</strong>
        )}
      </div>
    </Modal>
  )
}

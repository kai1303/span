import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import {
  Anchor,
  Button,
  ConfirmDialog,
  EmptyState,
  LoadingIndicator,
  Notice,
  Panel,
  Pill,
  Select,
  Tooltip,
  useControlMotion,
} from '../../design-system'
import { agentNames, defaultAgent } from './agents'
import { AgentIcon, useInstallations } from './AgentPicker'
import { starters, type AgentProfile } from './agentProfiles'
import { ProfileEditor } from './ProfileEditor'
import { example } from './repository'
import { emptyStudio, type ProfileUpdate } from './studioRequests'
import { copyProfile, duplicate } from './studioFeatures'
import { loadStudio, useAutomations } from './useAutomations'
import './studio.css'

type Dialog =
  | { type: 'remove'; id: string; profile: AgentProfile }
  | ({ type: 'edit'; id?: string } & ProfileUpdate)

export default function AgentStudio() {
  const [dialog, show] = useState<Dialog>()
  const { data, pending, error, busy, change, reset, refresh } = useAutomations(!!dialog)
  const { connected, checking, error: unavailable } = useInstallations(!example)
  const { reveal } = useControlMotion()
  const profiles = data?.profiles ?? {}
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const version = useRef<number | undefined>(undefined)
  useEffect(() => () => controller.current?.abort(), [])
  const locked = loading || pending || busy || !data?.profiles
  function open(next?: Dialog) {
    reset()
    setLoadError('')
    show(next)
  }
  function create(starter = { name: '', instructions: '' }) {
    version.current = undefined
    open({
      type: 'edit',
      studio: emptyStudio,
      profile: { ...starter, agent: example ? 'codex' : defaultAgent() },
    })
  }
  async function edit(id: string, copy = false) {
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    setLoadError('')
    try {
      const detail = await loadStudio(id, request.signal)
      if (request.signal.aborted) return
      if (detail.version !== data?.version) {
        refresh()
        throw Error('The agent list changed. Open the agent again.')
      }
      if (copy) {
        version.current = undefined
        open({
          type: 'edit',
          profile: copyProfile(detail.profile, profiles),
          studio: duplicate(detail.studio),
        })
        return
      }
      version.current = detail.version
      open({ type: 'edit', id, profile: detail.profile, studio: detail.studio })
    } catch (error) {
      if (!request.signal.aborted) setLoadError((error as Error).message)
    } finally {
      setLoading(false)
    }
  }
  async function save(update?: ProfileUpdate, keepOpen = false) {
    const id = dialog?.id
    const ok = await change(
      !update ? 'DELETE' : id ? 'PUT' : 'POST',
      '/profiles' + (id ? '/' + id : ''),
      update,
      update ? version.current : undefined,
    )
    if (ok && keepOpen && version.current !== undefined) version.current++
    if (ok && !keepOpen) open()
    return ok
  }
  return (
    <motion.div {...reveal} className="studio">
      <div className="line studio-tools">
        <h2>My agents</h2>
        <Anchor className="quiet end" href="#/workflow-builder">
          Workflow Builder
        </Anchor>
        {!!Object.keys(profiles).length && (
          <Select
            label="Use agent as template"
            triggerLabel="Use as template"
            value=""
            disabled={locked}
            options={Object.entries(profiles).map(([value, p]) => ({
              value,
              label: p.name + ' · ' + agentNames[p.agent],
            }))}
            onChange={(key) => {
              version.current = undefined
              open({ type: 'edit', profile: copyProfile(profiles[key], profiles), studio: emptyStudio })
            }}
          />
        )}
        <Button variant="primary" disabled={locked} onClick={() => create()}>
          <Plus />
          New agent
        </Button>
      </div>
      {example && <Notice>Example profiles last until reload. Provider calls and schedules are off.</Notice>}
      {busy && <Notice role="status">A sync is running. Editing resumes when it finishes.</Notice>}
      {!dialog && (error || (data && !data.profiles)) && (
        <Notice role="alert">
          {error || 'Restart the updated Span API to enable profiles.'}{' '}
          <Button variant="quiet" onClick={refresh}>
            Refresh
          </Button>
        </Notice>
      )}
      {loading && <LoadingIndicator block label="Loading agent data" />}
      {loadError && <Notice role="alert">{loadError}</Notice>}
      {!data && !error && <LoadingIndicator block label="Loading agent profiles" />}
      {data?.profiles && !Object.keys(profiles).length && (
        <EmptyState>Choose a starter below or create your own agent.</EmptyState>
      )}
      <div className="studio-grid">
        {Object.entries(profiles).map(([id, p]) => (
          <Panel key={id} className="pane studio-card" aria-label={p.name}>
            <div className="line">
              <AgentIcon id={p.agent} />
              <h3>{p.name}</h3>
            </div>
            <div className="line">
              <small>{agentNames[p.agent]}</small>
              {!example && (
                <Pill tone={connected.includes(p.agent) ? 'positive' : 'neutral'}>
                  {connected.includes(p.agent)
                    ? 'Connected'
                    : unavailable
                      ? 'Unavailable'
                      : checking
                        ? 'Checking…'
                        : 'Check setup'}
                </Pill>
              )}
            </div>
            <p>{p.instructions}</p>
            <div className="line studio-tools">
              <Anchor className="pill action" href={'#/workflow-builder?profile=' + encodeURIComponent(id)}>
                Use in workflow
              </Anchor>
              <Button variant="quiet" disabled={locked} onClick={() => edit(id)}>
                {example ? 'Edit' : 'Edit & test'}
              </Button>
              <Tooltip
                variant="icon"
                className="end"
                aria-label={'Duplicate ' + p.name}
                hint="Duplicate with private context and tests"
                disabled={locked}
                onClick={() => edit(id, true)}
              >
                <Copy />
              </Tooltip>
              <Button
                variant="icon"
                aria-label={'Delete ' + p.name}
                disabled={locked}
                onClick={() => open({ type: 'remove', id, profile: p })}
              >
                <Trash2 />
              </Button>
            </div>
          </Panel>
        ))}
      </div>
      <h2>Starter agents</h2>
      <div className="studio-grid">
        {starters.map((s) => (
          <Panel className="pane studio-card" key={s.name}>
            <h3>{s.name}</h3>
            <p>{s.instructions}</p>
            <Button
              variant="action"
              disabled={locked}
              onClick={() => create(s)}
              aria-label={'Customize ' + s.name}
            >
              Customize
            </Button>
          </Panel>
        ))}
      </div>
      <small>
        Templates copy the provider and instructions. Duplicate also copies knowledge, memory and scenarios.
        Each workflow keeps its own copy and source permissions.
      </small>
      {dialog?.type === 'edit' && (
        <ProfileEditor
          initial={dialog.profile}
          studio={dialog.studio}
          id={dialog.id}
          profiles={profiles}
          error={error}
          pending={pending}
          close={() => open()}
          save={save}
        />
      )}
      {dialog?.type === 'remove' && (
        <ConfirmDialog
          title="Delete agent profile?"
          action="Delete profile"
          pending={pending}
          error={error}
          onCancel={() => open()}
          onConfirm={() => save()}
        >
          Delete {dialog.profile.name} and its versions, knowledge, memory, test suite and run history? Saved
          workflows keep their own copy.
        </ConfirmDialog>
      )}
    </motion.div>
  )
}

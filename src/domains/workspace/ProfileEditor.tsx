import { useState } from 'react'
import { Button, Field, Input, Modal, Notice, Panel, Switcher, TextArea } from '../../design-system'
import { AgentPicker } from './AgentPicker'
import { profileProblem, type AgentProfile, type Profiles } from './agentProfiles'
import { StudioPermissions } from './StudioPermissions'
import { StudioVersions } from './StudioVersions'
import { StudioAnalytics } from './StudioAnalytics'
import { StudioHandoff } from './StudioHandoff'
import { archive, conversation, defaults, permitted, playgroundJob, snapshot } from './studioFeatures'
import {
  blankTest,
  suiteJobs,
  suiteProblem,
  type TestRun,
  type TestContext,
  type ProfileUpdate,
  type StudioData,
} from './studioRequests'
import { StudioPlayground } from './StudioPlayground'
import { StudioSources, useStudioSources } from './StudioSources'
import { StudioSkills } from './StudioSkills'
import { StudioSuite } from './StudioSuite'
import { useStudioTests } from './useStudioTests'
import './automations.css'
import './publish.css'

const sections = ['Instructions', 'Knowledge', 'Memory', 'Tools'] as const

type Props = {
  initial: AgentProfile
  studio: StudioData
  id?: string
  profiles: Profiles
  pending: boolean
  error: string
  close: () => void
  save: (update: ProfileUpdate, keepOpen?: boolean) => Promise<boolean>
}

export function ProfileEditor({ initial, studio, id, profiles, pending, error, close, save }: Props) {
  const [draft, set] = useState(initial)
  const [permissions, allow] = useState(studio.permissions ?? defaults)
  const [prices, price] = useState(studio.prices ?? {})
  const [panel, display] = useState<'versions' | 'analytics'>()
  const [parent, follow] = useState<number>()
  const [source, delegate] = useState<TestRun>()
  const [links, setLinks] = useState(studio.links ?? [])
  const linked = useStudioSources(links, permissions.knowledge)
  const [skill, setSkill] = useState(studio.skill)
  const [scenarios, setScenarios] = useState(studio.scenarios ?? [])
  const [section, select] = useState<(typeof sections)[number]>('Instructions')
  const [context, configure] = useState({ ...blankTest, knowledge: studio.knowledge, memory: studio.memory })
  const tests = useStudioTests(
    studio.history,
    id ? (history) => save({ profile: initial, studio: { ...studio, history } }, true) : undefined,
  )
  const invalid = profileProblem(draft, profiles, id) || suiteProblem(scenarios)
  const busy = pending || tests.testing
  const knowledge = [context.knowledge.trim(), linked.text].filter(Boolean).join('\n\n')
  const effective = permitted({ ...context, skill, knowledge }, permissions)
  const blocked = linked.blocked
    ? 'Waiting for linked sources. Refresh or unlink unavailable sources in Knowledge.'
    : effective.knowledge.length > 4000
      ? 'Shorten the reference or unlink a source to stay within 4,000 characters.'
      : ''
  const turns = conversation(tests.history, parent)
  const job = playgroundJob(draft, effective, turns)
  const targets = Object.fromEntries(Object.entries(profiles).filter(([key]) => key !== id))
  const current = {
    profile: { ...draft, name: draft.name.trim(), instructions: draft.instructions.trim() },
    knowledge: context.knowledge,
    memory: context.memory,
    scenarios,
    skill,
    links,
    permissions,
  }
  const versions = studio.versions ?? []
  function saveDraft() {
    const previous = id ? archive(snapshot(initial, studio), current, versions, Date.now()) : []
    return save({
      profile: current.profile,
      studio: {
        knowledge: context.knowledge,
        memory: context.memory,
        history: tests.history,
        ...(scenarios.length && { scenarios }),
        permissions,
        prices,
        skill,
        ...(links.length && { links }),
        ...(previous.length && { versions: previous }),
      },
    })
  }
  function resetThread() {
    follow(undefined)
    tests.reset()
    configure((previous) => ({ ...previous, tools: false }))
  }
  function changeContext(value: Partial<TestContext>) {
    tests.reset()
    configure({ ...context, ...value })
  }
  function patch(value: Partial<AgentProfile>) {
    if (value.agent) {
      if (value.agent !== draft.agent) setSkill(undefined)
      resetThread()
    } else tests.reset()
    set({ ...draft, ...value })
  }
  async function start(savedInput?: string) {
    const next =
      savedInput === undefined
        ? job
        : playgroundJob(draft, { ...effective, input: savedInput, tools: false }, [])
    follow(undefined)
    configure({ ...context, input: next.input, tools: false })
    await tests.runJobs([next])
  }
  return (
    <Modal
      size="project"
      title={id ? 'Edit agent' : 'New agent'}
      onClose={close}
      busy={busy}
      headerAction={
        <AgentPicker
          label="Profile provider"
          disabled={busy}
          value={draft.agent}
          choose={(agent) => patch({ agent })}
        />
      }
      footer={
        <>
          <div className="line studio-tools studio-links">
            {id && (
              <Button variant="quiet" disabled={busy} onClick={() => display('versions')}>
                Versions
              </Button>
            )}
            <Button variant="quiet" disabled={busy} onClick={() => display('analytics')}>
              Analytics
            </Button>
          </div>
          <Button variant="quiet" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !!invalid} onClick={saveDraft}>
            {pending && !tests.testing ? 'Saving…' : 'Save profile'}
          </Button>
        </>
      }
    >
      <div className="pub-body auto-editor studio-editor">
        <div className="studio-workspace">
          <Panel className="pub-body studio-column">
            <Switcher
              label="Agent configuration"
              fit
              options={sections}
              value={section}
              onChange={select}
              panelId="studio-configuration"
            />
            <div className="pub-body" id="studio-configuration" role="tabpanel" aria-label={section}>
              {section === 'Instructions' && (
                <>
                  <Field className="auto-field">
                    Agent name
                    <Input
                      maxLength={70}
                      disabled={busy}
                      value={draft.name}
                      onChange={(e) => patch({ name: e.target.value })}
                    />
                  </Field>
                  <Field className="auto-field">
                    Instructions
                    <TextArea
                      maxLength={800}
                      rows={9}
                      placeholder="Describe the task, evidence to use and expected output"
                      disabled={busy}
                      value={draft.instructions}
                      onChange={(e) => patch({ instructions: e.target.value })}
                    />
                  </Field>
                  <small>{draft.instructions.length} / 800 characters</small>
                </>
              )}
              {section === 'Knowledge' && (
                <>
                  <StudioSources
                    links={links}
                    source={linked}
                    disabled={busy}
                    change={(ids) => {
                      setLinks(ids)
                      tests.reset()
                    }}
                  />
                  <Field className="auto-field">
                    Reference excerpt
                    <TextArea
                      maxLength={4000}
                      rows={9}
                      placeholder="Paste a runbook, spec or other reference"
                      disabled={busy}
                      value={context.knowledge}
                      onChange={(e) => changeContext({ knowledge: e.target.value })}
                    />
                  </Field>
                  <small>
                    Knowledge is {permissions.knowledge ? 'included as a quote' : 'off'} for tests. Manage
                    access in Tools.
                  </small>
                  <Button
                    variant="quiet"
                    disabled={busy || !context.knowledge}
                    onClick={() => changeContext({ knowledge: '' })}
                  >
                    Clear excerpt
                  </Button>
                </>
              )}
              {section === 'Memory' && (
                <>
                  <Field className="auto-field">
                    Agent notes
                    <TextArea
                      maxLength={2000}
                      rows={7}
                      placeholder="Add details to remember across tests"
                      disabled={busy}
                      value={context.memory}
                      onChange={(e) => changeContext({ memory: e.target.value })}
                    />
                  </Field>
                  <small>
                    Memory is {permissions.memory ? 'included' : 'off'} for tests. Follow-ups also include
                    recent conversation excerpts.
                  </small>
                  <Button
                    variant="quiet"
                    disabled={busy || !context.memory}
                    onClick={() => changeContext({ memory: '' })}
                  >
                    Clear notes
                  </Button>
                </>
              )}
              {section === 'Tools' && (
                <StudioSkills
                  key={draft.agent}
                  agent={draft.agent}
                  value={skill}
                  disabled={busy}
                  change={(value) => {
                    setSkill(value)
                    resetThread()
                  }}
                />
              )}
              {section === 'Tools' && (
                <StudioPermissions
                  permissions={permissions}
                  change={(next) => {
                    allow(next)
                    resetThread()
                  }}
                  disabled={busy}
                  tools={effective.tools}
                  codex={draft.agent === 'codex'}
                  grant={(tools) => changeContext({ tools })}
                />
              )}
            </div>
            <small className="studio-scope">
              Save profile keeps knowledge and memory with this agent. Workflows only copy the provider and
              instructions.
            </small>
            {blocked && <small role="status">{blocked}</small>}
            {invalid && <small role="status">{invalid}</small>}
          </Panel>
          <StudioPlayground
            tests={tests}
            suite={
              <StudioSuite
                scenarios={scenarios}
                change={setScenarios}
                input={context.input}
                provider={draft.agent}
                ready={!blocked && !!draft.instructions.trim()}
                disabled={busy}
                tests={tests}
                start={() => {
                  resetThread()
                  void tests.runJobs(suiteJobs(draft, effective, scenarios))
                }}
              />
            }
            saved={!!id}
            request={job.request}
            turns={turns}
            follow={(run) => {
              follow(run?.number)
              changeContext({ input: '', tools: false })
            }}
            delegate={permissions.delegation && Object.keys(targets).length ? delegate : undefined}
            input={context.input}
            memory={!!effective.memory.trim()}
            enter={(input) => changeContext({ input })}
            disabled={busy}
            ready={!blocked && !!draft.instructions.trim()}
            start={start}
          />
        </div>
        {panel === 'versions' && (
          <StudioVersions
            draft={current}
            versions={versions}
            close={() => display(undefined)}
            restore={(version) => {
              resetThread()
              set(version.profile)
              setLinks(version.links ?? [])
              setSkill(version.skill)
              allow(version.permissions)
              setScenarios(version.scenarios)
              configure({ ...blankTest, knowledge: version.knowledge, memory: version.memory })
              select('Instructions')
              display(undefined)
            }}
          />
        )}
        {panel === 'analytics' && (
          <StudioAnalytics
            history={tests.history}
            agent={draft.agent}
            prices={prices}
            change={price}
            close={() => display(undefined)}
          />
        )}
        {source && (
          <StudioHandoff
            source={source}
            targets={targets}
            close={() => delegate(undefined)}
            send={(next) => {
              delegate(undefined)
              resetThread()
              void tests.runJobs([next])
            }}
          />
        )}
        {(error || tests.unsaved) && (
          <Notice role="alert">
            {tests.unsaved && 'Run history was not saved. '}
            {error}
          </Notice>
        )}
      </div>
    </Modal>
  )
}

import { TaskProfile } from './ProfileSettingsPanel'
import type { FactoryProfile } from './factoryProfiles'
import { useState } from 'react'
import { Search, Play, Ticket, FolderGit2 } from 'lucide-react'
import { Anchor, Button, Disclosure, Notice, Select, Switcher } from '../../design-system'
import { example } from '../workspace/repository'
import { useFactoryScope } from './FactoryScope'
import { checkoutChoices, checkoutLabel, intakeOptions } from './intake'
import { checks, runStatus, shortName, ticketLabel, type Run } from './model'

type Selection = {
  factoryProfile?: FactoryProfile
  path?: string
  task?: string
  check: Run['check']
  workflow: 'Spec Kit' | 'Direct'
  changing?: boolean
  runId?: string
}

// Keep the selection with this local message when chat minimizes or switches
// threads. Saved chat history contains only the summary, never a live action.
export function intakeReply(intake: string) {
  let selection: Selection = { check: 'node', workflow: 'Spec Kit' }
  return {
    summary: 'Software factory intake · Open the factory ring to review started sessions.',
    content: (
      <AgentIntake
        intake={intake}
        read={() => selection}
        save={(value) => {
          selection = value
        }}
      />
    ),
  }
}

export function AgentIntake({
  intake = '',
  read,
  save,
  onStarted,
}: {
  intake?: string
  read?: () => Selection
  save?: (value: Selection) => void
  onStarted?: (run?: Run) => void
}) {
  const scope = useFactoryScope()
  const [choice, setChoice] = useState<Selection>(
    () => read?.() ?? { check: 'node', workflow: 'Direct', changing: true },
  )
  function update(change: Partial<Selection>) {
    const next = { ...choice, ...change }
    save?.(next)
    setChoice(next)
  }
  if (!scope) return <Anchor href="#/factory">Return to Software factory to continue intake</Anchor>
  const { board, items, request, duplicate, queue, full, live, busy, error, resume } = scope
  if (!board) return <small role="status">{error || 'Checking the factory…'}</small>
  if (example)
    return (
      <div className="sf sf-intake">
        <small>
          Read-only example · Explore an existing specification or use your personal workspace to start
          intake.
        </small>
        <Anchor className="pill" href={'#/factory?run=' + board.runs[0].id + '&view=spec'}>
          View sample spec
        </Anchor>
      </div>
    )
  if (choice.runId) {
    const position = queue.findIndex((q) => q.id === choice.runId)
    if (position >= 0)
      return (
        <small role="status">
          Queued · {position + 1} · {queue[position].title}
        </small>
      )
    const run = board.runs.find((r) => r.id === choice.runId)
    if (!run) return <small>This session is no longer available.</small>
    return (
      <div className="sf sf-intake">
        <strong>{run.title}</strong>
        <small>{runStatus(run)}</small>
        <Button variant="pill" onClick={() => resume(run)}>
          Resume session
        </Button>
      </div>
    )
  }
  const { repositories, origins } = checkoutChoices(board)
  const suggestions = intakeOptions(items, repositories, intake, origins, choice.task)
  const task = choice.task ?? suggestions.task?.id
  const path = choice.path ?? suggestions.path
  const chosen = suggestions.tasks.find((t) => t.id === task)
  const repo = path && repositories.includes(path) ? path : ''
  const specKit = choice.workflow === 'Spec Kit'
  const payload = {
    factoryProfile: choice.factoryProfile,
    path: repo,
    task: chosen?.id,
    check: choice.check,
    specKit,
    intake: intake || undefined,
  }
  const tooLong =
    new TextEncoder().encode(intake).length > 3000 ||
    new TextEncoder().encode(JSON.stringify(payload)).length > 4096
  const reason = chosen && duplicate(chosen.id)
  const waiting = full || queue.length > 0
  async function start() {
    if (!repo || !chosen || reason || tooLong) return
    const result = await request('/runs', payload)
    const queued = result?.queue?.find((q) => q.task === chosen.id)
    if (queued) {
      if (onStarted) return onStarted()
      return update({ runId: queued.id })
    }
    const run = result?.runs.find((r) => r.task === chosen.id && !board?.runs.some((old) => old.id === r.id))
    if (!run) return
    if (onStarted) return onStarted(run)
    update({ runId: run.id })
    resume(run)
  }
  return (
    <div className="sf sf-intake">
      <strong>
        {repo && chosen
          ? specKit
            ? 'Ready to discover context'
            : 'Review the coding request'
          : !chosen && !repo
            ? 'Choose an open task and repository'
            : !chosen
              ? 'Choose an open task'
              : 'Choose a repository'}
      </strong>
      {chosen && !choice.changing ? (
        <div className="sf-match">
          <Ticket />
          <span>
            {ticketLabel(chosen.id)} · {chosen.title}
          </span>
        </div>
      ) : !suggestions.tasks.length ? (
        <Anchor href="#/tasks">Create an open task to start intake</Anchor>
      ) : (
        <div className="sf-input">
          Open task
          <Select
            label="Choose a task"
            disabled={busy}
            placeholder="Choose a task…"
            options={suggestions.tasks.map((t) => {
              const running = live.some((r) => r.task === t.id)
              const status = running ? ' · Running' : queue.some((q) => q.task === t.id) ? ' · Queued' : ''
              return {
                label: t.title + ' · ' + ticketLabel(t.id) + status,
                value: t.id,
                disabled: !!status,
              }
            })}
            value={chosen?.id ?? ''}
            onChange={(task) => update({ task })}
          />
        </div>
      )}
      {repo && !choice.changing ? (
        <div className="sf-match">
          <FolderGit2 />
          <span>
            {board.origins?.[repo] && <strong>{board.origins[repo]} · </strong>}
            {checkoutLabel(repo)}
          </span>
        </div>
      ) : !repositories.length ? (
        <Anchor href="#/integrations?view=repositories">Add a repository in Integrations</Anchor>
      ) : (
        <div className="sf-input">
          Repository
          <Select
            label="Repository"
            disabled={busy}
            options={repositories.map((p) => ({
              label: p.startsWith('github:') ? checkoutLabel(p) : (origins[p] ?? shortName(p)) + ' · ' + p,
              value: p,
            }))}
            value={repo}
            onChange={(path) => update({ path })}
          />
        </div>
      )}
      {!onStarted && (chosen || repo) && (
        <Button className="sf-change" variant="quiet" onClick={() => update({ changing: !choice.changing })}>
          {choice.changing ? 'Done' : 'Change'}
        </Button>
      )}
      {repo && chosen && (
        <>
          <div className="sf-input">
            Profile
            <TaskProfile
              path={repo}
              settings={board.factoryProfiles}
              saved={board.profiles}
              value={choice.factoryProfile}
              disabled={busy}
              choose={(factoryProfile) => update({ factoryProfile })}
            />
          </div>
          <Disclosure label={choice.workflow + ' · ' + checks[choice.check]}>
            <div className="sf-options">
              {!intake && (
                <Switcher
                  label="Run workflow"
                  disabled={busy}
                  options={['Spec Kit', 'Direct'] as const}
                  value={choice.workflow}
                  onChange={(workflow) => update({ workflow })}
                />
              )}
              <div className="sf-input">
                Quality checks
                <Select
                  label="Quality checks"
                  disabled={busy}
                  value={choice.check}
                  options={Object.entries(checks).map(([value, label]) => ({
                    value: value as Run['check'],
                    label,
                  }))}
                  onChange={(check) => update({ check })}
                />
              </div>
            </div>
          </Disclosure>
          <small>
            {waiting && 'This task will join the queue and start automatically when space is available. '}
            {specKit
              ? 'Codex will inspect the latest local commit and draft the design. You can discuss it before preparing tasks.'
              : 'Codex will work in an isolated checkout.'}
            {choice.check === 'auto' &&
              ' Span plans offline checks from the pinned commit and adds coverage for changed files.'}
            {!specKit &&
              choice.check !== 'patch' &&
              ' Span can make up to three automatic repairs for failing tests.'}
          </small>
          {tooLong && <Notice role="alert">Send a shorter intake request (up to 3,000 bytes).</Notice>}
          {reason && <small role="status">{reason}</small>}
          <Button variant="primary" disabled={busy || !!reason || tooLong} onClick={() => void start()}>
            {waiting ? (
              'Queue run'
            ) : specKit ? (
              <>
                <Search /> Discover context
              </>
            ) : (
              <>
                <Play /> Run with Codex
              </>
            )}
          </Button>
        </>
      )}
      {error && <Notice role="alert">{error}</Notice>}
    </div>
  )
}

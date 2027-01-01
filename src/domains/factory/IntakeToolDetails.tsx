import { FileText, Folder, FolderGit2, Ticket } from 'lucide-react'
import type { AgentTool } from '../../design-system/replies/response'
import {
  draftLink,
  intakeDetails,
  isFactoryTool,
  type FactoryToolName,
  type IntakeDetails,
  type IntakeTool,
  type LinkedDraft,
} from './intakeActivity'
import { ticketLabel, checks, labels } from './model'
import './intakeActivity.css'

type Matches = Extract<IntakeDetails, { kind: 'discovery' }>
type Specification = Extract<IntakeDetails, { kind: 'specification' }> | LinkedDraft

function TicketRow({ ticket }: { ticket: Matches['tickets'][number] }) {
  return (
    <div className="sf-match">
      <Ticket aria-hidden />
      <span>
        <span className="sf-match-id">{ticketLabel(ticket.id)}</span> {ticket.title}
      </span>
    </div>
  )
}

function RepositoryRow({ name }: { name: string }) {
  return (
    <div className="sf-match">
      <FolderGit2 aria-hidden />
      <span>{name}</span>
    </div>
  )
}

function DiscoveryDetails({ matches }: { matches: Matches }) {
  const { total, tickets, repositories, repositoryCount } = matches
  return (
    <>
      <div>{total === 1 ? '1 matching ticket' : total + ' matching tickets'}</div>
      {tickets.map((ticket) => (
        <TicketRow key={ticket.id} ticket={ticket} />
      ))}
      {total > tickets.length && <div>+{total - tickets.length} more</div>}
      <div className="sf-match-section">
        {repositoryCount === 1 ? '1 available repository' : repositoryCount + ' available repositories'}
      </div>
      {repositories.map((name, i) => (
        <RepositoryRow key={i} name={name} />
      ))}
      {repositoryCount > repositories.length && <div>+{repositoryCount - repositories.length} more</div>}
    </>
  )
}

function Target({ value }: { value: Pick<Specification, 'ticket' | 'repository'> }) {
  return (
    <>
      <TicketRow ticket={value.ticket} />
      <RepositoryRow name={value.repository} />
    </>
  )
}

function SpecificationDetails({ draft }: { draft: Specification }) {
  return (
    <>
      <Target value={draft} />
      {draft.kind === 'linked' && !draft.summary && draft.revision > 1 && draft.taskCount == null && (
        <div>Based on draft v{draft.revision - 1}</div>
      )}
      {draft.kind === 'linked' && draft.files.length > 0 && (
        <div className="sf-match">
          <FileText aria-hidden />
          <span>{draft.files.map((name) => name + '.md').join(' · ')}</span>
        </div>
      )}
      {draft.kind === 'linked' && draft.ready && !draft.summary && !draft.files.length && (
        <div>No file changes</div>
      )}
      {draft.kind === 'linked' && draft.taskCount != null && (
        <div>{draft.taskCount === 1 ? '1 task' : draft.taskCount + ' tasks'} prepared for review</div>
      )}
      {draft.position && <div>Queue position when requested · {draft.position}</div>}
    </>
  )
}

function InspectionDetails({ data }: { data: Extract<IntakeDetails, { kind: 'inspection' }> }) {
  const Icon = data.directory ? Folder : FileText
  const unit = data.directory ? (data.count === 1 ? 'entry' : 'entries') : data.count === 1 ? 'line' : 'lines'
  return (
    <>
      <RepositoryRow name={data.repository} />
      <div className="sf-match">
        <Icon aria-hidden />
        <span>{data.entry === '.' ? 'Repository root' : data.entry}</span>
      </div>
      <div>
        Commit <code>{data.commit}</code> · {data.count} {unit} read{data.shortened ? ' · Partial read' : ''}
      </div>
    </>
  )
}

function SessionDetails({ session }: { session: Extract<IntakeDetails, { kind: 'session' }>['session'] }) {
  const { target, stage, openQuestions, tasksReady } = session
  const status =
    stage === 'specReview' && openQuestions
      ? 'Open design questions'
      : stage === 'specReview' && tasksReady
        ? 'Tasks ready for review'
        : labels[stage]
  return (
    <div className="sf-session-result">
      <Target value={target} />
      <div>
        {target.revision > 0 && 'Draft v' + (target.designVersion ?? target.revision) + ' · '}
        {status}
      </div>
    </div>
  )
}

const issues = {
  changed: 'The ticket or session changed. Check the latest version before retrying.',
  declined: 'You declined the request.',
  missing: 'Choose an open ticket to continue.',
  unavailable: 'Couldn’t reach Software factory.',
  unknown: 'Check the session before retrying. The request may have gone through.',
  noSession: 'The requested session wasn’t available.',
  noCheckout: 'This repository has no registered local copy.',
  sourceDisabled: 'Repository inspection is disabled for Intake.',
  sourceMissing: 'This committed file or directory wasn’t available.',
  originalChat: 'Continue in the draft’s original Intake conversation.',
  questions: 'Resolve the open design questions first.',
  alreadyPrepared: 'Tasks were already prepared for this draft.',
  reviewTasks: 'Generate and review tasks before starting Coding and Testing.',
} satisfies Record<Extract<IntakeDetails, { kind: 'issue' }>['reason'], string>

function ActivityDetails({ data }: { data: IntakeDetails | LinkedDraft }) {
  switch (data.kind) {
    case 'discovery':
      return <DiscoveryDetails matches={data} />
    case 'specification':
    case 'linked':
      return <SpecificationDetails draft={data} />
    case 'inspection':
      return <InspectionDetails data={data} />
    case 'session':
      return <SessionDetails session={data.session} />
    case 'sessions':
      return (
        <>
          <div>{data.total === 1 ? '1 recent session' : data.total + ' recent sessions'}</div>
          {data.sessions.map((session, index) => (
            <SessionDetails session={session} key={index} />
          ))}
          {data.total > data.sessions.length && <div>+{data.total - data.sessions.length} more</div>}
        </>
      )
    case 'coding':
      return (
        <>
          <Target value={data.target} />
          <div>Approved draft v{data.target.designVersion ?? data.target.revision}</div>
          <div>{checks[data.check]}</div>
        </>
      )
    case 'revision':
      return (
        <>
          <Target value={data.target} />
          <div>Revision requested for draft v{data.target.designVersion ?? data.target.revision}</div>
        </>
      )
    case 'tasks':
      return (
        <>
          <Target value={data.target} />
          <div>Task breakdown requested for draft v{data.target.designVersion ?? data.target.revision}</div>
        </>
      )
    case 'issue':
      return issues[data.reason]
  }
}

const regions = {
  factory_discover_context: 'Ticket and repository matches',
  factory_generate_spec: 'Specification draft',
  factory_get_session: 'Session status',
  factory_revise_spec: 'Specification revision',
  factory_inspect_repository: 'Committed source',
  factory_generate_tasks: 'Task breakdown',
  factory_start_coding: 'Coding and Testing',
} satisfies Record<FactoryToolName, string>

function statusText(tool: AgentTool) {
  if (tool.status === 'interrupted' || tool.outcome === 'stopped')
    return 'Interrupted before a result was recorded.'
  if (tool.outcome === 'declined') return issues.declined
  if (tool.outcome === 'failed') return 'The request failed. No further details were saved.'
  if (tool.status !== 'completed') return 'Waiting for Software factory…'
  return tool.name === 'factory_discover_context'
    ? 'The original search results weren’t saved.'
    : 'No further details were saved for this request.'
}

function activityTitle(name: FactoryToolName, details?: IntakeDetails | LinkedDraft) {
  if (details?.kind === 'inspection')
    return details.directory
      ? 'Listed ' + (details.entry === '.' ? details.repository : details.entry)
      : 'Read ' + details.entry
  if (details?.kind === 'issue' && details.reason === 'declined')
    return name === 'factory_start_coding' ? 'Coding and Testing declined' : 'Draft request declined'
  if (details?.kind === 'specification' && details.position) return 'Queued the spec draft'
  if (details?.kind !== 'linked' || !details.ready) return
  if (details.summary) return 'Updated the design discussion'
  if (details.taskCount != null) return 'Prepared tasks for design v' + details.revision
  const action = name === 'factory_revise_spec' ? 'Revised specification' : 'Drafted specification'
  return action + ' v' + details.revision
}

export function intakePresentation(tool: IntakeTool) {
  if (!isFactoryTool(tool.name)) return
  const details = tool[draftLink] ?? intakeDetails(tool)
  return {
    title: activityTitle(tool.name, details),
    content: (
      <div role="region" aria-label={regions[tool.name]} className="ar-tool-details sf-intake-activity">
        {details ? <ActivityDetails data={details} /> : statusText(tool)}
      </div>
    ),
  }
}

import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, FileText, FileDiff as DiffIcon } from 'lucide-react'
import { Button, Modal, Notice, Pill } from '../../design-system'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { designVersion, specPreview, ticketLabel, type SpecKit } from './model'
import { FileDiff } from '../../design-system/replies/FileChanges'
import { draftChanges, type DraftFile } from './draftChanges'
import { useFactoryScope } from './FactoryScope'
import { SpecQuestions } from './SpecQuestions'
import { IntakePlan, RequirementLinks } from './IntakeChecklist'
import { tasksReady, taskReview } from './taskReview'

const names = {
  spec: 'spec.md',
  plan: 'plan.md',
  tasks: 'tasks.md',
  research: 'research.md',
  coverage: 'Requirement coverage',
  analysis: 'Consistency analysis',
  review: 'Coverage review',
  request: 'Original ticket',
  context: 'Run context',
}

export function SpecPanel({
  kit,
  runId,
  agent,
  initialFile,
  initialCoverage,
  initialRevision,
  disabled,
}: {
  initialFile?: DraftFile
  initialCoverage?: boolean
  initialRevision?: number
  agent?: { composing: boolean; evidence: ReactNode; approval: ReactNode; discard: ReactNode }
  kit: SpecKit
  runId: string
  disabled: boolean
}) {
  const scope = useFactoryScope()
  const latest = kit.revisions.length
  const [index, selectRevision] = useState(initialRevision ?? latest)
  const [document, selectDocument] = useState<keyof typeof names>(
    initialCoverage ? 'review' : (initialFile ?? 'spec'),
  )
  const [diff, showDiff] = useState(!!initialFile)
  const [reading, setReading] = useState(false)
  const pending = !!agent
  const changes = useMemo(() => draftChanges(kit, index), [kit, index])
  const file = changes.find((item) => item.id === document)
  const entry = kit.revisions[index - 1]
  const reviewed = kit.approved === index
  const version = designVersion(kit, index)
  const current = index === latest
  if (!entry) return <small>No specification available yet.</small>
  const { documents, feedback } = entry
  const questions = documents.questions.trim()
  const prompts = pending ? kit.revisions.at(-1)?.clarifications : undefined
  const answering = !!prompts?.length
  const text =
    document === 'context' || document === 'coverage'
      ? ''
      : document === 'request'
        ? [kit.request.description || kit.request.title, kit.intake && '### Agent intake\n\n' + kit.intake]
            .filter(Boolean)
            .join('\n\n')
        : document === 'review'
          ? kit.review
          : documents[document]
  const latestDraft = kit.revisions[latest - 1].documents
  const preview = specPreview(latestDraft.spec)
  function showDocument(value: keyof typeof names) {
    selectDocument(value)
    showDiff(false)
  }
  function showRevision(value: number) {
    selectRevision(value)
    showDocument('spec')
  }
  const available = (Object.keys(names) as (keyof typeof names)[]).filter((key) => {
    if (key === 'review') return reviewed && kit.review
    if (key === 'request') return true
    if (key === 'context') return !!agent
    if (key === 'coverage') return !!documents.tasks && taskReview(documents).links.length > 0
    return !!documents[key]?.trim() || key === document
  })
  const documentsView = (
    <div className="sf-documents" data-expandable-reply>
      {latest > 1 && (
        <div className="line sf-revisions" role="group" aria-label="Specification revision">
          <Button
            variant="quiet"
            aria-label="Previous revision"
            disabled={index === 1}
            onClick={() => showRevision(index - 1)}
          >
            <ArrowLeft aria-hidden />
          </Button>
          <small>
            Revision {index} of {latest} · {documents.tasks ? 'Tasks' : 'Design'}
          </small>
          <Button
            variant="quiet"
            aria-label="Next revision"
            disabled={current}
            onClick={() => showRevision(index + 1)}
          >
            <ArrowRight aria-hidden />
          </Button>
        </div>
      )}
      <div className="line sf-document-links" role="group" aria-label="Spec Kit documents">
        {available.map((key) => (
          <Button key={key} variant="quiet" aria-pressed={key === document} onClick={() => showDocument(key)}>
            <FileText aria-hidden />
            {names[key]}
          </Button>
        ))}
      </div>
      <div
        className="sf-results"
        key={document + index + diff}
        role="region"
        aria-label={names[document]}
        tabIndex={0}
      >
        {file && diff ? (
          <FileDiff file={file} />
        ) : document === 'coverage' ? (
          <RequirementLinks draft={documents} />
        ) : document === 'context' ? (
          agent?.evidence
        ) : (
          <AgentMarkdown text={text} />
        )}
      </div>
      {file && (
        <Button variant="quiet" onClick={() => showDiff(!diff)}>
          <DiffIcon aria-hidden />
          {diff ? 'View document' : 'View changes'}
        </Button>
      )}
    </div>
  )
  const ready = pending && !answering && tasksReady(latestDraft)
  const metadata = (
    <>
      <div className="line sf-wrap">
        <small>
          GitHub Spec Kit {kit.version} · {ticketLabel(kit.request.ticket)}
        </small>
        {reviewed ? (
          <Pill tone="positive">Approved v{version}</Pill>
        ) : (
          <Pill>
            {current ? 'Draft' : 'Previous draft'} v{version}
          </Pill>
        )}
      </div>
      {feedback && <small>Revision notes · {feedback}</small>}
    </>
  )
  if (!agent)
    return (
      <div className="sf-spec">
        {metadata}
        {documentsView}
        {questions && <Notice>Open questions · {questions}</Notice>}
      </div>
    )

  return (
    <div className="sf-spec" data-plan={ready || undefined}>
      {ready ? (
        <>
          <IntakePlan draft={latestDraft} />
          {agent.approval}
        </>
      ) : (
        !entry.summary &&
        !answering && (
          <>
            {current && metadata}
            {preview.summary && !/^[-* ]*FR-\d+/.test(preview.summary) && <p>{preview.summary}</p>}
            {preview.requirements > 1 && <small>{preview.requirements} requirements in this draft</small>}
            {preview.assumptions && <AgentMarkdown text={'### Assumptions\n\n' + preview.assumptions} />}
          </>
        )
      )}
      {!entry.summary && (
        <div className="line sf-plan-links" role="group" aria-label="Planning files">
          {(['spec', 'plan', 'tasks', 'research'] as const).map(
            (key) =>
              latestDraft[key]?.trim() && (
                <Button
                  key={key}
                  variant="quiet"
                  aria-haspopup="dialog"
                  onClick={() => {
                    selectRevision(latest)
                    showDocument(key)
                    setReading(true)
                  }}
                >
                  <FileText aria-hidden />
                  {names[key]}
                </Button>
              ),
          )}
        </div>
      )}
      {reading && (
        <Modal
          title={names[document]}
          onClose={() => {
            setReading(false)
            showRevision(latest)
          }}
        >
          <div className="sf sf-spec sf-document-preview">
            {metadata}
            {documentsView}
            {questions && <Notice>Open questions · {questions}</Notice>}
            {ready && agent.discard}
          </div>
        </Modal>
      )}
      {answering ? (
        <SpecQuestions runId={runId} revision={latest} questions={prompts} disabled={disabled} />
      ) : latestDraft.questions.trim() ? (
        <Notice>Open questions · {latestDraft.questions}</Notice>
      ) : (
        !ready && (
          <div className="line sf-wrap sf-plan-actions">
            <Button
              variant="primary"
              disabled={disabled || agent.composing}
              onClick={() => {
                void scope?.request('/runs/' + runId + '/specification', {
                  action: 'tasks',
                  revision: latest,
                })
              }}
            >
              <Check />
              {entry.summary ? 'Prepare spec, plan and tasks' : 'Agree with design'}
            </Button>
          </div>
        )
      )}
    </div>
  )
}

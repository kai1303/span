import { useMemo, useState } from 'react'
import { FileChanges, FileDiff as DiffPreview, ChangeStats } from '../../design-system/replies/FileChanges'
import { codingDiff } from './codingDiff'
import { ArrowUpRight, CircleAlert, CircleCheck } from 'lucide-react'
import { Button, Disclosure, Modal } from '../../design-system'
import { useComposerPrompt } from '../../design-system/corner/composerPrompt'
import { useFactoryScope } from './FactoryScope'
import { codingFailure, type CodingChat } from './codingChat'
import type { TestingChat } from './testingChat'
import { reviewFeedback, sessionTrace, type Visit, type FactoryTurn } from './model'
import { reviewOutdated } from './checkSummary'

export function CodingFiles({
  files,
  visit,
  turn,
}: {
  files: NonNullable<FactoryTurn['changedFiles']>
  visit: Visit
  turn: FactoryTurn
}) {
  const [selection, select] = useState<{ path?: string }>()
  const changes = useMemo(() => codingDiff(visit, turn, files), [visit, turn, files])
  const { count, paths } = files
  if (!count) return null
  if (!changes.length) {
    // Older attempts only retain a path summary. Do not show invented diffs.
    return (
      <div className="sf sf-coding-files">
        <Disclosure label={count === 1 ? '1 file changed' : count + ' files changed'}>
          {paths.map((path) => (
            <code key={path}>{path}</code>
          ))}
          {count > paths.length && <small>And {count - paths.length} more</small>}
          <small>This edit has no saved diff.</small>
        </Disclosure>
      </div>
    )
  }
  const visible = selection?.path ? changes.filter((file) => file.path === selection.path) : changes
  return (
    <div className="sf-coding-files">
      <FileChanges files={changes} compact={{}} open={(file) => select({ path: file?.path })} />
      {selection && (
        <Modal title={selection.path ?? 'File changes'} onClose={() => select(undefined)}>
          <div className="sf sf-code-diff" tabIndex={0}>
            {visible.map((file) => (
              <div key={file.path}>
                <div className="line sf-wrap">
                  <code>{file.path}</code>
                  <ChangeStats {...file} />
                </div>
                {file.chunks.length ? <DiffPreview file={file} /> : <pre>{file.diff}</pre>}
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

export function StagePrompt({ visit, chat }: { visit: Visit; chat: CodingChat | TestingChat }) {
  const scope = useFactoryScope()
  const composer = useComposerPrompt()
  if (!scope) return null
  const { run } = visit
  const testing = 'earlier' in chat ? chat : undefined
  const visits = sessionTrace([run]).visits
  const review = chat.ready && visits.find((v) => v.current && v.index === 3)
  const latest = (index: number) =>
    visits.find((v) => v.attempt === (run.repairs?.length ?? 0) && v.index === index)
  const next = testing?.earlier ? (latest(2) ?? latest(1)) : testing?.openCoding ? latest(1) : undefined
  const follow = !visit.current && !review && !next && !chat.canStop && visits.find((v) => v.current)
  const failed = chat.stopped && run.stage === 'failed'
  const evidenceFailure = failed && testing?.evidence?.summary?.failed
  const finding = !testing && chat.mode === 'edit' && reviewFeedback(run)
  const correctionFailed =
    finding &&
    run.error &&
    run.turns?.slice((run.reviewBlock ?? 0) + 1).some((t) => !t.discussion && t.elapsedMs != null)
  const live = visit.current && (run.stage === 'coding' || run.stage === 'checking')
  const destination = !visit.current
  const planning = live && run.stage === 'coding' && !!testing
  const status = planning ? 'Finishing the test plan' : chat.status
  const detail = chat.detail
  const outdated = reviewOutdated(run) && chat.ready
  const Icon = failed || outdated ? CircleAlert : chat.ready ? CircleCheck : null
  return (
    <>
      {destination && (
        <div className="sf-reply-target">
          <strong>
            Replying to {visit.stage.name}
            {visit.caption && ' · ' + visit.caption}
          </strong>
          {chat.mode === 'edit' && <small>Edits rerun checks</small>}
        </div>
      )}
      {finding && (
        <div className="sf-question-context" tabIndex={0}>
          {finding}
          {correctionFailed && <div role="alert">{run.error}</div>}
        </div>
      )}
      {!finding && (status || detail) && (
        <div className="sf-coding-info" role={failed ? 'alert' : 'status'} aria-atomic="true">
          {status && (
            <strong>
              {Icon && <Icon aria-hidden />}
              {evidenceFailure ? 'Testing stopped' : status}
            </strong>
          )}
          {detail && !evidenceFailure && <small>{detail}</small>}
          {chat.stopped && !testing && <span>{codingFailure(visit)}</span>}
        </div>
      )}
      <div className="line sf-coding-actions">
        {next && !planning && (
          <Button variant="pill" onClick={() => scope.resume(run, scope.session?.mode, next.id)}>
            {next.index === 2 ? 'Latest attempt' : 'Open Coding'} <ArrowUpRight />
          </Button>
        )}
        {testing?.mode === 'rerun' && failed && (
          <Button
            variant="pill"
            disabled={scope.busy || composer.hasDraft || composer.pending || !!scope.blocked(run.task)}
            onClick={() => composer.suggest?.('Rerun the selected checks on this patch.')}
          >
            Request rerun
          </Button>
        )}
        {follow && !finding && (
          <Button variant="pill" onClick={() => scope.resume(run, scope.session?.mode)}>
            Jump to latest
          </Button>
        )}
        {finding && (
          <Button variant="pill" onClick={() => scope.resume(run, scope.session?.mode)}>
            Ask Review
          </Button>
        )}
        {review && (
          <Button variant="pill" onClick={() => scope.resume(run, scope.session?.mode, review.id, 'Changes')}>
            Open Review <ArrowUpRight />
          </Button>
        )}
        {failed && chat.mode === 'ask' && (
          <Button variant="pill" onClick={composer.focus}>
            Ask about this attempt
          </Button>
        )}
      </div>
    </>
  )
}

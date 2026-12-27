import { useState, useRef } from 'react'
import { MousePointer2 } from 'lucide-react'
import { Input, MotionButton } from './primitives'
import { useControlMotion } from './motion'
import { DraftDialog, type Removal } from './DraftDialog'
import { draftChanged } from './draftChanges'
import { ProjectIconPicker } from './ProjectIcon'
import { ProjectProperties, ProjectOptions } from './ProjectProperties'
import { MilestoneDraft } from './MilestoneDraft'
import { ProjectAssistant } from './ProjectAssistant'
import { RichTextEditor, type RichTextProps } from './Writing'
import type { AskAgent } from './corner/agent'
import type { RecordItem } from '../workspace'
import { milestone, type ProjectPlan } from '../domains/delivery/projectPlan'
import './project-composer.css'

export type ProjectComposerProps = {
  initial: RecordItem
  items: RecordItem[]
  close: () => void
  save: (plan: ProjectPlan) => Promise<void>
  editing?: boolean
  removal?: Removal
  linkedSummary?: string
  milestones?: RecordItem[]
  dependencies?: string[]
  ask?: AskAgent
  mentions?: RichTextProps['mentions']
}
export function ProjectComposer({
  initial,
  items,
  close,
  save,
  editing,
  removal,
  linkedSummary,
  ask,
  mentions = [],
  milestones = [],
  dependencies = [],
}: ProjectComposerProps) {
  const [baseline] = useState<ProjectPlan>(() => ({ project: initial, milestones, dependencies }))
  const [plan, set] = useState(baseline)
  const [entry, edit] = useState<RecordItem>()
  const [agent, toggle] = useState(false)
  const [started, startedAgent] = useState(false)
  const [agentDirty, markAgent] = useState(false)
  const { interactive } = useControlMotion()
  const agentButton = useRef<HTMLButtonElement>(null)
  const item = plan.project
  const change = (patch: Partial<ProjectPlan>) => {
    set((current) => ({ ...current, ...patch }))
  }
  const update = (patch: Partial<RecordItem>) => change({ project: { ...item, ...patch } })
  const dirty = draftChanged(baseline, plan)
  const previous = plan.milestones.find((m) => m.id === entry?.id)
  const changedEntry = previous
    ? draftChanged(previous, entry)
    : !!(entry?.title || entry?.body || entry?.target)
  const hide = () => {
    toggle(false)
    requestAnimationFrame(() => agentButton.current?.focus())
  }
  return (
    <DraftDialog
      title={editing ? 'Edit project' : 'New project'}
      size="project"
      className="pc-form"
      dirty={dirty || agentDirty || changedEntry}
      removal={removal}
      close={close}
      dismissSide={agent ? hide : undefined}
      discardMessage={
        agentDirty
          ? 'Unsaved changes and the agent conversation will be lost.'
          : linkedSummary
            ? undefined
            : 'Your unsaved project details and milestones will be lost.'
      }
      action={editing ? 'Save changes' : 'Create project'}
      disabled={!!entry || (editing && (!dirty || !item.title.trim()))}
      onSave={() => save({ ...plan, project: { ...item, title: item.title.trim() } })}
      headerAction={
        <MotionButton
          ref={agentButton}
          {...interactive}
          className="ds-trigger pc-agent"
          aria-expanded={agent}
          onClick={() => {
            startedAgent(true)
            toggle(!agent)
          }}
        >
          <MousePointer2 />
          {agent ? 'Hide agent' : 'Create with Agent'}
        </MotionButton>
      }
      side={(requestClose, busy) =>
        started ? (
          <ProjectAssistant
            visible={agent}
            disabled={busy}
            onDraft={markAgent}
            ask={ask}
            item={item}
            hide={hide}
            close={requestClose}
            apply={(body) => update({ body: [item.body, body].filter(Boolean).join('\n\n') })}
          />
        ) : undefined
      }
    >
      <div className="line pc-top">
        <ProjectIconPicker item={item} update={update} />
        <ProjectOptions item={item} items={items} update={update} />
      </div>
      <Input
        data-initial
        data-enter-submit
        variant="plain"
        autoComplete="off"
        data-1p-ignore="true"
        data-lpignore="true"
        className="pc-title"
        aria-label="Project name"
        placeholder="Project name"
        pattern={'.*\\S.*'}
        required
        maxLength={500}
        value={item.title}
        onChange={(e) => update({ title: e.target.value })}
      />
      <Input
        variant="plain"
        autoComplete="off"
        data-1p-ignore="true"
        className="pc-summary"
        data-enter-submit
        aria-label="Project summary"
        placeholder="Add a short summary…"
        maxLength={4096}
        value={item.summary ?? ''}
        onChange={(e) => update({ summary: e.target.value })}
      />
      <ProjectProperties
        {...{ item, items, update }}
        dependencies={plan.dependencies}
        link={linkedSummary ? undefined : (dependencies) => change({ dependencies })}
      />
      <div className="pc-description">
        <RichTextEditor
          label="Project description"
          placeholder="Write a description, a project brief, or collect ideas…"
          value={item.body}
          mentions={mentions}
          templates={[]}
          onChange={(body) => update({ body })}
        />
      </div>
      {linkedSummary ? (
        <div className="pc-linked-summary">{linkedSummary}</div>
      ) : (
        <MilestoneDraft
          rows={plan.milestones}
          draft={entry}
          edit={edit}
          create={() => milestone(item)}
          change={(milestones) => change({ milestones })}
        />
      )}
    </DraftDialog>
  )
}

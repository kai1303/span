import { ChooseService } from '../domains/operations/ChooseService'
import { releaseForService } from '../domains/operations/service'
import { operational, defaults } from '../domains/operations/domain'
import { useState } from 'react'
import { Field, Input, TextArea, Toggle } from '../design-system/primitives'
import { isMilestone, projectMilestones } from '../domains/delivery/tracking'
import { TaskComposer, type TaskComposerProps } from '../design-system/TaskComposer'
import { TaskAttachments } from '../design-system/TaskAttachments'
import { ProjectComposer, type ProjectComposerProps } from '../design-system/ProjectComposer'
import { Notes, projectMentions, supportsWriting } from './Notes'
import { DraftDialog } from '../design-system/DraftDialog'
import { draftChanged } from '../design-system/draftChanges'
import { linkedCount } from './removal'
import { names, type RecordItem } from '../workspace'
import { GrowthBody } from '../domains/people'
import { growthType } from '../domains/people/domain'
import { Links } from './Links'
import { Timing } from './Timing'
import { CalendarMeetingEditor, MeetingEditor } from './MeetingEditor'
import { domainFields, initialDraft } from './fields'
import './editor.css'

type EditorProps = {
  now: Date
  startCatalog?: () => void
  preview?: boolean
  createTask: TaskComposerProps['save']
  createProject: ProjectComposerProps['save']
  ask?: ProjectComposerProps['ask']
  initial: RecordItem
  items: RecordItem[]
  close: () => void
  save: (item: RecordItem) => Promise<void>
  remove: (item: RecordItem) => Promise<void>
}

export function Editor(props: EditorProps) {
  const { items, close, createProject, ask, save, remove } = props
  // Preserve the revision we opened, even if another write refreshes the list.
  const [initial] = useState(props.initial)
  const [editing] = useState(() => items.some((row) => row.id === initial.id))
  const [baseline, setBaseline] = useState(() =>
    operational(initial.kind)
      ? defaults(initial, Math.floor(props.now.getTime() / 60000) * 60000)
      : initialDraft(initial),
  )
  const [item, setItem] = useState(baseline)
  const update = (patch: Partial<RecordItem>) => setItem((draft) => ({ ...draft, ...patch }))
  if (item.kind === 'issue' && !editing && !isMilestone(item))
    return (
      <TaskComposer
        initial={baseline}
        items={items}
        close={close}
        save={props.createTask}
        mentions={projectMentions(items, item.id)}
      />
    )
  const type = item.kind === 'growth' ? growthType(item) : undefined
  const name = isMilestone(item)
    ? 'milestone'
    : type && type !== 'General'
      ? type.toLowerCase()
      : names[item.kind]
  const removal = editing
    ? {
        name: isMilestone(initial)
          ? 'milestone'
          : initial.kind === 'risk'
            ? (initial.category || 'risk').toLowerCase()
            : names[initial.kind],
        title: initial.title,
        linked: linkedCount(initial.id, items),
        remove: () => remove(initial),
      }
    : undefined
  if (item.kind === 'meeting') {
    const Composer = props.preview ? MeetingEditor : CalendarMeetingEditor
    return <Composer {...{ initial, items, close, save, removal }} now={props.now} />
  }
  if (item.kind === 'project') {
    const milestones = projectMilestones(item.id, items).length
    const dependencies = items.filter(
      (row) => row.projectId === item.id && row.kind === 'risk' && row.category === 'Dependency',
    ).length
    const linkedSummary = editing
      ? [
          milestones + (milestones === 1 ? ' milestone' : ' milestones'),
          dependencies + (dependencies === 1 ? ' dependency' : ' dependencies'),
        ].join(' · ') + ' — Manage linked work on the project page.'
      : undefined
    return (
      <ProjectComposer
        linkedSummary={linkedSummary}
        {...{ initial, items, close, ask, editing, removal }}
        mentions={projectMentions(items, initial.id)}
        save={editing ? ({ project }) => save(project) : createProject}
      />
    )
  }
  if ((item.incident || item.deployment) && !items.some((r) => r.service))
    return (
      <DraftDialog
        title={'New ' + name}
        action="Create service"
        dirty={false}
        close={close}
        onSave={() => {}}
        onContinue={props.startCatalog}
      >
        <p>Register a service first so this {name} has a home in the catalog.</p>
      </DraftDialog>
    )
  const deployment = item.deployment
  if (deployment && !deployment.serviceId && !editing)
    return (
      <ChooseService
        items={items}
        close={close}
        choose={(service) => {
          const draft = { ...item, ...releaseForService(service, deployment.environment, deployment.at) }
          setBaseline(draft)
          setItem(draft)
        }}
      />
    )
  const title = isMilestone(item)
    ? 'Milestone name'
    : ['stakeholder', 'person'].includes(item.kind)
      ? 'Name'
      : 'Title'
  const Fields = domainFields[item.kind]
  const fieldsProps = { item, items, update }
  const dirty = draftChanged(baseline, item)
  const quick = ['issue', 'document', 'link'].includes(item.kind)
  const fields = (
    <div className={quick ? 'em-quick' : 'em-fields'}>
      <Timing {...fieldsProps} />
      {Fields && <Fields {...fieldsProps} form />}
      <Links {...fieldsProps} />
    </div>
  )
  return (
    <DraftDialog
      title={(editing ? 'Edit ' : 'New ') + name}
      className="em-editor"
      dirty={dirty}
      close={close}
      removal={removal}
      action={editing ? 'Save changes' : 'Create ' + name}
      disabled={!item.title.trim() || (editing && !dirty)}
      onSave={() => save({ ...item, title: item.title.trim() })}
    >
      <Input
        data-initial
        data-enter-submit
        autoComplete="off"
        maxLength={500}
        variant="plain"
        className="name"
        aria-label={title}
        placeholder={
          title === 'Title'
            ? (item.kind === 'risk' ? item.category || 'Risk' : name[0].toUpperCase() + name.slice(1)) +
              ' title'
            : title
        }
        value={item.title}
        required
        onChange={(e) => update({ title: e.target.value })}
      />
      {!quick && fields}
      {item.kind === 'person' || type === 'Performance review' || type === 'Growth goal' ? (
        <GrowthBody {...fieldsProps} />
      ) : item.kind === 'link' ? (
        <Field className="em-field">
          URL
          <Input
            type="url"
            required
            placeholder="https://"
            value={item.body}
            onChange={(e) => update({ body: e.target.value })}
          />
        </Field>
      ) : supportsWriting(item) ? (
        <Notes label="Notes" item={item} items={items} onChange={(body) => update({ body })} />
      ) : (
        <TextArea
          className="em-note-text"
          aria-label="Notes"
          value={item.body}
          placeholder="Add notes…"
          onChange={(e) => update({ body: e.target.value })}
        />
      )}
      <TaskAttachments
        files={item.attachments}
        remove={(i) => update({ attachments: item.attachments?.filter((_, j) => i !== j) })}
      />
      {quick && fields}
      {['document', 'link'].includes(item.kind) && (
        <Field className="line em-pin">
          <Toggle checked={item.pinned} onChange={(e) => update({ pinned: e.target.checked })} />
          Pin to Home
        </Field>
      )}
    </DraftDialog>
  )
}

import { OperationsDetail } from '../domains/operations/Detail'
import { operational } from '../domains/operations/domain'
import { IssueDetail } from './IssueDetail'
import { isMilestone } from '../domains/delivery/tracking'
import { TaskAttachments } from '../design-system/TaskAttachments'
import { useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useControlMotion } from '../design-system/motion'
import { ArrowUpRight } from 'lucide-react'
import { ProjectIconPicker } from '../design-system/ProjectIcon'
import { Anchor, Button, Notice } from '../design-system/primitives'
import { Notes, supportsWriting } from './Notes'
import { InlineText } from '../design-system/detail'
import { ProjectDetail } from '../domains/delivery'
import { PersonDetail } from '../domains/people'
import { StakeholderDetail } from '../domains/stakeholders'
import type { DetailProps } from '../domains/contracts'
import { DetailMeta } from './DetailMeta'
import { CopyReport } from './DetailActions'
import { DetailBar } from './DetailBar'
import { Properties } from './Properties'
import { Relations } from './Relations'
import { Activity } from './Activity'
import type { Draft, Drafts } from './drafts'
import './detail.css'

type Props = Omit<DetailProps, 'item'> & {
  draft: Draft
  investigateIssue?: () => void
  save: (item: DetailProps['item']) => Promise<void>
  remove: (item: DetailProps['item']) => Promise<void>
  drafts: Drafts
  now: Date
  memberTab?: string
  serviceQuery?: string
  back: () => void
  show: () => void
}

export function Detail({
  draft,
  investigateIssue,
  drafts,
  save,
  remove,
  now,
  memberTab,
  serviceQuery,
  back,
  show,
  ...rest
}: Props) {
  const { item, update, commit, error } = draft
  const props = { ...rest, item }
  const { reduced, transition } = useControlMotion()
  const scroll = useRef<HTMLDivElement>(null)
  const profile = item.kind === 'person' || (item.kind === 'stakeholder' && memberTab === 'one-on-ones')
  const [expanded, toggle] = useState(() => !profile && window.innerWidth >= 920)
  useLayoutEffect(() => {
    scroll.current?.focus({ preventScroll: true })
  }, [])
  const notice = error && (
    <Notice role="alert">
      <span>Unsaved changes. {error}</span>
      <Button variant="pill" onClick={() => void commit()}>
        Retry
      </Button>
      <Button variant="quiet" onClick={draft.discard}>
        Discard
      </Button>
    </Notice>
  )
  if (operational(item.kind))
    return (
      <OperationsDetail {...props} {...{ back, show, now, save, serviceQuery }}>
        {notice}
        <Activity {...draft} />
      </OperationsDetail>
    )
  if (item.kind === 'issue' && !isMilestone(item))
    return <IssueDetail {...props} {...{ draft, back, show, save, remove, investigateIssue }} />
  const url = item.kind === 'link' ? URL.parse(item.body) : null
  function showProperties() {
    if (!expanded && scroll.current && scroll.current.clientWidth < 700) scroll.current.scrollTop = 0
    toggle(!expanded)
  }
  return (
    <>
      <DetailBar
        {...{ draft, show, back, expanded }}
        toggle={showProperties}
        edit={async () => {
          if (await commit()) props.edit(item)
        }}
      />
      {notice}
      <motion.div
        initial={reduced ? false : { opacity: 0.65 }}
        animate={{ opacity: 1 }}
        transition={transition}
        ref={scroll}
        className="scroll ed-scroll"
        tabIndex={-1}
        aria-label={item.title}
      >
        <div className="ed-layout" data-member={profile || undefined} data-expanded={expanded}>
          <motion.article
            layout={reduced ? false : 'position'}
            layoutDependency={expanded}
            transition={transition}
            className="ed-detail"
            data-document={item.kind === 'document' ? item.id : undefined}
          >
            {profile ? (
              <PersonDetail {...props} save={save} drafts={drafts} now={now} section={memberTab}>
                <Relations {...props} save={save} />
                <Activity {...draft} />
              </PersonDetail>
            ) : (
              <>
                {item.kind === 'project' && (
                  <ProjectIconPicker
                    item={item}
                    update={(patch) => {
                      update(patch)
                      void commit()
                    }}
                  />
                )}
                <InlineText
                  heading
                  label="Title"
                  placeholder="Title"
                  value={item.title}
                  onChange={(title) => update({ title })}
                  onCommit={draft.finish}
                />
                {item.kind === 'project' && (
                  <InlineText
                    label="Project summary"
                    singleLine
                    maxLength={4096}
                    placeholder="Add a short summary…"
                    value={item.summary ?? ''}
                    onChange={(summary) => update({ summary })}
                    onCommit={draft.finish}
                  />
                )}
                {supportsWriting(item) ? (
                  <Notes
                    label="Description"
                    item={item}
                    items={props.items}
                    today={props.today}
                    onChange={(body) => update({ body })}
                    onCommit={draft.finish}
                  />
                ) : (
                  <InlineText
                    singleLine={item.kind === 'link'}
                    label={item.kind === 'link' ? 'URL' : 'Description'}
                    placeholder={item.kind === 'link' ? 'https://' : 'Add description…'}
                    value={item.body}
                    onChange={(body) => update({ body })}
                    onCommit={draft.finish}
                  />
                )}
                <TaskAttachments files={item.attachments} />
                {url && ['https:', 'http:'].includes(url.protocol) && (
                  <Anchor className="line ed-url" target="_blank" rel="noopener noreferrer" href={url.href}>
                    Open link <ArrowUpRight />
                  </Anchor>
                )}
                {item.kind === 'report' && <CopyReport item={item} />}
                {item.kind === 'decision' && (
                  <>
                    <h2 className="ed-rationale">Decision rationale</h2>
                    <InlineText
                      label="Decision rationale"
                      value={item.rationale ?? ''}
                      placeholder="Add rationale…"
                      onChange={(rationale) => update({ rationale })}
                      onCommit={draft.finish}
                    />
                  </>
                )}
                <DetailMeta {...props} />
                {item.kind === 'stakeholder' && <StakeholderDetail {...props} />}
                {item.kind === 'project' && <ProjectDetail {...props} drafts={drafts} save={save} />}
                <Relations {...props} save={save} />
                <Activity {...draft} />
              </>
            )}
          </motion.article>
          <AnimatePresence initial={false} mode="popLayout">
            {expanded && (
              <motion.aside
                aria-label="Properties"
                initial={reduced ? false : { opacity: 0, x: 6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: reduced ? 0 : 6 }}
                transition={transition}
              >
                <Properties item={item} items={props.items} update={update} />
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </>
  )
}

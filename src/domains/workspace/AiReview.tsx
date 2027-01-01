import { motion } from 'motion/react'
import { ArrowUpRight, Check, Pencil, Plus } from 'lucide-react'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import {
  Anchor,
  Button,
  Field,
  Input,
  MotionButton,
  Pill,
  TextArea,
  useControlMotion,
  EmptyState,
} from '../../design-system'
import { IntegrationLogo } from './IntegrationLogo'
import { sources, type Preview, type Proposal } from './syncReview'
import type { RecordItem } from '../../workspace'

type Props = {
  suggestions: Proposal[]
  items: RecordItem[]
  busy: boolean
  drafts: Record<string, Preview>
  edit: (id: string, preview?: Preview) => void
  resolve: (item: Proposal, preview?: Preview) => void
}
export function AiReview({ suggestions, items, busy, drafts, edit, resolve }: Props) {
  const { interactive, update } = useControlMotion()
  if (!suggestions.length)
    return (
      <EmptyState variant="compact">
        <TwoToneIcon {...workspaceGlyphs.completed} size="auto" />
        <strong>Nothing waiting for review</strong>
        <small>New suggestions will appear here after a sync.</small>
      </EmptyState>
    )
  return (
    <>
      {suggestions.map((item) => {
        const saved = items.some((record) => record.id === item.id)
        const draft = !saved ? drafts[item.id] : undefined
        return (
          <motion.article {...update} key={item.id} className="pub-preview ai-proposal">
            <div className="line">
              <Pill tone={item.kind === 'Risk' ? 'warning' : 'accent'}>{item.kind}</Pill>
              <strong>{item.title}</strong>
            </div>
            {draft ? (
              <motion.div {...update} className="ai-editor">
                <Field>
                  Task title
                  <Input
                    autoFocus
                    maxLength={120}
                    disabled={busy}
                    value={draft.title}
                    aria-invalid={!draft.title.trim()}
                    onChange={(e) => edit(item.id, { ...draft, title: e.target.value })}
                  />
                </Field>
                <Field>
                  Description
                  <TextArea
                    rows={3}
                    maxLength={2000}
                    disabled={busy}
                    value={draft.detail}
                    onChange={(e) => edit(item.id, { ...draft, detail: e.target.value })}
                  />
                </Field>
                <small>Source references will be included in the task.</small>
              </motion.div>
            ) : (
              <div>{item.detail}</div>
            )}
            {item.evidence.map((ref, i) => (
              <div className="line" key={i}>
                <IntegrationLogo id={ref.app} />
                {ref.url ? (
                  <Anchor className="clip" href={ref.url} target="_blank" rel="noreferrer">
                    {ref.title || sources[ref.app].name} <ArrowUpRight size={12} />
                  </Anchor>
                ) : (
                  <small>{ref.title || sources[ref.app].name}</small>
                )}
              </div>
            ))}
            <div className="line ai-wrap">
              {draft ? (
                <Button variant="quiet" disabled={busy} onClick={() => edit(item.id)}>
                  Cancel edits
                </Button>
              ) : (
                <Button variant="quiet" disabled={busy} onClick={() => resolve(item)}>
                  {saved ? 'Clear' : 'Dismiss'}
                </Button>
              )}
              {saved ? (
                <Pill tone="positive">
                  <Check />
                  Task saved
                </Pill>
              ) : (
                <>
                  {!draft && (
                    <Button
                      className="end"
                      variant="quiet"
                      disabled={busy}
                      onClick={() => edit(item.id, { title: item.title, detail: item.detail })}
                    >
                      <Pencil />
                      Edit
                    </Button>
                  )}
                  <MotionButton
                    className={draft ? 'end' : ''}
                    variant="action"
                    {...interactive}
                    disabled={busy || (!!draft && !draft.title.trim())}
                    onClick={() => resolve(item, draft ?? item)}
                  >
                    <Plus />
                    Add task
                  </MotionButton>
                </>
              )}
            </div>
          </motion.article>
        )
      })}
    </>
  )
}

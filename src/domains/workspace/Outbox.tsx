import { LoadingIndicator } from '../../design-system/primitives'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ChevronRight, Send } from 'lucide-react'
import { Anchor, Button, Modal, MotionButton, Select, useControlMotion } from '../../design-system'
import { names, type RecordItem } from '../../workspace'
import { mailLabel } from './gmail'
import { IntegrationLogo } from './IntegrationLogo'
import { PublishDialog, Status } from './Publish'
import { providers, publishable, type Job, type Queue } from './publishing'
import type { useOutbound } from './useOutbound'

type Props = { items: RecordItem[]; queue: ReturnType<typeof useOutbound<Queue>> }
export function Outbox({ items, queue }: Props) {
  const [open, show] = useState(false)
  const [review, set] = useState<{ id: string; initial?: Job }>()
  const { interactive, reveal } = useControlMotion()
  const { data, error, refresh } = queue
  const options = items.filter(publishable)
  const byId = new Map(options.map((item) => [item.id, item]))
  const rows = data ? [...data.jobs, ...data.history] : []
  return (
    <>
      <Button
        variant="action"
        onClick={() => {
          refresh()
          show(true)
        }}
      >
        <Send /> Outbox {data?.jobs.length || ''}
      </Button>
      {open && !review && (
        <Modal title="Outbox" size="compact" onClose={() => show(false)}>
          <motion.div {...reveal} className="pub-body">
            <div className="pub-note">
              Review each saved record before publishing. Later edits stay here until you publish again.
            </div>
            {options.length ? (
              <Select<string>
                label="Choose a saved record"
                value=""
                onChange={(id) => set({ id })}
                options={options.map((item) => ({
                  value: item.id,
                  label: names[item.kind][0].toUpperCase() + names[item.kind].slice(1) + ' · ' + item.title,
                }))}
              />
            ) : (
              <div>Save a task, document, meeting, deployment or incident to get started.</div>
            )}
            {error && (
              <div role="alert">
                {error}{' '}
                <Button variant="action" onClick={refresh}>
                  Retry
                </Button>
              </div>
            )}
            <div className="pub-list">
              <small>Delivery history</small>
              {!rows.length &&
                (error || data ? (
                  <p role="status">{error ? 'History unavailable' : 'Nothing published yet.'}</p>
                ) : (
                  <LoadingIndicator block label="Loading delivery history" />
                ))}
              {rows.map((job) => {
                const item = byId.get(job.record)
                const content = (
                  <>
                    <IntegrationLogo id={job.provider} />
                    <span className="pub-record">
                      <span className="clip">{item?.title ?? 'Deleted record'}</span>
                      <small className="clip">
                        {providers[job.provider]} ·{' '}
                        {job.provider === 'gmail'
                          ? mailLabel(job.target)
                          : job.provider === 'googlemeet'
                            ? 'Meeting link'
                            : job.target.replace('https://', '')}
                      </small>
                      <small>{new Date(job.at * 1000).toLocaleString()}</small>
                    </span>
                    <Status job={job} />
                  </>
                )
                return item ? (
                  <MotionButton
                    className="line pub-job"
                    key={job.id}
                    {...interactive}
                    onClick={() => set({ id: job.record, initial: job })}
                  >
                    {content}
                    <ChevronRight size={14} />
                  </MotionButton>
                ) : (
                  <div className="line pub-job" key={job.id}>
                    {content}
                    {job.url && (
                      <Anchor href={job.url} target="_blank" rel="noopener noreferrer">
                        Open
                      </Anchor>
                    )}
                  </div>
                )
              })}
            </div>
          </motion.div>
        </Modal>
      )}
      {review && <PublishDialog {...review} close={() => set(undefined)} />}
    </>
  )
}

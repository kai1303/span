import { ArrowUpRight, X } from 'lucide-react'
import { Anchor, Button, Panel, Switcher } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { prUrl, type Evidence } from './evidence'
import type { Range } from './contributions'

export function Period({ value, set, period }: { value: number; set: (n: number) => void; period: Range }) {
  return (
    <div className="line pi-tools">
      <Switcher
        fit
        label="Period"
        value={value}
        onChange={set}
        options={[7, 30, 90]}
        optionLabel={(n) => n + ' days'}
      />
      <small className="end">
        {period.from} – {period.through}
      </small>
    </div>
  )
}

export function Sources({
  title,
  rows,
  open,
  close,
  example,
}: {
  title: string
  rows: Evidence[]
  open: (r: RecordItem) => void
  close: () => void
  example: boolean
}) {
  return (
    <Panel
      className="pi-sources"
      aria-label="Supporting records"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="line">
        <h2>
          {title} · {rows.length}
        </h2>
        <Button aria-label="Close evidence" variant="quiet" className="end" onClick={close}>
          <X />
        </Button>
      </div>
      <div className="pi-scroll">
        {rows.map(({ key, title, record, day, fact, pr }) => {
          const text = (
            <span>
              <small>
                {[fact, day, pr && pr.repo + ' #' + pr.number, pr && '@' + pr.author.login]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {title}
            </span>
          )
          return record ? (
            <Button className="pi-source" key={key} data-record-link={record.id} onClick={() => open(record)}>
              {text}
            </Button>
          ) : pr && !example ? (
            <Anchor className="pi-source" key={key} href={prUrl(pr)} target="_blank" rel="noreferrer">
              {text}
              <ArrowUpRight />
            </Anchor>
          ) : (
            <div key={key} className="pi-source">
              {text}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
export const sampling =
  'Up to 50 recently updated merges per sync and 30 reviews per PR. History retains up to 250 human-authored merges per repository over 180 days. Counts may be incomplete.'

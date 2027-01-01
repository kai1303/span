import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Plus } from 'lucide-react'
import { Anchor, Button, Panel } from '../../../design-system/primitives'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import { evidenceLabel, reviewFields, sections } from './notes'
import type { ViewProps } from './types'
import { evidenceFor } from './queries'

export function Reviews(props: ViewProps) {
  const { data, add } = props
  return (
    <>
      <Panel className="oo-section">
        <div className="line">
          <h2 className="line">
            <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
            Review cycles
          </h2>
          <Button variant="quiet" className="end" onClick={() => add('Performance review')}>
            <Plus /> New review
          </Button>
        </div>
        {!data.reviews.length && <small>No upcoming reviews</small>}
        {data.reviews.map((r) => (
          <Review key={r.id} {...props} item={r} />
        ))}
      </Panel>
      <Panel className="oo-section">
        <h2 className="line">
          <TwoToneIcon {...workspaceGlyphs.resume} size="auto" />
          Review history <small>{data.pastReviews.length}</small>
        </h2>
        {!data.pastReviews.length && <small>No previous reviews</small>}
        {data.pastReviews.map((r) => (
          <Review key={r.id} {...props} item={r} past />
        ))}
      </Panel>
    </>
  )
}

function Review({ item, past, open, edit, items, today }: ViewProps & { item: RecordItem; past?: boolean }) {
  const { fields, notes } = sections(item.body, reviewFields)
  const evidence = fields['Supporting evidence'] ?? ''
  const sources = evidenceFor(items, item).filter((r) =>
    evidence.includes('/' + encodeURIComponent(r.id) + ')'),
  )
  const dates = [shortDate(item.start, today), shortDate(item.target, today)].filter(Boolean).join(' – ')
  return (
    <div className="gp-review">
      <div className="line">
        <Button className="gp-title" data-record-link={item.id} onClick={() => open(item)}>
          {item.title}
        </Button>
        <Button variant="pill" className="end" onClick={() => edit(item)}>
          {past ? 'Edit review' : 'Prepare review'}
        </Button>
      </div>
      <small>{[dates, item.status].filter(Boolean).join(' · ')}</small>
      {notes && <p>{notes}</p>}
      {reviewFields.map(
        (h) =>
          fields[h] && (
            <div className="gp-answer" key={h}>
              <small>{h}</small>
              {h === 'Supporting evidence' ? (
                evidence.split('\n').map((line, i) => {
                  const pull =
                    /^- \[([^\[\]]+)\]\((https:\/\/github\.com\/[a-zA-Z0-9-]+\/[\w.-]+\/pull\/\d+)\)$/.exec(
                      line,
                    )
                  if (pull)
                    return (
                      <Anchor key={i} href={pull[2]} target="_blank" rel="noreferrer">
                        {pull[1]}
                      </Anchor>
                    )
                  const source = sources.find((r) => line.endsWith('/' + encodeURIComponent(r.id) + ')'))
                  return source ? (
                    <Button key={i} data-record-link={source.id} onClick={() => open(source)}>
                      {evidenceLabel(source)}
                    </Button>
                  ) : (
                    <p key={i}>{line}</p>
                  )
                })
              ) : (
                <p>{fields[h]}</p>
              )}
            </div>
          ),
      )}
    </div>
  )
}

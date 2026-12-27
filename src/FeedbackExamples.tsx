import { useState } from 'react'
import { ToastExamples } from './ToastExamples'
import { ListChecks } from 'lucide-react'
import {
  Button,
  DataTable,
  Disclosure,
  EmptyState,
  FavoriteButton,
  Notice,
  Panel,
  SearchField,
  SegmentBar,
  Status,
  toast,
  Toaster,
} from './design-system'
import './feedback-examples.css'

const projects = [
  { name: 'Search migration', stage: 'In Progress', open: 6, overdue: 2 },
  { name: 'Usage analytics', stage: 'Planned', open: 4, overdue: 0 },
] as const

export function FeedbackExamples() {
  const [query, search] = useState('')
  const [favorite, select] = useState(false)
  const [failed, fail] = useState(false)
  const matches = projects.filter((row) => row.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Panel id="feedback" aria-label="Feedback and lists">
      <div className="line lib-head">
        <ListChecks />
        <h2>Feedback and lists</h2>
        <small className="end">Sample projects</small>
      </div>
      <div className="pane feedback-example">
        <ToastExamples />
        <div className="line feedback-tools">
          <SearchField
            label="Search sample projects"
            placeholder="Search projects"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <FavoriteButton
            pressed={favorite}
            onChange={(value) => {
              select(value)
              toast.success(value ? 'Added to favorites' : 'Removed from favorites')
            }}
          />
          <Button variant="pill" className="end" onClick={() => fail(true)}>
            Preview error
          </Button>
        </div>
        {failed ? (
          <Notice role="alert">
            Sample update failed.
            <Button
              variant="pill"
              onClick={() => {
                fail(false)
                toast.success('Sample update saved')
              }}
            >
              Retry
            </Button>
          </Notice>
        ) : (
          <Notice>Search projects or select a workload segment to see its task count.</Notice>
        )}
        {matches.length ? (
          <DataTable label="Sample projects" columns={['Project', 'Status', 'Open tasks']}>
            {matches.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td data-label="Status">
                  <Status stage={row.stage} />
                </td>
                <td data-label="Open tasks">
                  <SegmentBar
                    label={row.name + ' workload'}
                    max={8}
                    segments={[
                      {
                        label: row.name + ' on schedule',
                        value: row.open - row.overdue,
                        onSelect: () =>
                          toast.info(row.name + ' · ' + (row.open - row.overdue) + ' on schedule'),
                      },
                      {
                        label: row.name + ' overdue',
                        value: row.overdue,
                        tone: 'negative',
                        onSelect: () => toast.info(row.name + ' · ' + row.overdue + ' overdue'),
                      },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <EmptyState>
            <h2>No matching projects</h2>
            <Button variant="pill" onClick={() => search('')}>
              Clear search
            </Button>
          </EmptyState>
        )}
        <Disclosure label="Previous updates">
          <p>Search migration moved into development. Usage analytics is next.</p>
        </Disclosure>
      </div>
      <Toaster />
    </Panel>
  )
}

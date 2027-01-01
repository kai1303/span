import { useState } from 'react'
import { ToastExamples } from './ToastExamples'
import { FileChanges, FileDiff } from './design-system/replies/FileChanges'
import { CodeBlock } from './design-system/replies/code/SourceBlock'
import { ListChecks } from 'lucide-react'
import {
  Button,
  DataTable,
  Disclosure,
  EmptyState,
  FavoriteButton,
  LoadingIndicator,
  SpanLoading,
  Notice,
  Panel,
  SearchField,
  SegmentBar,
  Status,
  toast,
  Toaster,
} from './design-system'
import './feedback-examples.css'

const changes = ['research', 'spec', 'plan', 'tasks'].map((name) => ({
  path: 'docs/' + name + '.md',
  added: 1,
  removed: 0,
  chunks: [{ value: '# Search ' + name, added: true, removed: false }],
}))

const projects = [
  { name: 'Search migration', stage: 'In Progress', open: 6, overdue: 2 },
  { name: 'Usage analytics', stage: 'Planned', open: 4, overdue: 0 },
] as const

export function FeedbackExamples() {
  const [selected, selectFile] = useState<(typeof changes)[number]>()
  const [query, search] = useState('')
  const [favorite, select] = useState(false)
  const [loading, setLoading] = useState(false)
  const [failed, fail] = useState(false)
  const [showFilter, explainFilter] = useState(false)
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
        <div id="sample-changes">
          <FileChanges files={changes} open={(file) => selectFile(file ?? changes[0])} />
          {selected && <FileDiff file={selected} />}
        </div>
        <div className="line feedback-tools">
          <Button variant="pill" aria-pressed={loading} onClick={() => setLoading(!loading)}>
            Preview loading
          </Button>
          {loading && <LoadingIndicator label="Loading sample projects" />}
          {loading && <SpanLoading label="Loading sample workspace" />}
        </div>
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
        <div id="sample-code">
          <CodeBlock
            language="typescript"
            code="const open = projects.filter(project => project.open > 0)"
            actions={[
              { start: 22, end: 28, label: 'Explain filter', activate: () => explainFilter(!showFilter) },
            ]}
            wrap
          />
          {showFilter && <small role="status">filter keeps projects with open tasks.</small>}
        </div>
      </div>
      <Toaster />
    </Panel>
  )
}

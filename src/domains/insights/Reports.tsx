import { motion } from 'motion/react'
import { ReportRow } from './ReportRow'
import { FilePenLine } from 'lucide-react'
import { Button, Panel, Metrics, Select, Pill, useControlMotion } from '../../design-system'
import { buildReport } from './report'
import { duration, insightsPath, templates } from './view'
import { Throughput } from './DeliveryActivity'
import { reportable } from './privacy'
import type { InsightProps } from './Summary'

export function Reports(props: InsightProps) {
  const { items, today, template, days, to, custom, open, go, create } = props
  const { title, body, sections, facts } = buildReport(items, today, template, props)
  const safe = reportable(items)
  const { reveal } = useControlMotion()
  return (
    <>
      <div className="line ins-report-bar">
        <Select
          label="Report template"
          value={template.key}
          options={templates.map((t) => ({ value: t.key, label: t.title }))}
          onChange={(key) => go(insightsPath('reports', custom ? props : days, key))}
          className="cr-filter ins-choose"
        />
        <Pill tone="accent">{template.audience}</Pill>
        <Button
          variant="primary"
          className="end"
          onClick={() => create('report', { title, body, start: today, category: template.title })}
        >
          <FilePenLine />
          Draft report
        </Button>
      </div>
      <Metrics
        items={[
          { id: 'done', label: 'Delivered · ' + duration(days), value: facts.done.length },
          { id: 'risks', label: 'Open risks & dependencies', value: facts.risks.length },
          { id: 'decisions', label: 'Pending decisions', value: facts.decisions.length },
        ]}
      />
      <div className="ins-pair ins-wide ins-reports">
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Preview</h2>
            <small className="end">{facts.from === to ? to : facts.from + ' – ' + to}</small>
          </div>
          <motion.div key={template.key + facts.from + to} {...reveal}>
            {sections.map(({ title, lines }) => (
              <Panel key={title} className="ins-section">
                <h2>{title}</h2>
                {lines.length ? (
                  lines.map((line) => (
                    <ReportRow key={line.item?.id ?? line.text} line={line} today={today} open={open} />
                  ))
                ) : (
                  <small>None recorded</small>
                )}
              </Panel>
            ))}
          </motion.div>
        </Panel>
        <div className="ins-side">
          <Throughput {...props} items={safe} />
          <Panel className="pane ins-panel">
            <h2>Draft contents</h2>
            <p>
              Delivery covers {facts.from} to {to}. Project health, objectives and open work are current.
              Private notes and linked 1:1 and growth follow-ups are excluded.
            </p>
            <Button variant="quiet" onClick={() => create('report', { start: today })}>
              Start a blank report
            </Button>
          </Panel>
        </div>
      </div>
    </>
  )
}

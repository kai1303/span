import { useState, type CSSProperties } from 'react'
import { ChevronRight, Pencil, Plus, Search, X } from 'lucide-react'
import { Panel, StageIcon, Switcher } from './design-system'
import { TwoToneIcon, type TwoToneGlyph } from './design-system/TwoToneIcon'
import { recordGlyphs, workspaceGlyphs } from './design-system/workspaceGlyphs'
import { stages } from './workspace'

const destinations = {
  'My tasks': workspaceGlyphs.tasks,
  Projects: workspaceGlyphs.projects,
  Decisions: workspaceGlyphs.decisions,
  Commitments: workspaceGlyphs.commitments,
  Documents: workspaceGlyphs.documents,
}
const records = {
  Task: recordGlyphs.issue,
  Project: recordGlyphs.project,
  Decision: recordGlyphs.decision,
  Commitment: recordGlyphs.commitment,
  Document: recordGlyphs.document,
}
const actions = { Add: Plus, Edit: Pencil, Search, Expand: ChevronRight, Close: X }

function samplesFor(icons: Record<string, TwoToneGlyph>) {
  return Object.entries(icons).map(([name, glyph]) => (
    <span key={name}>
      <TwoToneIcon {...glyph} size="auto" />
      {name}
    </span>
  ))
}

export function IconExamples() {
  const [size, setSize] = useState(18)
  const groups = [
    {
      title: 'Destinations',
      hint: 'Use the same symbol in the sidebar, page header and command menu.',
      samples: samplesFor(destinations),
    },
    {
      title: 'Record types',
      hint: 'Use the clipboard for a generic task. Keep custom project icons.',
      samples: samplesFor(records),
    },
    {
      title: 'Task status',
      hint: 'Show the current stage on each task. Pair color with a shape and a label.',
      samples: stages.map((stage) => (
        <span key={stage}>
          <StageIcon stage={stage} />
          {stage}
        </span>
      )),
    },
    {
      title: 'Actions',
      hint: 'Keep controls light with outlines. Give icon buttons an accessible name.',
      samples: Object.entries(actions).map(([name, Icon]) => (
        <span key={name}>
          <Icon aria-hidden />
          {name}
        </span>
      )),
    },
  ]
  return (
    <Panel id="icons" aria-labelledby="icons-title">
      <div className="line lib-head">
        <h2 id="icons-title">Icons</h2>
        <Switcher
          fit
          className="end"
          label="Icon size"
          options={[16, 18, 24]}
          optionLabel={(n) => n + ' px'}
          value={size}
          onChange={setSize}
          panelId="icon-preview"
        />
      </div>
      <div
        className="pane"
        id="icon-preview"
        role="tabpanel"
        aria-label={size + ' px'}
        style={{ '--icon-preview-size': size + 'px' } as CSSProperties}
      >
        {groups.map(({ title, hint, samples }) => (
          <div className="lib-icon-row" key={title}>
            <div>
              <h3>{title}</h3>
              <small>{hint}</small>
            </div>
            <div className="lib-icon-samples" role="group" aria-label={title}>
              {samples}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  )
}

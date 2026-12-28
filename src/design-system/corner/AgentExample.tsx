import { previewCharts, previewResults } from './resultExamples'
import { previewRecords, previewList, previewActivity, previewFailure, previewReply } from './previewReply'
import { useEffect, useState } from 'react'
import {
  Box,
  CircleDashed,
  FileText,
  ChartColumn,
  CircleAlert,
  ListChecks,
  Table2,
  ChartPie,
  UserRound,
} from 'lucide-react'
import { Button, KeyboardShortcut, Panel } from '../primitives'
import type { CornerMode } from './CornerPopover'
import { AgentMark } from './AgentMark'
import { AgentPanel } from './AgentPanel'
import './example.css'

const suggestions = [
  { label: 'Preview response', icon: ChartColumn, prompt: 'Show export performance and next steps.' },
  { label: 'Task activity', icon: ListChecks, prompt: previewActivity },
  { label: 'Workspace records', icon: Box, prompt: previewRecords },
  { label: 'Record list', icon: ListChecks, prompt: previewList },
  { label: 'Structured results', icon: Table2, prompt: previewResults },
  { label: 'All 11 charts', icon: ChartPie, prompt: previewCharts },
  { label: 'Preview error', icon: CircleAlert, prompt: previewFailure },
]

const context = {
  icon: CircleDashed,
  id: 'ENG-5',
  title: 'CSV export fails for large reports in the project dashboard',
}
const mentions = [
  { icon: Box, id: 'Project', title: 'Payment migration', mention: 'Payment migration' },
  { icon: FileText, id: 'Document', title: 'Platform roadmap', mention: 'Platform roadmap' },
  { icon: UserRound, id: 'Member', title: 'Maya Chen', mention: 'Maya Chen' },
]
const hash = '#corner-popover'
export function AgentExample() {
  const [mode, setMode] = useState<CornerMode>(() => (location.hash === hash ? 'open' : 'closed'))
  useEffect(() => {
    function navigate() {
      if (location.hash === hash) setMode('open')
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  return (
    <Panel id="corner-popover" aria-label="Corner popover">
      <div className="line lib-head">
        <AgentMark />
        <h2>Corner popover</h2>
      </div>
      <div className="pane cp-demo">
        <div className="line">
          <Button variant="pill" onClick={() => setMode('open')}>
            <AgentMark />
            Open Agent
          </Button>
          <KeyboardShortcut keys={['⌘', 'J']} />
        </div>
        <p>
          Drop files into the chat or use + to attach them. Click an image to preview it. Type @ to mention a
          record or teammate. Minimize while a preview runs to see the Agent status. Drag the top or left edge
          to resize, or double-click an edge to reset.
        </p>
        <small>
          Local preview only. Messages and files stay in memory until reload. No uploads or AI requests.
        </small>
      </div>
      <AgentPanel
        allowTools="preview"
        ask={previewReply}
        mode={mode}
        onChange={setMode}
        context={context}
        mentions={mentions}
        welcome={{
          heading: 'Try Span Agent',
          description: 'Send a preview, then minimize to see the notification on the Agent button.',
          suggestions,
        }}
        placeholder="@ to mention any issue, project, or document"
        notice="Local preview · No message sent externally"
      />
    </Panel>
  )
}

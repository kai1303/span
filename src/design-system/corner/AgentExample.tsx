import { workspaceGlyphs } from '../workspaceGlyphs'
import { previewCharts, previewResults } from './resultExamples'
import { previewRecords, previewList, previewActivity, previewFailure, previewReply } from './previewReply'
import { useEffect, useState } from 'react'
import { Box, CircleDashed, FileText, FolderGit2, UserRound } from 'lucide-react'
import { Button, KeyboardShortcut, Panel } from '../primitives'
import type { CornerMode } from './CornerPopover'
import { AgentMark } from './AgentMark'
import { EffortMeter } from './EffortMeter'
import { useTeamExample } from './AgentTeamExample'
import { AgentPanel } from './AgentPanel'
import './example.css'

const suggestions = [
  {
    label: 'Preview response',
    icon: workspaceGlyphs.metrics,
    prompt: 'Show export performance and next steps.',
  },
  { label: 'Task activity', icon: workspaceGlyphs.tasks, prompt: previewActivity },
  { label: 'Workspace records', icon: workspaceGlyphs.projects, prompt: previewRecords },
  { label: 'Record list', icon: workspaceGlyphs.tasks, prompt: previewList },
  { label: 'Structured results', icon: workspaceGlyphs.overview, prompt: previewResults },
  { label: 'All 11 charts', icon: workspaceGlyphs.insights, prompt: previewCharts },
  { label: 'Preview error', icon: workspaceGlyphs.risks, prompt: previewFailure },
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
  { icon: CircleDashed, id: 'ENG-42', title: 'Verify the rollback plan', reference: 'ticket' as const },
  { icon: FolderGit2, id: 'demo/search', title: 'demo/search', reference: 'github' as const },
]
const effortLevels = [
  { value: '', label: 'Default · Medium' },
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra high' },
]
const hash = '#corner-popover'
export function AgentExample() {
  const [effort, setEffort] = useState('medium')
  const [team, showTeam] = useState(location.hash === '#team-composer')
  const [mode, setMode] = useState<CornerMode>(() =>
    team ? 'full' : location.hash === hash ? 'open' : 'closed',
  )
  function change(next: CornerMode) {
    if (next === 'closed') showTeam(false)
    setMode(next)
  }
  const preview = useTeamExample(team, change, () => showTeam(false))
  useEffect(() => {
    function navigate() {
      if (location.hash === hash || location.hash === '#team-composer') {
        showTeam(location.hash === '#team-composer')
        setMode(location.hash === hash ? 'open' : 'full')
      }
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
          <Button
            variant="pill"
            onClick={() => {
              showTeam(false)
              setMode('open')
            }}
          >
            <AgentMark />
            Open Agent
          </Button>
          <KeyboardShortcut keys={['⌘', 'J']} />
          <Button
            id="team-composer"
            variant="pill"
            onClick={() => {
              showTeam(true)
              setMode('full')
            }}
          >
            Open team chat
          </Button>
        </div>
        <p>
          Use + to choose an Agent skill, add context or paste code. Expand a long prompt or try dictation.
          Paste a screenshot or drop a file. Type @ to mention a record or teammate. During a reply, send
          another message to queue it, then edit or cancel it. Select reply text to quote it. Drag a panel
          edge to resize.
        </p>
        <small>
          Messages and files stay in memory until reload. Dictation uses your browser’s speech service.
        </small>
      </div>
      <AgentPanel
        picker={(pending) => (
          <div className="wa-chat-pickers">
            <EffortMeter
              options={effortLevels}
              value={effort}
              defaultValue="medium"
              label={effortLevels.find((o) => o.value === (effort || 'medium'))!.label}
              disabled={pending}
              onChange={setEffort}
            />
          </div>
        )}
        skills={{
          agent: 'preview',
          label: 'Preview',
          load: async () => [
            {
              id: 'a'.repeat(64),
              agent: 'preview',
              name: 'architecture-review',
              origin: 'Example',
              description: 'Review system components, dependencies and trade-offs.',
            },
          ],
        }}
        allowTools="preview"
        ask={previewReply}
        mode={mode}
        onChange={setMode}
        context={context}
        mentions={mentions}
        listSources={async () =>
          mentions.slice(0, 2).map(({ id, title }) => ({ id, title, href: '#/gallery/' + id }))
        }
        welcome={{
          heading: 'Try Span Agent',
          description: 'Send a preview, then minimize to see the notification on the Agent button.',
          suggestions,
        }}
        placeholder="@ to mention any issue, project, or document"
        notice="Local preview · No message sent externally"
        {...preview}
      />
    </Panel>
  )
}

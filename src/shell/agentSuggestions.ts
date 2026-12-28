import {
  AlignLeft,
  CalendarClock,
  CircleCheck,
  FilePenLine,
  Filter,
  History,
  Link2,
  ListChecks,
  Network,
  Quote,
  Search,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { scanPrompt } from './journeyCommand.ts'
import { active } from '../domains/workspace/domain.ts'
import { names, type RecordItem } from '../workspace.ts'
import { scopedRows, type AgentSource } from './agentContext.ts'
import { allowTraversal } from './agentGraph.ts'

const suggestion = (icon: LucideIcon, label: string, prompt: string) => ({ icon, label, prompt })
const shortcut = (icon: LucideIcon, label: string, preview: string) => ({
  icon,
  label,
  prompt: label,
  preview,
})

function knowledgePrompts(view: AgentSource['view']) {
  const summary = view?.summary
  if (view?.trace) {
    const impact = view.trace.mode === 'Impact'
    return [
      suggestion(
        Network,
        impact ? 'Explain downstream impact' : 'Explain this path',
        impact
          ? 'Which records depend on the selected node? Trace the downstream impact and cite the links.'
          : 'Explain the selected path step by step. Distinguish dependencies from shared ownership.',
      ),
      suggestion(
        Quote,
        'Check the evidence',
        'Which steps in this trace have direct evidence? Cite the sources and flag any gaps.',
      ),
    ]
  }
  if (view?.selectedClaimId)
    return [
      suggestion(
        Quote,
        'Explain this evidence',
        'Explain the selected link using its approved quote and cite the source.',
      ),
      suggestion(
        Search,
        'Check what’s missing',
        'What does the selected evidence establish, and what would I need to verify separately?',
      ),
    ]
  if (view?.layout === 'Quality')
    return [
      suggestion(
        ListChecks,
        'Prioritize quality checks',
        'Use the finding counts in this view to prioritize what to verify. Explain how to check each category before drawing conclusions.',
      ),
    ]
  if (view?.layout === 'Review' || view?.layout === 'Ontology')
    return [
      suggestion(
        ListChecks,
        view.layout === 'Review' ? 'Plan my review' : 'Check a relationship type',
        'Using the current Knowledge view, suggest a short checklist for verifying proposed links and their definitions before approval.',
      ),
    ]
  if (view?.selectedConceptId || summary?.selectedNode)
    return [
      suggestion(
        Network,
        'Explain this node',
        'Explain the selected node and its strongest connections. Cite the approved sources.',
      ),
      suggestion(
        History,
        'What changed over time?',
        'How have the relationships of the selected node changed over time? Cite dated evidence.',
      ),
    ]
  if (summary?.searchResults === 0 && !summary.selectedSection && view?.filters?.length) return []
  return [
    suggestion(
      Network,
      summary?.selectedSection
        ? 'Explain this section'
        : view?.layout === 'Graph'
          ? 'Explain this graph'
          : 'Summarize these connections',
      'Summarize the connections in the current Knowledge view. Use only the visible scope and cite the records behind each link.',
    ),
    suggestion(
      Search,
      'Find dependencies',
      'Which dependencies in this view could hold up work? Distinguish explicit links from shared ownership.',
    ),
  ]
}

function taskPriority(rows: RecordItem[], today: string) {
  const tasks = rows.filter((row) => row.kind === 'issue' && active(row))
  const late = tasks.filter((row) => row.target && row.target < today).length
  if (late)
    return suggestion(
      CalendarClock,
      `Review ${late} overdue task${late === 1 ? '' : 's'}`,
      'Review overdue open tasks in this view. Prioritize by urgency and due date, and suggest the next step for each. Flag any gaps in the available records.',
    )
  if (tasks.some((row) => row.target === today))
    return suggestion(
      CalendarClock,
      'What’s due today?',
      'Which open tasks in this view are due today? Put urgent work first and flag blockers.',
    )
  if (tasks.length)
    return suggestion(
      ListChecks,
      'What should I work on next?',
      'Rank up to three open tasks in this view by priority, due date and dependencies. Explain the order.',
    )
}

function recordPrompts(item: RecordItem, source: AgentSource) {
  const type = names[item.kind]
  const summary = suggestion(
    AlignLeft,
    'Summarize this ' + type,
    'Summarize this ' + type + ' and flag anything that needs attention.',
  )
  if (source.page.memberTab && source.page.memberTab !== 'overview')
    return [
      suggestion(
        AlignLeft,
        'Summarize this tab',
        'Summarize only the current profile tab and highlight any follow-ups supported by the visible entries.',
      ),
    ]
  switch (item.kind) {
    case 'project':
      return [
        taskPriority(scopedRows(source), source.today) ??
          suggestion(
            TriangleAlert,
            'Check project health',
            'Assess this project against its target date. What puts delivery at risk? Cite the relevant tasks.',
          ),
        suggestion(
          FilePenLine,
          'Draft a project update',
          'Draft a short update for this project covering progress, risks and next steps. Include owners and dates only where recorded.',
        ),
      ]
    case 'issue':
      if (!active(item))
        return [
          summary,
          suggestion(
            CircleCheck,
            'Check for follow-ups',
            'What follow-up work, if any, remains after this task was closed? Check linked records.',
          ),
        ]
      return [
        suggestion(
          ListChecks,
          item.target && item.target < source.today ? 'Plan a recovery' : 'Break down this task',
          'Suggest the next steps for this task based on its description, priority and due date. Flag missing details.',
        ),
        suggestion(
          TriangleAlert,
          'Check for blockers',
          'What blocks this task? Cite dependencies and identify who can help, without assuming shared ownership means a blocker.',
        ),
      ]
    case 'document':
      return [
        suggestion(
          AlignLeft,
          'Summarize this section',
          'Summarize the document excerpt I’m reading. Call out key decisions and unresolved questions.',
        ),
        suggestion(
          ListChecks,
          'Extract action items',
          'List action items from this excerpt with owners and deadlines where stated. Quote the supporting text.',
        ),
      ]
    case 'meeting':
      return [
        item.body.trim()
          ? suggestion(
              ListChecks,
              'Extract meeting follow-ups',
              'Pull decisions and action items from these meeting notes. Include owners and deadlines where recorded.',
            )
          : suggestion(
              FilePenLine,
              'Draft a meeting agenda',
              'Draft a short agenda for this meeting using its participants and linked work.',
            ),
        summary,
      ]
    case 'incident':
      return [
        suggestion(
          History,
          'Reconstruct the timeline',
          'Build a timeline of this incident from events and linked deployments. Separate confirmed causes from hypotheses.',
        ),
        summary,
      ]
    default:
      return [summary]
  }
}

const pageQuestions: Record<string, string> = {
  home: 'What needs attention today?',
  inbox: 'Which items need a reply?',
  calendar: 'How should I prepare?',
  documents: 'What do these documents cover?',
  projects: 'Which projects are at risk?',
  roadmap: 'Which milestones are at risk?',
  capacity: 'Where is work overloaded?',
  risks: 'Which risks need action first?',
  team: 'Who may need support?',
  onboarding: 'What should we set up next?',
  offboarding: 'Which handoffs are pending?',
  delegation: 'What needs follow-up?',
  stakeholders: 'Who needs an update?',
  decisions: 'Which decisions are pending?',
  commitments: 'Which promises are due soon?',
  services: 'Which services need attention?',
  deployments: 'Which releases need review?',
  incidents: 'Which incidents are unresolved?',
  strategy: 'Which goals are off track?',
  metrics: 'Are we on track for the goal?',
  insights: 'What changed this period?',
  health: 'What does the team pulse show?',
  reports: 'What should I highlight?',
}

// Build drafts from the same foreground scope as the answer. Never copy record text into instructions.
export function agentSuggestions(source: AgentSource) {
  const { item, page, view, today } = source
  if (page.key === 'hiring') return [shortcut(AlignLeft, 'Hiring status', 'Look up a candidate or position')]
  if (item) {
    const prompts = recordPrompts(item, source)
    if (allowTraversal(source))
      prompts.push(shortcut(Network, 'Trace links', 'Follow connections from this record'))
    if (prompts.length < 3 && scopedRows(source).length)
      prompts.push(shortcut(Link2, 'Related items', 'Show recently updated related records'))
    return prompts
  }
  if (source.role === 'em' && (page.key === 'onboarding' || page.key === 'offboarding')) {
    return [
      shortcut(ListChecks, scanPrompt, 'Overdue work and blockers across active plans · Local'),
      shortcut(CalendarClock, 'Scan ' + page.key, 'Check only this board · Local'),
      shortcut(History, 'Recent items', 'Show the latest updates in this view'),
    ]
  }
  if (page.key === 'knowledge') {
    const prompts = knowledgePrompts(view)
    if (prompts.length) return prompts
  }
  if (view?.layout.startsWith('DORA') && view.summary?.metric)
    return [
      suggestion(
        page.icon,
        'Compare the two periods',
        'Compare the selected DORA metric with the previous period. Use the displayed values and flag any limits in the sample.',
      ),
      suggestion(
        Search,
        'Inspect the evidence',
        'Which events in the current view help explain the selected metric? Cite them and flag uncertainty.',
      ),
    ]
  const rows = scopedRows(source)
  if (view?.rows && !rows.length && view.filters?.length)
    return [
      suggestion(
        Filter,
        'Review these filters',
        'Explain the active filters on this page. Which could I relax to see more matches?',
      ),
    ]
  const prompts = []
  const priority = ['tasks', 'home', 'inbox'].includes(page.key) && taskPriority(rows, today)
  if (priority) prompts.push(priority)
  const question = pageQuestions[page.key]
  if (question)
    prompts.push(
      suggestion(
        page.icon,
        question,
        question +
          ' Use the current ' +
          page.label +
          ' view and its filters. Cite the records or figures behind your answer.',
      ),
    )
  if (!prompts.length || (rows.length && prompts.length === 1))
    prompts.push(
      suggestion(
        AlignLeft,
        view?.filters?.length ? 'Summarize these results' : 'Summarize this view',
        'Summarize the current ' +
          page.label +
          ' view, respecting the active filters. Highlight anything that needs attention.',
      ),
    )
  if (rows.length) prompts.push(shortcut(History, 'Recent items', 'Show the latest updates in this view'))
  return prompts
}

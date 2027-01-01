import type * as System from './design-system'

export const sections = {
  calendar: 'Calendar',
  'event-details': 'Event details',
  'meeting-composer': 'Meeting composer',
  'spatial-charts': '3D charts',
  'isometric-heatmap': 'Isometric heatmap',
  'illos-charts': 'Illos charts',
  metrics: 'Metrics',
  views: 'Views and filters',
  writing: 'Rich text',
  tracking: 'Project tracking',
  connections: 'Connection map',
  icons: 'Icons',
  commands: 'Command menu',
  overlays: 'Overlays',
  'corner-popover': 'Agent',
  'run-examples': 'Run history and sources',
  pickers: 'Menus and dates',
  'time-picker': 'Time picker',
  feedback: 'Toasts and feedback',
  'form-components': 'Inputs and selection',
  'delivery-components': 'Project review',
  activity: 'Activity and dependencies',
  'home-components': 'Home',
  'inline-editing': 'Inline editing',
  controls: 'Form controls',
} as const

// Include feature controls imported by the app through their own modules.
type FeatureControl =
  | 'RunTrace'
  | 'AgentTeam'
  | 'AgentTeamComposer'
  | 'AgentApproval'
  | 'SourceDeck'
  | 'RadialMap'
  | 'AgentComposer'
  | 'AgentReply'
  | 'ReferenceText'
  | 'AgentMarkdown'
  | 'CopyButton'
  | 'AgentEntityCard'
  | 'AgentEntityList'
  | 'ReorderList'
  | 'KanbanBoard'
  | 'ProcessSankey'
  | 'SpanBrand'
  | 'TwoToneIcon'
  | 'FileChanges'
  | 'ChangeStats'
  | 'FileDiff'
  | 'CodeBlock'
  | 'TaskAttachments'
  | 'IssueIcon'
  | 'TaskIcon'
  | 'TaskProperties'
  | 'IssueActivity'
  | 'IssueTools'
  | 'AttachButton'
type PublicName = keyof typeof System
type ComponentName = Extract<PublicName, Capitalize<PublicName>> | FeatureControl
type Demo = readonly [section: keyof typeof sections, instruction: string, target?: string]

export const examples = {
  RunTrace: ['run-examples', 'Select a stage, then preview testing to see the active stage.'],
  AgentTeamComposer: [
    'corner-popover',
    'Open team chat, select Testing, then retry and finish the upload.',
    'team-composer',
  ],
  AgentTeam: ['run-examples', 'Answer Intake or stop and restart a sample agent.', 'team-example'],
  AgentApproval: ['run-examples', 'Allow or deny a sample request, then reset the gate.', 'approval-example'],
  SourceDeck: ['run-examples', 'Choose a source to read its details.', 'source-example'],
  Calendar: ['calendar', 'Switch to Month, select a date and toggle the agenda.'],
  NextUpCalendar: [
    'calendar',
    'Switch between Next up and Focus time. Select a meeting block to inspect it.',
  ],
  EventDetailPanel: ['event-details', 'Choose Preview event to open the meeting details.'],
  EventCard: ['event-details', 'Select an event in either Agenda or Week to inspect it.'],
  AgendaList: ['event-details', 'Choose Agenda and open a meeting from the list.'],
  WeekCalendar: ['event-details', 'Choose Week, change the day and open a meeting block.'],
  EventTimeRange: ['event-details', 'Choose Preview event, then open a past meeting to compare time ranges.'],
  MeetingJoinButton: [
    'event-details',
    'Choose Preview event and focus Join Google Meet. Following the link opens Google Meet in a new tab.',
  ],
  RecurrenceLabel: ['event-details', 'Choose Preview event and change the repeat schedule in the example.'],
  AttendeeGroup: [
    'event-details',
    'Choose Preview event and expand the guests to see their attendance responses.',
  ],
  MeetingPreparation: ['event-details', 'Choose Preview event, add an agenda topic and check it off.'],
  MeetingNotes: [
    'event-details',
    'Choose Preview event and write a note. Close and reopen the event to see your changes.',
  ],
  ActionItemList: ['event-details', 'Choose Preview event, add a follow-up and mark it complete.'],
  MeetingHistory: ['event-details', 'Choose Preview event and open the previous engineering sync.'],
  MeetingComposer: [
    'meeting-composer',
    'Choose New meeting or Try 1:1, then edit the time and participants.',
  ],
  StackedBar3D: [
    'spatial-charts',
    'Drag to rotate the weekly delivery chart, then select a segment to inspect it.',
  ],
  Donut3D: ['spatial-charts', 'Select a delivery health slice to inspect its share.', 'donut-preview'],
  Area3D: ['spatial-charts', 'Move across weekly releases to compare values over time.', 'area-preview'],
  Treemap3D: ['spatial-charts', 'Select a budget tile to inspect its allocation.', 'treemap-preview'],
  Network3D: ['spatial-charts', 'Select a launch dependency to trace its connections.', 'network-preview'],
  RankedTrends: ['illos-charts', 'Select a stage to highlight its rank.', 'ranked-trends'],
  ReliabilityStrip: ['illos-charts', 'Use the arrows to inspect daily results.', 'reliability-strip'],
  FleetRollout: ['illos-charts', 'Select a stage and inspect a session with the arrow keys.', 'fleet-rollout'],
  UsageBudget: ['illos-charts', 'Isolate a stage or drag the budget guide.', 'usage-budget'],
  ShaderDonut: ['illos-charts', 'Select a slice or its label to see its count.', 'shader-donut'],
  DottedBars: ['illos-charts', 'Select a segment or toggle a series in the legend.', 'dotted-bars'],
  ShaderGrid: ['illos-charts', 'Use the arrow keys to compare stage percentages.', 'shader-grid'],
  ShaderSparkline: ['illos-charts', 'Hover the trend to inspect daily token counts.', 'shader-sparkline'],
  ProjectionChart: ['illos-charts', 'Compare projected and historical totals with the arrow keys.', 'projection-chart'],
  AttemptPlot: ['illos-charts', 'Inspect a timing, press Enter to pin it and Escape to clear.', 'attempt-plot'],
  BucketGrid: ['illos-charts', 'Choose a period to see the duration counts.', 'bucket-grid'],
  FunnelChart: ['illos-charts', 'Select a step to see its share of all sessions.', 'funnel-chart'],
  AreaChart: ['illos-charts', 'Drag across days or use Shift and the arrow keys.', 'area-chart'],
  IsometricHeatmap: ['isometric-heatmap', 'Change the palette and inspect a day in the activity surface.'],
  Metrics: ['metrics', 'Select a metric, then change the reporting period.'],
  GroupedBars: [
    'metrics',
    'Select a quarter in Planned and actual to compare the amounts.',
    'grouped-preview',
  ],
  LevelWheel: [
    'metrics',
    'Hover a segment or use the arrow keys. Press Enter to pin and Escape to clear.',
    'level-wheel-preview',
  ],
  RadarPair: [
    'metrics',
    'Hover a skill on either radar or use the arrow keys to compare both scores.',
    'radar-pair-preview',
  ],
  RadarChart: [
    'metrics',
    'Use ← and → for skills, ↑ and ↓ for series. Click or press Enter to pin. Escape clears the selection.',
    'radar-preview',
  ],
  BubbleChart: [
    'metrics',
    'Change the period or turn on direct labels to compare effort, benefit and cost.',
    'bubble-preview',
  ],
  TrendChart: [
    'metrics',
    'Move along the trend or change the period to compare the series with its goal.',
    'trend-preview',
  ],
  ViewTabs: ['views', 'Switch from All projects to Needs attention.'],
  GroupHeader: ['views', 'Group by Health in Display and collapse a project group.'],
  DisplayOptions: ['views', 'Open Display and change the grouping, ordering or sort direction.'],
  BreakdownPanel: [
    'views',
    'Select a group in Breakdown to filter the project list. Use Toggle breakdown to hide or show it.',
  ],
  FilterBuilder: ['views', 'Open Filter, choose a property and pick a value.'],
  FilterChips: ['views', 'Add a filter, then edit or remove its chip.'],
  ProjectHoverCard: ['views', 'Hover over a project name or focus its row to inspect its summary.'],
  RichTextEditor: ['writing', 'Edit the sample notes or select a phrase to format it.'],
  TemplatePicker: ['writing', 'Choose Insert template to append a template to your notes.'],
  WritingLayer: ['writing', 'Select a phrase and move the selection to reposition the formatting layer.'],
  FloatingFormattingToolbar: [
    'writing',
    'Select text, then apply bold or another format from the floating toolbar.',
  ],
  SlashCommandMenu: [
    'writing',
    'Start a new line and type / to choose a block with the arrow keys and Enter.',
  ],
  MentionPicker: ['writing', 'Start a new line and type @ to insert a sample person, task or project.'],
  ProjectProgressGraph: ['tracking', 'Hover over or focus a point to inspect progress on that date.'],
  HealthUpdateCard: ['tracking', 'Change project health to update the status and text of the latest report.'],
  HealthIndicator: ['tracking', 'Switch between health levels and compare the label and color.'],
  MilestoneTracker: ['tracking', 'Toggle a milestone or open its editor to change the target date.'],
  ResourceList: ['tracking', 'Open a resource or add a link or document. Changes stay in this preview.'],
  DraftDialog: ['tracking', 'Open a milestone, change its title and try closing it before saving.'],
  ReorderList: ['connections', 'Drag a release priority or focus its grip and use the up and down arrows.'],
  KanbanBoard: ['connections', 'Drag the website release to Review or use the move button.'],
  ProcessSankey: ['connections', 'Select the Web source in the release flow and press Escape to clear.'],
  RadialMap: ['connections', 'Choose a node, switch from Ring to Free and fit the map.', 'radial-example'],
  ConnectionMap: [
    'connections',
    'Trace a direct connection or follow a workflow through its intermediate step. Select again to clear.',
  ],
  CommandPalette: ['commands', 'Open the command menu and search for a project or action.'],
  CommandIcon: [
    'commands',
    'Open the command menu and search for task, project or document to compare the icons.',
  ],
  KeyboardShortcut: [
    'commands',
    'Open the command menu with the displayed shortcut. Press Escape to return.',
  ],
  TaskComposer: ['commands', 'Choose New task and edit its properties. Saving creates a sample task only.'],
  ProjectComposer: ['overlays', 'Choose New project and edit its name, icon and properties.'],
  ProjectIcon: ['overlays', 'Open a project, change its icon and save the example.'],
  ProjectIconPicker: ['overlays', 'Choose New project and open the icon beside the project name.'],
  EmojiList: ['overlays', 'Open the project icon picker, switch to emoji and search for one.'],
  Popover: ['overlays', 'Open Display and change how projects are shown.'],
  ContextMenu: ['overlays', 'Right-click a project row or focus its name and press Shift+F10.'],
  Modal: ['overlays', 'Choose New project. Press Escape to dismiss the dialog.'],
  EffortMeter: [
    'corner-popover',
    'Open Agent and click the effort meter. Drag or use arrow keys, then press Enter.',
  ],
  AgentComposer: [
    'corner-popover',
    'Open Agent and choose + → Agent skills. Add context, paste code, expand the editor or try dictation.',
  ],
  AgentReply: ['corner-popover', 'Send Task activity in Agent and expand the activity under the reply.'],
  ReferenceText: ['corner-popover', 'Open Agent, select @ENG-42 and @demo/search, then click either pill.'],
  AgentMarkdown: ['corner-popover', 'Open Agent, send Preview response and inspect the formatted table.'],
  CopyButton: ['corner-popover', 'Open Agent, send Preview response and select Copy response.'],
  AgentEntityCard: [
    'corner-popover',
    'Send Workspace records in Agent, then hover or focus a link to preview it.',
  ],
  AgentEntityList: ['corner-popover', 'Send Record list in Agent and expand the list.'],
  AgentPanel: [
    'corner-popover',
    'Open Agent, choose a sample response or all 11 charts, then press Send message to run the local preview.',
  ],
  CornerPopover: ['corner-popover', 'Open Agent, resize the panel and try minimizing and restoring it.'],
  Dropdown: ['pickers', 'Open Project actions and choose an action to update the sample.'],
  MenuList: ['pickers', 'Open Status, filter the options and use arrow keys and Enter to select one.'],
  Select: ['pickers', 'Open Status, search for a stage and select it.'],
  MultiSelect: ['pickers', 'Open Members, select multiple people and remove one.'],
  Initials: ['pickers', 'Open Members and select a person to see their initials in the results.'],
  DatePicker: ['pickers', 'Open Target date, choose a date and try clearing it.'],
  DurationPresets: ['time-picker', 'Choose a duration and check the calculated end time.'],
  TimePicker: ['time-picker', 'Change the start time by typing or using the time wheels.'],
  SearchField: ['feedback', 'Search for a project, then clear the search to restore the list.'],
  FavoriteButton: [
    'feedback',
    'Toggle the star with a click or Space. The icon and pressed state change together.',
  ],
  Tooltip: ['feedback', 'Hover over the star or focus it with Tab. Press Escape to dismiss the hint.'],
  Toaster: ['feedback', 'Try the sample success, error, loading and undo notifications.'],
  SpanLoading: ['feedback', 'Toggle Preview loading to see the Span logo shimmer.'],
  LoadingIndicator: ['feedback', 'Toggle Preview loading to show or hide the progress icon.'],
  Notice: ['feedback', 'Choose Preview error, then Retry to return to the normal notice.'],
  EmptyState: ['feedback', 'Search for a nonexistent project and use Clear search to recover.'],
  Disclosure: ['feedback', 'Expand Previous updates, then collapse it with Enter.'],
  SegmentBar: ['feedback', 'Select an open task segment to see its count.'],
  DataTable: ['feedback', 'Filter the rows with the search field or activate a workload segment.'],
  FileChanges: [
    'feedback',
    'Hover over a document to preview its changes, or expand the file list.',
    'sample-changes',
  ],
  ChangeStats: [
    'feedback',
    'Expand the file list to compare additions and deletions for tasks.md with the totals.',
    'sample-changes',
  ],
  FileDiff: ['feedback', 'Select a file to inspect its line changes.', 'sample-changes'],
  CodeBlock: ['feedback', 'Select Copy to copy the TypeScript example.', 'sample-code'],
  Radio: ['form-components', 'Change the sort order and compare the project rows.'],
  Checkbox: ['form-components', 'Clear one status and inspect the mixed state on the parent checkbox.'],
  Toggle: ['form-components', 'Toggle Show completed projects to update the preview.'],
  Switcher: ['form-components', 'Use the arrow keys to switch date ranges and layouts.'],
  LayoutIcon: ['form-components', 'Switch between list, board and timeline using the icon buttons.'],
  ActivityFeed: ['activity', 'Send a comment, then save a status note to see both in the feed.'],
  DependencyRow: ['activity', 'Open a dependency to see what blocks the project and what it blocks.'],
  DetailsPane: ['activity', 'Select a dependency, switch to the other one and close the details pane.'],
  ConfirmDialog: [
    'activity',
    'Choose Reset activity. Cancel to keep comments or confirm to restore the example.',
  ],
  SaveButton: ['activity', 'Edit the status note and save it to add a new activity event.'],
  TooltipLink: [
    'activity',
    'Open a dependency and hover over the project tracking link to preview its destination.',
  ],
  Status: ['activity', 'Choose a workflow stage to update its status label and icon.'],
  StageIcon: ['activity', 'Change the workflow stage to compare its indicator.'],
  MetricTile: ['home-components', 'Change the sample day plan to compare planned focus time.'],
  CapacityBar: [
    'home-components',
    'Change the sample day plan to move from available capacity to overbooking.',
  ],
  UpcomingMeeting: [
    'home-components',
    'Expand Prepare, then change Sample time to see the next meeting or an empty schedule.',
  ],
  DailyTimeline: [
    'home-components',
    'Select a block in Daily timeline to inspect the meeting.',
    'timeline-preview',
  ],
  DonutChart: [
    'home-components',
    'Select a category in the time allocation legend to inspect its share.',
    'allocation-preview',
  ],
  TrafficFlow: [
    'home-components',
    'Trace a stream across columns. Press Escape to clear the route.',
    'traffic-preview',
  ],
  SankeyChart: [
    'home-components',
    'Select a node or flow to isolate a path. Select it again to reset.',
    'flow-preview',
  ],
  StackedBarChart: [
    'home-components',
    'Use the weekly workload legend to hide and restore a series.',
    'workload-preview',
  ],
  VerticalBarChart: [
    'home-components',
    'Switch the focus time range and inspect a daily bar.',
    'focus-preview',
  ],
  CalendarHeatmap: [
    'home-components',
    'Select a day or use the arrow keys to inspect review activity.',
    'reviews-preview',
  ],
  ProjectProgress: [
    'home-components',
    'Switch the progress snapshot to compare completed issue counts.',
    'progress-preview',
  ],
  AgendaRow: ['home-components', 'Open an agenda row to inspect the meeting.', 'agenda-preview'],
  AttentionList: [
    'home-components',
    'Check off an item and watch the open count change.',
    'attention-preview',
  ],
  InlineText: ['inline-editing', 'Edit the title or description, then blur the field to commit the change.'],
  Peek: ['inline-editing', 'Choose Preview and open the sample issue or close the preview.'],
  TaskProperties: ['inline-editing', 'Open a property such as Status or Priority and change its value.'],
  IssueTools: ['inline-editing', 'Choose a reaction or attach a small local file.'],
  IssueActivity: ['inline-editing', 'Add a comment and try its reaction or reply actions.'],
  AttachButton: ['inline-editing', 'Use the paperclip to select a local file for the sample issue.'],
  TaskAttachments: ['inline-editing', 'Remove the sample file, then choose Reset to restore it.'],
  IssueIcon: ['inline-editing', 'Use the reaction icon to add a reaction to the sample issue.'],
  TaskIcon: ['inline-editing', 'Change a task property to see its icon or use the attachment icon.'],
  Anchor: ['controls', 'Follow the project link to the editable project tracking example.'],
  Button: ['controls', 'Update the preview or reset the sample form.'],
  Field: ['controls', 'Click the Project label to focus its input.'],
  Input: ['controls', 'Edit the project name and update the preview.'],
  TextArea: ['controls', 'Enter multiple lines of notes and update the preview.'],
  MotionButton: ['controls', 'Hover, focus or press Reset to restore the sample form.'],
  Panel: ['controls', 'Change the form inputs to update the sample panel.'],
  Pill: ['controls', 'Choose a label tone to change the sample pill.'],
  ProgressBar: ['controls', 'Change Progress, then choose Update preview to animate the bar.'],
  Collapse: ['feedback', 'Toggle Previous updates to animate the content in and out.'],
  SpanBrand: ['controls', 'Follow the logo next to Project tracking to open that example.'],
  TwoToneIcon: ['icons', 'Change the icon size and compare My tasks with a task and its workflow states.'],
} as const satisfies Record<ComponentName, Demo>

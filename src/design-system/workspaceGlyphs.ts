import { contentGlyphs, dot } from './contentGlyphs.ts'
import type { Kind } from '../workspace'
import type { TwoToneGlyph } from './TwoToneIcon'
import { AlarmIcon } from '@phosphor-icons/react/dist/csr/Alarm'
import { BellIcon } from '@phosphor-icons/react/dist/csr/Bell'
import { BookmarkSimpleIcon } from '@phosphor-icons/react/dist/csr/BookmarkSimple'
import { BookOpenIcon } from '@phosphor-icons/react/dist/csr/BookOpen'
import { CalendarDotsIcon } from '@phosphor-icons/react/dist/csr/CalendarDots'
import { CalendarXIcon } from '@phosphor-icons/react/dist/csr/CalendarX'
import { ChartBarIcon } from '@phosphor-icons/react/dist/csr/ChartBar'
import { ChartLineUpIcon } from '@phosphor-icons/react/dist/csr/ChartLineUp'
import { ChartPieSliceIcon } from '@phosphor-icons/react/dist/csr/ChartPieSlice'
import { ChatCircleDotsIcon } from '@phosphor-icons/react/dist/csr/ChatCircleDots'
import { ChatsIcon } from '@phosphor-icons/react/dist/csr/Chats'
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle'
import { CheckSquareIcon } from '@phosphor-icons/react/dist/csr/CheckSquare'
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock'
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise'
import { CompassIcon } from '@phosphor-icons/react/dist/csr/Compass'
import { FactoryIcon } from '@phosphor-icons/react/dist/csr/Factory'
import { FilesIcon } from '@phosphor-icons/react/dist/csr/Files'
import { GaugeIcon } from '@phosphor-icons/react/dist/csr/Gauge'
import { GitPullRequestIcon } from '@phosphor-icons/react/dist/csr/GitPullRequest'
import { GraphIcon } from '@phosphor-icons/react/dist/csr/Graph'
import { HandshakeIcon } from '@phosphor-icons/react/dist/csr/Handshake'
import { HardDrivesIcon } from '@phosphor-icons/react/dist/csr/HardDrives'
import { HeartbeatIcon } from '@phosphor-icons/react/dist/csr/Heartbeat'
import { HourglassMediumIcon } from '@phosphor-icons/react/dist/csr/HourglassMedium'
import { HouseIcon } from '@phosphor-icons/react/dist/csr/House'
import { IdentificationBadgeIcon } from '@phosphor-icons/react/dist/csr/IdentificationBadge'
import { KeyIcon } from '@phosphor-icons/react/dist/csr/Key'
import { LayoutIcon } from '@phosphor-icons/react/dist/csr/Layout'
import { LinkSimpleIcon } from '@phosphor-icons/react/dist/csr/LinkSimple'
import { ListBulletsIcon } from '@phosphor-icons/react/dist/csr/ListBullets'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { MapTrifoldIcon } from '@phosphor-icons/react/dist/csr/MapTrifold'
import { NewspaperIcon } from '@phosphor-icons/react/dist/csr/Newspaper'
import { NotebookIcon } from '@phosphor-icons/react/dist/csr/Notebook'
import { PackageIcon } from '@phosphor-icons/react/dist/csr/Package'
import { PlantIcon } from '@phosphor-icons/react/dist/csr/Plant'
import { PulseIcon } from '@phosphor-icons/react/dist/csr/Pulse'
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/csr/PuzzlePiece'
import { RocketIcon } from '@phosphor-icons/react/dist/csr/Rocket'
import { ShapesIcon } from '@phosphor-icons/react/dist/csr/Shapes'
import { SignpostIcon } from '@phosphor-icons/react/dist/csr/Signpost'
import { SirenIcon } from '@phosphor-icons/react/dist/csr/Siren'
import { SparkleIcon } from '@phosphor-icons/react/dist/csr/Sparkle'
import { SquaresFourIcon } from '@phosphor-icons/react/dist/csr/SquaresFour'
import { SunHorizonIcon } from '@phosphor-icons/react/dist/csr/SunHorizon'
import { TargetIcon } from '@phosphor-icons/react/dist/csr/Target'
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray'
import { TreeStructureIcon } from '@phosphor-icons/react/dist/csr/TreeStructure'
import { UserCheckIcon } from '@phosphor-icons/react/dist/csr/UserCheck'
import { UserMinusIcon } from '@phosphor-icons/react/dist/csr/UserMinus'
import { UserPlusIcon } from '@phosphor-icons/react/dist/csr/UserPlus'
import { UsersFourIcon } from '@phosphor-icons/react/dist/csr/UsersFour'
import { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree'
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet'
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning'

const check = 'M78 136L92 122L112 142L164 90L178 104L112 170Z'

export const workspaceGlyphs = {
  ...contentGlyphs,
  home: { icon: HouseIcon, accent: 'M104 222V166Q104 158 112 158H144Q152 158 152 166V222Z' },
  search: { icon: MagnifyingGlassIcon, accent: dot(112, 112, 56) },
  notifications: {
    icon: BellIcon,
    accent: 'M35 176H221A16 16 0 0 1 208 200H48A16 16 0 0 1 35 176Z' + dot(128, 202, 26),
  },
  saved: { icon: BookmarkSimpleIcon, accent: 'M56 48Q56 32 72 32H184Q200 32 200 48V76H56Z' },
  inbox: {
    icon: TrayIcon,
    accent: 'M32 164H76L103 190H153L180 164H224V208Q224 224 208 224H48Q32 224 32 208Z',
  },
  calendar: {
    icon: CalendarDotsIcon,
    accent: dot(128, 132, 13) + dot(172, 132, 13) + dot(84, 172, 13) + dot(128, 172, 13) + dot(172, 172, 13),
  },
  tasks: { icon: CheckSquareIcon, accent: check },
  documents: { icon: FilesIcon, accent: 'M136 56L184 104H146Q136 104 136 94Z' },
  link: { icon: LinkSimpleIcon, accent: 'M98 146L146 98A8 8 0 0 1 158 110L110 158A8 8 0 0 1 98 146Z' },
  knowledge: { icon: GraphIcon, accent: dot(128, 128, 36) },
  explorer: { icon: ListBulletsIcon, accent: dot(68, 80, 14) + dot(68, 128, 14) + dot(68, 176, 14) },
  ontology: { icon: ShapesIcon, accent: dot(156, 76, 50) },
  quality: {
    icon: PulseIcon,
    accent: 'M48 119H67L104 54L153 164L178 119H208V137H189L152 202L103 92L78 137H48Z',
  },
  blogs: { icon: NewspaperIcon, accent: 'M88 104H184V120H88ZM88 136H184V152H88Z' },
  integrations: { icon: PuzzlePieceIcon, accent: 'M100 56V52a36 36 0 0 1 72 0V56Z' },
  team: { icon: UsersThreeIcon, accent: dot(128, 144, 48) },
  unscheduled: {
    icon: CalendarXIcon,
    accent: 'M96 132L108 120L128 140L148 120L160 132L140 152L160 172L148 184L128 164L108 184L96 172L116 152Z',
  },
  away: { icon: SunHorizonIcon, accent: 'M56 150A72 72 0 0 1 200 150Z' },
  overview: { icon: LayoutIcon, accent: 'M40 56H216V96H40Z' },
  conversation: { icon: ChatsIcon, accent: 'M88 152H168Q184 152 184 136V96H216V207L189 184H88Z' },
  growth: { icon: PlantIcon, accent: 'M16 88Q92 86 96 140L74 118L61 131L94 164Q16 188 16 88Z' },
  access: { icon: KeyIcon, accent: dot(180, 76, 22) },
  hiring: { icon: IdentificationBadgeIcon, accent: dot(128, 136, 40) },
  onboarding: { icon: UserPlusIcon, accent: 'M216 106H232V128H254V144H232V166H216V144H194V128H216Z' },
  offboarding: { icon: UserMinusIcon, accent: 'M194 128H254V144H194Z' },
  delegation: { icon: UserCheckIcon, accent: 'M192 142L204 130L216 142L244 114L254 128L216 166Z' },
  teamInsights: {
    icon: ChartLineUpIcon,
    accent: 'M64 148L104 108L128 132L184 76L196 88L128 156L104 132L64 172Z',
  },
  projects: { icon: PackageIcon, accent: 'M136 134L168 116V152H184V108L216 90V176L136 220Z' },
  roadmap: { icon: MapTrifoldIcon, accent: 'M96 34L160 66V222L96 190Z' },
  capacity: { icon: GaugeIcon, accent: 'M90 192L161 92Q168 83 175 96L110 192Z' },
  risks: { icon: WarningIcon, accent: 'M118 98H138V150H118Z' + dot(128, 180, 13) },
  services: { icon: HardDrivesIcon, accent: dot(180, 80, 16) + dot(180, 176, 16) },
  deployments: { icon: RocketIcon, accent: dot(128, 100, 24) + 'M106 218H150L128 242Z' },
  incidents: {
    icon: SirenIcon,
    accent: 'M26 176Q26 162 40 162H216Q230 162 230 176V200Q230 214 216 214H40Q26 214 26 200Z',
  },
  infrastructure: {
    icon: TreeStructureIcon,
    accent: 'M10 112Q10 98 24 98H56Q70 98 70 112V144Q70 158 56 158H24Q10 158 10 144Z',
  },
  factory: { icon: FactoryIcon, accent: 'M162 120L175 32H193L207 128H172Z' },
  stakeholders: { icon: UsersFourIcon, accent: dot(80, 168, 40) + dot(176, 168, 40) },
  decisions: { icon: SignpostIcon, accent: 'M120 32H136V64H120ZM120 160H136V224H120Z' },
  commitments: {
    icon: HandshakeIcon,
    accent: 'M102 122L146 80H180L206 134L200 142L160 112Q132 141 102 122Z',
  },
  strategy: {
    icon: SquaresFourIcon,
    accent: 'M136 56Q136 40 152 40H200Q216 40 216 56V104Q216 120 200 120H152Q136 120 136 104Z',
  },
  objectives: { icon: TargetIcon, accent: dot(128, 128, 38) },
  initiatives: { icon: CompassIcon, accent: 'M76 180L108 108L180 76L148 148Z' },
  budget: { icon: WalletIcon, accent: 'M232 108H178a24 24 0 0 0 0 48H232Z' },
  insights: { icon: ChartPieSliceIcon, accent: 'M102 32A102 102 0 0 0 29 152L102 110Z' },
  metrics: { icon: ChartBarIcon, accent: 'M160 200V40Q160 32 168 32H208Q216 32 216 40V200Z' },
  health: {
    icon: HeartbeatIcon,
    accent: 'M23 126H66L88 92L120 140L130 126H168V146H141L120 178L88 130L78 146H31Z',
  },
  reports: { icon: NotebookIcon, accent: 'M48 48H80V208H48Z' },
  'pull-requests': { icon: GitPullRequestIcon, accent: dot(200, 192, 32) },
  'waiting-on': { icon: HourglassMediumIcon, accent: 'M72 216L128 176L184 216Z' },
  impact: {
    icon: BookOpenIcon,
    accent: 'M136 80Q136 48 168 48H232Q240 48 240 56V200Q240 208 232 208H160Q144 208 136 220Z',
  },
  completed: { icon: CheckCircleIcon, accent: check },
  reviews: { icon: ChatCircleDotsIcon, accent: dot(84, 128, 14) + dot(128, 128, 14) + dot(172, 128, 14) },
  briefing: { icon: SparkleIcon, accent: 'M168 12H184V32H204V48H184V68H168V48H148V32H168Z' },
  resume: { icon: ClockCounterClockwiseIcon, accent: 'M120 74H136V124L176 148L166 162L120 134Z' },
  overdue: { icon: AlarmIcon, accent: 'M120 74H136V128H190V144H120Z' },
  time: { icon: ClockIcon, accent: 'M120 66H136V120H190V136H120Z' },
} satisfies Record<string, TwoToneGlyph>

export const recordGlyphs = {
  project: workspaceGlyphs.projects,
  // The checked square identifies My tasks. An individual task may still be open.
  issue: contentGlyphs.task,
  document: workspaceGlyphs.documents,
  link: workspaceGlyphs.link,
  person: workspaceGlyphs.team,
  position: workspaceGlyphs.hiring,
  candidate: workspaceGlyphs.hiring,
  meeting: workspaceGlyphs.calendar,
  growth: workspaceGlyphs.teamInsights,
  delegation: workspaceGlyphs.delegation,
  risk: workspaceGlyphs.risks,
  stakeholder: workspaceGlyphs.stakeholders,
  decision: workspaceGlyphs.decisions,
  commitment: workspaceGlyphs.commitments,
  objective: workspaceGlyphs.objectives,
  strategy: workspaceGlyphs.initiatives,
  budget: workspaceGlyphs.budget,
  metric: workspaceGlyphs.metrics,
  pulse: workspaceGlyphs.health,
  report: workspaceGlyphs.reports,
  service: workspaceGlyphs.services,
  deployment: workspaceGlyphs.deployments,
  incident: workspaceGlyphs.incidents,
} satisfies Record<Kind, TwoToneGlyph>

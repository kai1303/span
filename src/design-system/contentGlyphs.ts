import type { TwoToneGlyph } from './TwoToneIcon'
import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise'
import { BugIcon } from '@phosphor-icons/react/dist/csr/Bug'
import { CalendarCheckIcon } from '@phosphor-icons/react/dist/csr/CalendarCheck'
import { ClipboardTextIcon } from '@phosphor-icons/react/dist/csr/ClipboardText'
import { CloudIcon } from '@phosphor-icons/react/dist/csr/Cloud'
import { CodeBlockIcon } from '@phosphor-icons/react/dist/csr/CodeBlock'
import { DatabaseIcon } from '@phosphor-icons/react/dist/csr/Database'
import { EnvelopeSimpleIcon } from '@phosphor-icons/react/dist/csr/EnvelopeSimple'
import { EnvelopeSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/EnvelopeSimpleOpen'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { FlagIcon } from '@phosphor-icons/react/dist/csr/Flag'
import { FolderSimpleIcon } from '@phosphor-icons/react/dist/csr/FolderSimple'
import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel'
import { GitCommitIcon } from '@phosphor-icons/react/dist/csr/GitCommit'
import { GitMergeIcon } from '@phosphor-icons/react/dist/csr/GitMerge'
import { GlobeIcon } from '@phosphor-icons/react/dist/csr/Globe'
import { KanbanIcon } from '@phosphor-icons/react/dist/csr/Kanban'
import { LaptopIcon } from '@phosphor-icons/react/dist/csr/Laptop'
import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple'
import { MapPinIcon } from '@phosphor-icons/react/dist/csr/MapPin'
import { PhoneIcon } from '@phosphor-icons/react/dist/csr/Phone'
import { QuotesIcon } from '@phosphor-icons/react/dist/csr/Quotes'
import { RobotIcon } from '@phosphor-icons/react/dist/csr/Robot'
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/csr/ShieldCheck'
import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut'
import { StackIcon } from '@phosphor-icons/react/dist/csr/Stack'
import { StarIcon } from '@phosphor-icons/react/dist/csr/Star'
import { TagIcon } from '@phosphor-icons/react/dist/csr/Tag'
import { UserFocusIcon } from '@phosphor-icons/react/dist/csr/UserFocus'
import { UserIcon } from '@phosphor-icons/react/dist/csr/User'
import { VideoCameraIcon } from '@phosphor-icons/react/dist/csr/VideoCamera'
import { WrenchIcon } from '@phosphor-icons/react/dist/csr/Wrench'

export function dot(x: number, y: number, radius: number) {
  const arc = `a${radius} ${radius} 0 1 0`
  return `M${x - radius} ${y}${arc} ${2 * radius} 0${arc} ${-2 * radius} 0Z`
}

export const contentGlyphs = {
  status: { icon: CircleIcon, accent: dot(128, 128, 46) },
  person: { icon: UserIcon, accent: dot(128, 96, 60) },
  agent: { icon: RobotIcon, accent: dot(84, 108, 16) + dot(172, 108, 16) },
  code: { icon: CodeBlockIcon, accent: 'M56 136H152Q168 136 168 120V56H200V200H56Z' },
  task: { icon: ClipboardTextIcon, accent: 'M96 64A32 32 0 0 1 160 64Z' },
  tag: { icon: TagIcon, accent: dot(84, 84, 20) },
  flag: { icon: FlagIcon, accent: 'M144 54Q192 78 230 52V178Q192 214 144 188Z' },
  mail: { icon: EnvelopeSimpleIcon, accent: 'M40 192V74L128 154L216 74V192Z' },
  folder: { icon: FolderSimpleIcon, accent: 'M24 96H232V201Q232 216 217 216H40Q24 216 24 200Z' },
  database: { icon: DatabaseIcon, accent: 'M48 80A80 40 0 1 0 208 80A80 40 0 1 0 48 80Z' },
  cloud: { icon: CloudIcon, accent: dot(160, 128, 54) },
  security: { icon: ShieldCheckIcon, accent: 'M82 136L94 124L112 142L162 92L176 106L112 170Z' },
  video: { icon: VideoCameraIcon, accent: 'M208 102L244 78V178L208 154Z' },
  location: { icon: MapPinIcon, accent: dot(128, 104, 32) },
  lock: { icon: LockSimpleIcon, accent: dot(128, 142, 21) + 'M118 154H138V190H118Z' },
  recognition: { icon: StarIcon, accent: 'M128 28L158 96L228 101L174 148L187 215L128 180Z' },
  phone: { icon: PhoneIcon, accent: 'M143 161L166 142L218 165Q224 176 208 192Z' },
  file: { icon: FileTextIcon, accent: 'M152 40L200 88H152ZM88 156H168V176H88ZM88 124H168V144H88Z' },
  commit: { icon: GitCommitIcon, accent: dot(128, 128, 30) },
  merge: { icon: GitMergeIcon, accent: dot(208, 144, 32) },
  fix: { icon: WrenchIcon, accent: dot(56, 200, 22) },
  production: { icon: GlobeIcon, accent: 'M40 104H80V152H40ZM176 104H216V152H176Z' },
  development: { icon: LaptopIcon, accent: 'M32 184H224V200H32Z' },
  bug: { icon: BugIcon, accent: 'M120 136H136V216H120Z' },
  recurring: { icon: ArrowsClockwiseIcon, accent: 'M166 96L216 46V96Z' },
  layers: { icon: StackIcon, accent: 'M40 80L128 29L216 80L128 131Z' },
  quote: { icon: QuotesIcon, accent: 'M140 72Q140 56 156 56H216Q232 56 232 72V152H156Q140 152 140 136Z' },
  filter: { icon: FunnelIcon, accent: 'M96 136H160V196L96 230Z' },
  scheduled: { icon: CalendarCheckIcon, accent: 'M82 154L94 142L116 164L158 122L171 135L116 190Z' },
  candidate: { icon: UserFocusIcon, accent: dot(128, 112, 38) },
  withdrawn: { icon: SignOutIcon, accent: 'M176 88L224 128L176 168Z' },
  declined: { icon: EnvelopeSimpleOpenIcon, accent: 'M40 200V112L106 160H150L216 112V200Z' },
  board: {
    icon: KanbanIcon,
    accent: 'M104 56Q104 48 112 48H152Q160 48 160 56V152Q160 160 152 160H112Q104 160 104 152Z',
  },
} satisfies Record<string, TwoToneGlyph>

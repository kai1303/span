import { TwoToneIcon } from './TwoToneIcon'
import { recordGlyphs } from './workspaceGlyphs'
import { useState, lazy, Suspense } from 'react'
import { HsvColorPicker, HexColorInput, type HsvColor } from 'react-colorful'
import { colord } from 'colord'
import {
  Box,
  Heart,
  Smile,
  Frown,
  Skull,
  Bot,
  ThumbsUp,
  ThumbsDown,
  Ear,
  Crown,
  Activity,
  HeartPulse,
  Feather,
  ChartNoAxesCombined,
  Settings,
  Umbrella,
  Plane,
  Leaf,
  Palette,
  Coffee,
  Pizza,
  Cake,
  Gift,
  Volleyball,
  Globe,
  Cloud,
  Sun,
  Moon,
  Rocket,
  Ship,
  Anchor,
  Zap,
  Flame,
  Code,
  Terminal,
  Braces,
  GitBranch,
  Database,
  Cpu,
  Lock,
  Shield,
  Layers,
  LayoutGrid,
  Laptop,
  Monitor,
  Tablet,
  Smartphone,
  Camera,
  Image,
  Video,
  Pen,
  Pencil,
  PenTool,
  Brush,
  FileText,
  Folder,
  Inbox,
  Mail,
  MapPin,
  Flag,
  Compass,
  Map,
  Briefcase,
  Megaphone,
  Calendar,
  Clock,
  Hourglass,
  AlarmClock,
  Book,
  Library,
  GraduationCap,
  Headphones,
  Music,
  Users,
  Star,
  Target,
  Atom,
  Beaker,
  Bug,
  Boxes,
  Diamond,
  Circle,
  Square,
  Triangle,
  Gem,
  Globe2,
  ShoppingBag,
  ChartPie,
  Wrench,
  Hammer,
  Key,
  Search,
  Eye,
  Bell,
  PaintRoller,
  Lightbulb,
  Sparkles,
  Gamepad,
  Telescope,
  type LucideIcon,
} from 'lucide-react'
import { LoadingIndicator, Button, Input, Popover, Switcher, Tooltip } from './primitives'
import type { RecordItem } from '../workspace'
import './project-icon.css'

const icons: Record<string, LucideIcon> = {
  Box,
  Smile,
  Heart,
  Frown,
  Skull,
  Bot,
  ThumbsUp,
  ThumbsDown,
  Ear,
  Crown,
  Activity,
  HeartPulse,
  Feather,
  ChartNoAxesCombined,
  Settings,
  Umbrella,
  Plane,
  Leaf,
  Palette,
  Coffee,
  Pizza,
  Cake,
  Gift,
  Volleyball,
  Globe,
  Cloud,
  Sun,
  Moon,
  Rocket,
  Ship,
  Anchor,
  Zap,
  Flame,
  Code,
  Terminal,
  Braces,
  GitBranch,
  Database,
  Cpu,
  Lock,
  Shield,
  Layers,
  LayoutGrid,
  Laptop,
  Monitor,
  Tablet,
  Smartphone,
  Camera,
  Image,
  Video,
  Pen,
  Pencil,
  PenTool,
  Brush,
  FileText,
  Folder,
  Inbox,
  Mail,
  MapPin,
  Flag,
  Compass,
  Map,
  Briefcase,
  Megaphone,
  Calendar,
  Clock,
  Hourglass,
  AlarmClock,
  Book,
  Library,
  GraduationCap,
  Headphones,
  Music,
  Users,
  Star,
  Target,
  Atom,
  Beaker,
  Bug,
  Boxes,
  Diamond,
  Circle,
  Square,
  Triangle,
  Gem,
  Globe2,
  ShoppingBag,
  ChartPie,
  Wrench,
  Hammer,
  Key,
  Search,
  Eye,
  Bell,
  PaintRoller,
  Lightbulb,
  Sparkles,
  Gamepad,
  Telescope,
}
type IconFields = Pick<RecordItem, 'projectIcon' | 'projectColor'>
const defaultColor = '#8586ed'
export function ProjectIcon({ item }: { item: IconFields }) {
  if (!item.projectIcon && !item.projectColor) return <TwoToneIcon {...recordGlyphs.project} size={16} />
  const name = item.projectIcon || 'Box'
  const Icon = Object.hasOwn(icons, name) ? icons[name] : Box
  return (
    <span className="pc-symbol" aria-hidden style={{ color: item.projectColor || defaultColor }}>
      {name.startsWith('emoji-') ? name.slice(6) : <Icon />}
    </span>
  )
}
export const EmojiList = lazy(async () => {
  const { default: url } = await import('emojibase-data/en/compact.json?url')
  const emojis: typeof import('emojibase-data/en/compact.json').default = await fetch(url)
    .then((res) => res.json())
    .catch(() => [])
  if (!emojis.length) return { default: () => <small>Could not load emojis. Reload to try again.</small> }
  return {
    default: ({ q, select }: { q: string; select: (v: string) => void }) => (
      <>
        {emojis
          .filter((x) => x.group != null && x.label.toLowerCase().includes(q))
          .map((x) => (
            <Button key={x.hexcode} aria-label={x.label} onClick={() => select('emoji-' + x.unicode)}>
              {x.unicode}
            </Button>
          ))}
      </>
    ),
  }
})
function Spectrum({ color, change }: { color: string; change: (hex: string) => void }) {
  const [hsv, set] = useState<HsvColor>(() => colord(color).toHsv())
  const update = (value: HsvColor) => {
    set(value)
    change(colord(value).toHex())
  }
  return (
    <div className="pc-spectrum">
      <div className="line">
        <i style={{ background: color }} /> HEX
        <HexColorInput
          prefixed
          color={color}
          onChange={(hex) => update(colord(hex).toHsv())}
          aria-label="Hex color"
        />
        <Input
          className="end"
          type="color"
          aria-label="Pick color"
          value={color}
          onChange={(e) => update(colord(e.target.value).toHsv())}
        />
      </div>
      <div className="pc-hsv">
        <HsvColorPicker color={hsv} onChange={update} />
        <Input
          type="range"
          aria-label="Hue"
          min={0}
          max={360}
          value={hsv.h}
          onChange={(e) => update({ ...hsv, h: e.target.valueAsNumber })}
        />
      </div>
    </div>
  )
}
export function ProjectIconPicker({
  item,
  update,
}: {
  item: IconFields
  update: (patch: IconFields) => void
}) {
  const [emoji, toggle] = useState(false)
  const [query, search] = useState('')
  const color = item.projectColor || defaultColor
  const q = query.trim().toLowerCase()
  const change = (hex: string) => update({ projectColor: hex })
  return (
    <Popover
      label="Choose icon"
      className="pc-icon"
      surface="pc-icon-picker"
      trigger={<ProjectIcon item={item} />}
    >
      {(close) => {
        const select = (name: string) => {
          update({ projectIcon: name })
          search('')
          close()
        }
        return (
          <>
            <Switcher
              label="Icon type"
              className="pc-tabs"
              options={['Icons', 'Emojis']}
              value={emoji ? 'Emojis' : 'Icons'}
              onChange={(tab) => {
                toggle(tab === 'Emojis')
                search('')
              }}
              onReselect={() => search('')}
            />
            {!emoji && <Spectrum color={color} change={change} />}
            <Input
              variant="plain"
              autoComplete="off"
              data-initial
              aria-label={emoji ? 'Search emojis' : 'Search icons'}
              placeholder={emoji ? 'Search emojis…' : 'Search icons…'}
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.nextElementSibling?.querySelector('button')?.click()
                }
              }}
            />
            <div key={q} className="pc-grid" style={{ color }}>
              {emoji ? (
                <Suspense fallback={<LoadingIndicator block label="Loading emojis" />}>
                  <EmojiList q={q} select={select} />
                </Suspense>
              ) : (
                Object.entries(icons)
                  .filter(([key]) => key.toLowerCase().includes(q))
                  .map(([key, Icon]) => (
                    <Tooltip key={key} aria-label={key} hint={key} onClick={() => select(key)}>
                      <Icon />
                    </Tooltip>
                  ))
              )}
            </div>
          </>
        )
      }}
    </Popover>
  )
}

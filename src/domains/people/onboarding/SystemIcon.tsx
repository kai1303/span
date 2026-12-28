import {
  AppWindow,
  BookOpen,
  Cloud,
  Database,
  KeyRound,
  ListChecks,
  Mail,
  MessagesSquare,
  ShieldCheck,
} from 'lucide-react'
import { integrationIcons } from '../../workspace/integrationIcons'

const categories = [
  [/\b(mail|email|outlook)\b/, Mail],
  [/\b(issue|issues|tickets?|tracker|asana|trello)\b/, ListChecks],
  [/\b(wiki|docs|knowledge base)\b/, BookOpen],
  [/\b(aws|cloud|azure|gcp)\b/, Cloud],
  [/\b(sql|database|postgres|mysql)\b/, Database],
  [/\b(vpn|firewall|security)\b/, ShieldCheck],
  [/\b(sso|credentials|passwords?|vault|okta)\b/, KeyRound],
  [/\b(chat|teams|discord)\b/, MessagesSquare],
] as const

export function SystemIcon({ title }: { title: string }) {
  const name = title.trim().toLowerCase()
  const key = name.replace(/[\s-]/g, '')
  const service = (Object.keys(integrationIcons) as (keyof typeof integrationIcons)[]).find(
    (id) => key === id || name.startsWith(id + ' '),
  )
  const Icon = categories.find(([pattern]) => pattern.test(name))?.[1] ?? AppWindow
  return (
    <span className="ob-system-icon" aria-hidden="true">
      {service ? <img src={integrationIcons[service]} alt="" data-app={service} /> : <Icon />}
    </span>
  )
}

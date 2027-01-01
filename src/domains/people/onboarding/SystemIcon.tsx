import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { integrationIcons } from '../../workspace/integrationIcons'

const categories = [
  [/\b(mail|email|outlook)\b/, workspaceGlyphs.mail],
  [/\b(issue|issues|tickets?|tracker|asana|trello)\b/, workspaceGlyphs.tasks],
  [/\b(wiki|docs|knowledge base)\b/, workspaceGlyphs.impact],
  [/\b(aws|cloud|azure|gcp)\b/, workspaceGlyphs.cloud],
  [/\b(sql|database|postgres|mysql)\b/, workspaceGlyphs.database],
  [/\b(vpn|firewall|security)\b/, workspaceGlyphs.security],
  [/\b(sso|credentials|passwords?|vault|okta)\b/, workspaceGlyphs.access],
  [/\b(chat|teams|discord)\b/, workspaceGlyphs.conversation],
] as const

export function SystemIcon({ title }: { title: string }) {
  const name = title.trim().toLowerCase()
  const key = name.replace(/[\s-]/g, '')
  const service = (Object.keys(integrationIcons) as (keyof typeof integrationIcons)[]).find(
    (id) => key === id || name.startsWith(id + ' '),
  )
  const glyph = categories.find(([pattern]) => pattern.test(name))?.[1] ?? workspaceGlyphs.overview
  return (
    <span className="ob-system-icon" aria-hidden="true">
      {service ? (
        <img src={integrationIcons[service]} alt="" data-app={service} />
      ) : (
        <TwoToneIcon {...glyph} size="auto" />
      )}
    </span>
  )
}

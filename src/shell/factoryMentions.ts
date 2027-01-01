import { FolderGit2 } from 'lucide-react'
import type { AgentContext } from '../design-system/corner/agent.ts'
import { recordGlyphs } from '../design-system/workspaceGlyphs.ts'
import { checkoutChoices } from '../domains/factory/intake.ts'
import { shortName, type Board } from '../domains/factory/model.ts'
import { identifier } from '../editor/identifier.ts'
import type { AgentSource } from './agentContext.ts'
import { mentionable } from './agentEntities.ts'
import { routeFor } from './navigation.ts'

export function factoryMentions(source: AgentSource, board?: Board): AgentContext[] {
  const options: AgentContext[] = []
  for (const row of mentionable(source)) {
    if (row.kind !== 'issue' || ['Completed', 'Canceled'].includes(row.status)) continue
    options.push({
      id: row.id,
      title: row.title || row.id,
      href: '#/' + routeFor(row, source.page),
      reference: 'ticket',
      detail: /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(row.id) ? identifier(row) : undefined,
      summary: row.status,
      glyph: recordGlyphs.issue,
      keywords: 'issue task ' + identifier(row),
      mentionGroup: 'Tickets',
    })
  }
  if (!board) return options
  // Use the same GitHub names and local numbers as Factory discovery. Never
  // insert an absolute checkout path into a message or saved draft.
  const { repositories, origins } = checkoutChoices(board)
  const names = repositories.map((path) => origins[path] || shortName(path) || 'Repository')
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  const positions = new Map(board.repositories.map((path, index) => [path, index + 1]))
  repositories.forEach((path, index) => {
    const name = names[index]
    const local = positions.get(path)
    const label = local && counts.get(name)! > 1 ? name + ' (local ' + local + ')' : name
    options.push({
      id: label,
      title: label,
      reference: origins[path] ? 'github' : 'repository',
      previewHref: /^[\w.-]+\/[\w.-]+$/.test(origins[path] ?? '')
        ? 'https://github.com/' + origins[path]
        : '#/integrations?view=repositories',
      summary: local ? 'Local checkout' : 'Available on GitHub',
      detail: local ? 'Local' : 'GitHub',
      icon: FolderGit2,
      keywords: local ? 'local checkout' : 'github',
      mentionGroup: 'Repositories',
    })
  })
  return options
}

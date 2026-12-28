import { createContext, useContext, type ReactNode } from 'react'
import { AgentEntityCard, EntityContext } from './AgentEntityCard'
import { Anchor, Tooltip } from '../primitives'
import { replyLink } from './replyLink'
import { locateFile } from './fileTarget'
import type { Outputs } from './outputs'

export const FileContext = createContext<
  { files: Outputs['files']; open: (index: number, line?: number) => void } | undefined
>(undefined)

export function ReplyLink({ href, children }: { href?: string; children?: ReactNode }) {
  const context = useContext(FileContext)
  const entities = useContext(EntityContext)
  const entity = href && entities?.get(href)
  const link = replyLink(href)
  if (entity && link) return <AgentEntityCard entity={entity}>{children}</AgentEntityCard>
  if (link) return <Anchor {...link}>{children}</Anchor>
  const file = context && href && locateFile(context.files, href)
  if (context && file)
    return (
      <Tooltip className="ar-file-link" hint={href} onClick={() => context.open(file.index, file.line)}>
        {children}
      </Tooltip>
    )
  return <span>{children}</span>
}

import { EntityContext } from '../replies/AgentEntityCard'
import { AgentReply } from '../replies/AgentReply'
import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { Attachments } from './AttachmentList'
import { mentionText } from './mentions'
import { TooltipLink, Anchor, Button } from '../primitives'
import { useControlMotion } from '../motion'
import type { AgentDraft, AgentMessage } from './agent'

export function AgentThread({
  messages,
  notice,
  replyActions,
  restore,
}: {
  messages: AgentMessage[]
  notice?: string
  replyActions?: (message: AgentMessage) => ReactNode
  restore: (draft: Pick<AgentDraft, 'text' | 'parts' | 'files'>) => void
}) {
  const { reveal } = useControlMotion()
  return (
    <div role="log" className="cp-log">
      {messages.map(({ text, parts, context, files, error }, i) => (
        <motion.div {...reveal} key={i}>
          <div className="cp-message">
            {messages[i].agentLabel && <small>{messages[i].agentLabel}</small>}
            {context && (
              <small>
                {context.href ? (
                  <Anchor href={context.href}>
                    {context.id} · {context.title}
                  </Anchor>
                ) : (
                  context.id
                )}
              </small>
            )}
            {!!files?.length && <Attachments files={files} />}
            {text && (
              <p>
                {parts?.map((part, index) =>
                  typeof part === 'string' ? (
                    part
                  ) : part.href ? (
                    <TooltipLink key={index} className="cp-mention" hint={part.title} href={part.href}>
                      {mentionText(part)}
                    </TooltipLink>
                  ) : (
                    <span key={index} className="cp-mention" title={part.title}>
                      {mentionText(part)}
                    </span>
                  ),
                ) ?? text}
              </p>
            )}
          </div>
          <EntityContext.Provider value={messages[i].entities}>
            {messages[i].localContent ?? (
              <AgentReply
                message={messages[i]}
                actions={replyActions?.(messages[i])}
                suggest={(text) => restore({ text, parts: undefined })}
              />
            )}
          </EntityContext.Provider>
          {error && (
            <div role="status" className="cp-error">
              {error}{' '}
              <Button variant="quiet" onClick={() => restore({ text, parts, files })}>
                Edit question
              </Button>
            </div>
          )}
        </motion.div>
      ))}
      {notice && <small>{notice}</small>}
    </div>
  )
}

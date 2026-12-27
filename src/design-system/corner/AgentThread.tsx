import { AgentReply } from '../replies/AgentReply'
import { motion } from 'motion/react'
import { Attachments } from './AttachmentList'
import { mentionText } from './mentions'
import { TooltipLink, Anchor, Button } from '../primitives'
import { useControlMotion } from '../motion'
import type { AgentDraft, AgentMessage } from './agent'

export function AgentThread({
  messages,
  notice,
  restore,
}: {
  messages: AgentMessage[]
  notice: string
  restore: (draft: Pick<AgentDraft, 'text' | 'parts' | 'files'>) => void
}) {
  const { reveal } = useControlMotion()
  return (
    <div role="log" className="cp-log">
      {messages.map(({ text, parts, context, files, error, tools }, i) => (
        <motion.div {...reveal} key={i}>
          <div className="cp-message">
            {messages[i].agentLabel && <small>{messages[i].agentLabel}</small>}
            {tools && <small>Tools enabled</small>}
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
          <AgentReply message={messages[i]} suggest={(text) => restore({ text, parts: undefined })} />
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
      <small>{notice}</small>
    </div>
  )
}

import { EntityContext } from '../replies/AgentEntityCard'
import { AgentReply } from '../replies/AgentReply'
import { CodeBlock } from '../replies/CodeBlock'
import { codeRanges } from './promptCode'
import { Fragment, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Attachments } from './AttachmentList'
import { mentionText } from './mentions'
import { ReferenceText, WorkPill } from './WorkReference'
import { TooltipLink, Anchor } from '../primitives'
import { useControlMotion } from '../motion'
import type { AgentDraft, AgentMessage, FollowUpReply, ThreadEntry } from './agent'

function promptPart(text: string, restoreReferences = false) {
  const blocks = codeRanges(text)
  if (!blocks.length) return restoreReferences ? <ReferenceText text={text} /> : text
  let pos = 0
  const content: ReactNode[] = []
  for (const block of blocks) {
    content.push(
      text.slice(pos, block.from),
      <CodeBlock key={block.from} code={block.code} language={block.language} />,
    )
    pos = block.to
  }
  return [...content, text.slice(pos)]
}
export function AgentThread({
  messages,
  intro,
  after,
  followUps,
  entries,
  sessionHeader,
  hideMessageCaptions,
  notice,
  replyActions,
  restore,
}: {
  messages: AgentMessage[]
  intro?: ReactNode
  after?: ReactNode
  followUps?: FollowUpReply[]
  entries?: ThreadEntry[]
  hideMessageCaptions?: boolean
  sessionHeader?: { title: string; href?: string; agentLabel?: string }
  notice?: string
  replyActions?: (message: AgentMessage) => ReactNode
  restore: (draft: Pick<AgentDraft, 'text' | 'parts' | 'files'>) => void
}) {
  const { reveal } = useControlMotion()
  // Async replies belong before the next user turn. Keep them out of saved
  // chat input and history so opening a thread cannot replay or duplicate one.
  const before = new Map<number, ReactNode[]>()
  const replies: ThreadEntry[] = (followUps ?? []).map((message) => ({
    id: message.id,
    at: message.at,
    content: <AgentReply message={message}>{message.footer}</AgentReply>,
  }))
  const ordered = [...replies, ...(entries ?? [])].sort((a, b) => a.at - b.at)
  let cursor = 0
  for (const message of ordered) {
    const { id, at } = message
    while (cursor < messages.length && (messages[cursor].sentAt ?? 0) <= at) cursor++
    const next = cursor
    const group = before.get(next) ?? []
    group.push(
      <motion.div key={id} {...reveal}>
        {message.content}
      </motion.div>,
    )
    before.set(next, group)
  }
  return (
    <div role="log" className="cp-log">
      {intro}
      {[
        ...messages.flatMap(
          ({ text, parts, context, files, error, quote, sources, agentLabel, answerSource }, i) => [
            ...(before.get(i) ?? []),
            <motion.div key={'message-' + i} {...reveal}>
              <div className="cp-message">
                {!hideMessageCaptions && (
                  <>
                    {agentLabel && (answerSource ?? agentLabel) !== sessionHeader?.agentLabel && (
                      <small>{answerSource ?? agentLabel}</small>
                    )}
                    {messages[i].skill && (
                      <small className="cp-used-skill">Skill · {messages[i].skill.name}</small>
                    )}
                    {context &&
                      (context.title !== sessionHeader?.title || context.href !== sessionHeader?.href) && (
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
                    {sources?.map((link) => (
                      <small key={link.href}>
                        <Anchor href={link.href}>
                          {link.id} · {link.title}
                        </Anchor>
                      </small>
                    ))}
                  </>
                )}
                {!!files?.length && <Attachments files={files} />}
                {(text || quote) && (
                  <div className="cp-question">
                    {quote && <span className="cp-quoted">{quote}</span>}
                    {parts?.map((part, index) =>
                      typeof part === 'string' ? (
                        <Fragment key={index}>{promptPart(part)}</Fragment>
                      ) : part.reference ? (
                        <WorkPill key={index} item={part} />
                      ) : part.href ? (
                        <TooltipLink key={index} className="cp-mention" hint={part.title} href={part.href}>
                          {mentionText(part)}
                        </TooltipLink>
                      ) : (
                        <span key={index} className="cp-mention" title={part.title}>
                          {mentionText(part)}
                        </span>
                      ),
                    ) ?? promptPart(text, true)}
                  </div>
                )}
              </div>
              <EntityContext.Provider value={messages[i].entities}>
                {messages[i].localContent ?? (
                  <AgentReply
                    message={messages[i]}
                    actions={replyActions?.(messages[i])}
                    suggest={(text) => restore({ text, parts: undefined })}
                  >
                    {messages[i].footer}
                  </AgentReply>
                )}
              </EntityContext.Provider>
              {error && (
                <div role="status" className="cp-error">
                  {error}
                </div>
              )}
            </motion.div>,
          ],
        ),
        ...(before.get(messages.length) ?? []),
      ]}
      {after}
      {notice && <small>{notice}</small>}
    </div>
  )
}

import { FileContext } from './ResultLink'
import { SessionOutputs } from './SessionOutputs'
import { useRef, useState, type ReactNode } from 'react'
import { AgentMarkdown } from './AgentMarkdown'
import { ResponseComponent, EditActions } from './ResponseComponent'
import { ToolExecution } from './ToolExecution'
import { responseBlocks, type AgentResponse as Response } from './response'
import type { DocumentEdit } from './components'

export function AgentResponse({
  response,
  streaming = false,
  newArrival = false,
  fallback,
  documentEditActions,
}: {
  response: Response
  streaming?: boolean
  newArrival?: boolean
  fallback?: string
  documentEditActions?: (edit: DocumentEdit) => ReactNode
}) {
  const [initial] = useState(() => new Set(response.messages.map((m) => m.id)))
  const blocks = responseBlocks(response)
  const refs = useRef<Array<HTMLDetailsElement | null>>([])
  function open(index: number, line?: number) {
    const target = refs.current[index]
    if (!target) return
    target.open = true
    target.querySelector('summary')?.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest' })
    const scroll = target.querySelector<HTMLElement>('.ar-code-scroll')
    const gutter = target.querySelector('.ar-code-gutter')
    if (scroll && line && gutter)
      scroll.scrollTop = (gutter.children[line - 1] as HTMLElement | undefined)?.offsetTop ?? 0
  }
  return (
    <EditActions.Provider value={documentEditActions}>
      <FileContext.Provider value={response.outputs ? { files: response.outputs.files, open } : undefined}>
        <div className="ar-response" aria-busy={streaming}>
          {blocks.map((block) => {
            if (block.type === 'component')
              return (
                <div className="ar-markdown" key={'component' + block.component.id}>
                  <ResponseComponent component={block.component} />
                </div>
              )
            if (block.type === 'tools')
              return (
                <ToolExecution key={'tool' + block.tools[0].id} tools={block.tools} streaming={streaming} />
              )
            const message = block.message
            return (
              <AgentMarkdown
                key={'message' + message.id}
                text={message.text}
                streaming={streaming && message.status === 'streaming'}
                newArrival={newArrival || !initial.has(message.id)}
              />
            )
          })}
          {fallback && !response.messages.some((m) => m.phase !== 'commentary') && (
            <AgentMarkdown text={fallback} streaming={streaming} newArrival={newArrival} />
          )}
          {response.outputs && <SessionOutputs outputs={response.outputs} fileRefs={refs} />}
        </div>
      </FileContext.Provider>
    </EditActions.Provider>
  )
}

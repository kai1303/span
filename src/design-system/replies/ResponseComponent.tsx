import { ReferencedEntities } from './AgentEntityCard'
import { ReplyLink } from './ResultLink'
import { type ReactNode, createContext, useContext } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AgentCarousel } from './AgentCarousel'
import { AgentDataTable } from './AgentDataTable'
import { AgentChart } from './LazyChart'
import { CopyButton, MessageBlockAlert } from './CodeBlock'
import type { AgentComponent, DocumentEdit } from './components'
import './results.css'

export const EditActions = createContext<((edit: DocumentEdit) => ReactNode) | undefined>(undefined)

function Body({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      disallowedElements={['img', 'input']}
      components={{ a: ReplyLink }}
      unwrapDisallowed
    >
      {text}
    </Markdown>
  )
}

export function ResponseComponent({ component: c }: { component: AgentComponent }) {
  const editActions = useContext(EditActions)
  switch (c.type) {
    case 'entity':
      return <ReferencedEntities hrefs={[c.href]} />
    case 'entities':
      return <ReferencedEntities hrefs={c.hrefs} />
    case 'client_defined_widget':
      return <AgentChart source={c} />
    case 'data_table':
      return <AgentDataTable key={JSON.stringify(c.columns)} block={c} />
    case 'carousel':
      return <AgentCarousel {...c} />
    case 'alert':
      return (
        <MessageBlockAlert level={c.level}>
          <strong>{c.title}</strong>
          {c.body && <Body text={c.body} />}
        </MessageBlockAlert>
      )
    case 'card':
      return (
        <article className="ar-result">
          <h4>{c.title}</h4>
          <Body text={c.body} />
        </article>
      )
    case 'table':
      return (
        <div>
          <h4>{c.title}</h4>
          <div className="ar-table-scroll" role="region" tabIndex={0} aria-label={c.title}>
            <table>
              <thead>
                <tr>
                  {c.columns.map((col, i) => (
                    <th scope="col" key={i}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )
    case 'document_edit':
      return (
        <article className="ar-result ar-edit" aria-label={c.title}>
          <h4>{c.title}</h4>
          <dl>
            <dt>Selected passage</dt>
            <dd>{c.original}</dd>
            <dt>Proposed replacement</dt>
            <dd>{c.replacement}</dd>
          </dl>
          <div className="line">
            <CopyButton label="Copy replacement" text={c.replacement} />
            {editActions?.(c)}
          </div>
        </article>
      )
  }
}

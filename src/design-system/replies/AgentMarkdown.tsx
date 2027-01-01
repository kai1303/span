import { createContext, isValidElement, memo, useContext, type ReactNode } from 'react'
import { StreamedWords } from './streamed-words'
import { fadeStreamedWords, useStreamingText } from './streaming-text'
import Markdown, { type Components } from 'react-markdown'
import type { Element } from 'hast'
import remarkGfm from 'remark-gfm'
import { ReplyLink } from './ResultLink'
import { markAgentQuotes } from './quotes'
import { CodeBlock, MessageBlockAlert } from './CodeBlock'
import { AgentCarousel } from './AgentCarousel'
import { MermaidDiagram } from './MermaidDiagram'
import './markdown.css'
import './blocks.css'
import { AgentChart, ChartLoading } from './LazyChart'
import { fencedComponent } from './components'
import { ResponseComponent } from './ResponseComponent'

const MarkdownSource = createContext({ text: '', partial: false })

// CommonMark also produces a code block for an open fence at the end of a stream.
function completeFence(text: string, node?: Element) {
  const start = node?.position?.start.offset
  const end = node?.position?.end.offset
  if (start === undefined || end === undefined) return false
  const block = text.slice(start, end)
  const opening = /^(`{3,}|~{3,})/.exec(block)?.[1]
  const closing = /\n[ \t>]*(`{3,}|~{3,})[ \t]*$/.exec(block)?.[1]
  return !!opening && !!closing && closing.startsWith(opening)
}

const markdownComponents: Components = {
  blockquote: ({ node, children }) => {
    const carousel = node?.data?.spaceCarousel
    if (carousel) return <AgentCarousel title={carousel.title} cards={carousel.cards} />
    const level = node?.properties.dataSpaceAlert
    return level === 'warning' || level === 'error' ? (
      <MessageBlockAlert level={level}>{children}</MessageBlockAlert>
    ) : (
      <blockquote>{children}</blockquote>
    )
  },
  span: ({ children, node }) =>
    typeof node?.properties.dataFadeFrom === 'number' && typeof children === 'string' ? (
      <StreamedWords text={children} from={node.properties.dataFadeFrom} />
    ) : (
      <span>{children}</span>
    ),
  a: ReplyLink,
  input: ({ checked }) => <span aria-label={checked ? 'Done' : 'Open'}>{checked ? '☑' : '☐'}</span>,
  img: ({ alt }) => <span>{alt}</span>,
  pre: function AgentCode({ children, node }) {
    const source = useContext(MarkdownSource)
    if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return <pre>{children}</pre>
    const language = children.props.className?.match(/language-([\w+-]+)/)?.[1] ?? 'text'
    const code = String(children.props.children ?? '').replace(/\n$/, '')
    if (language.toLowerCase() === 'agent-component') {
      if (completeFence(source.text, node)) {
        const component = fencedComponent(code)
        if (component) return <ResponseComponent component={component} />
      } else if (source.partial) return <div role="status">Preparing result…</div>
    }
    if (language === 'diff' || language === 'patch') {
      const path = code.match(/^\+\+\+ (?:b\/)?([^\n\t]+)/m)?.[1] ?? 'changes.patch'
      return <CodeBlock code={code} language={language} patch={{ path }} />
    }
    if (children.props.className?.toLowerCase() === 'language-recharts-json') {
      if (completeFence(source.text, node)) return <AgentChart source={code} />
      if (source.partial) return <ChartLoading />
    }
    if (children.props.className?.toLowerCase() === 'language-mermaid') {
      if (completeFence(source.text, node)) return <MermaidDiagram code={code} />
      return <div role="status">{source.partial ? 'Drawing diagram…' : 'Couldn’t display this diagram.'}</div>
    }
    return <CodeBlock code={code} language={language} />
  },
  table: ({ children }) => (
    <div className="ar-table-scroll" tabIndex={0} role="region" aria-label="Response table">
      <table>{children}</table>
    </div>
  ),
}

export const AgentMarkdown = memo(function AgentMarkdown({
  text,
  streaming = false,
  newArrival = false,
}: {
  text: string
  streaming?: boolean
  newArrival?: boolean
}) {
  const visible = useStreamingText(text, streaming, newArrival)
  const from = visible.fadeFrom
  // Bound concurrent word animations even when a provider sends a whole page in one snapshot.
  const tailFrom = Math.max(from ?? 0, visible.text.length - 512)
  return (
    <div className="ar-markdown">
      <MarkdownSource.Provider value={{ text: visible.text, partial: streaming || visible.text !== text }}>
        <Markdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={
            from === undefined ? [markAgentQuotes] : [markAgentQuotes, [fadeStreamedWords, from, tailFrom]]
          }
          skipHtml
          components={markdownComponents}
        >
          {visible.text}
        </Markdown>
      </MarkdownSource.Provider>
    </div>
  )
})

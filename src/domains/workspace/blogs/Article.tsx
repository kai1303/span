import {
  createElement,
  memo,
  useMemo,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type ReactNode,
  type Ref,
} from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowUpRight, ZoomIn } from 'lucide-react'
import {
  LoadingIndicator,
  Anchor,
  Button,
  DataTable,
  Modal,
  Notice,
  ProgressBar,
  EmptyState,
} from '../../../design-system/primitives'
import { CodeBlock } from '../../../design-system/replies/code/SourceBlock'
import { readerRequest } from './useLibrary'
import { useReadingView } from '../../../readingView'
import { articleSnapshot, firstVisibleParagraph, type ArticleNode as Node } from './articleContext'
import { useArticleContents } from './ArticleContents'
import { TopicLabels } from './TopicLabels'
import { PublisherLogo } from './PublisherLogo'
import { codeLanguage, type Post, type defaults } from './model'

const tags = new Set([
  'p',
  'h2',
  'h3',
  'h4',
  'h5',
  'strong',
  'b',
  'i',
  'em',
  'sub',
  'sup',
  'code',
  'ul',
  'ol',
  'li',
  'blockquote',
  'figure',
  'figcaption',
  'th',
  'td',
  'tr',
  'thead',
  'tbody',
  'br',
  'hr',
  'div',
])
function content(nodes: Node[], expand: (src: string) => void): ReactNode {
  return nodes.map((node, i) => {
    if (typeof node === 'string') return node
    const { tag, href, src } = node
    if (tag === 'pre')
      return (
        <CodeBlock key={i} code={node.code ?? ''} language={codeLanguage(node.code ?? '', node.language)} />
      )
    if (tag === 'img' && src?.startsWith('https://'))
      return (
        <Button
          key={i}
          className="blog-image"
          aria-label={'Expand ' + (node.alt || 'image')}
          onClick={(event) => {
            event.preventDefault()
            expand(src)
          }}
        >
          <img
            alt={node.alt || 'Article illustration'}
            src={src}
            referrerPolicy="no-referrer"
            loading="lazy"
          />
          <ZoomIn />
        </Button>
      )
    const parts = node.children ? content(node.children, expand) : undefined
    if (tag === 'a' && href?.startsWith('https://'))
      return (
        <Anchor key={i} target="_blank" rel="noopener noreferrer" href={href}>
          {parts}
        </Anchor>
      )
    if (tag === 'table')
      return (
        <div key={i} className="blog-table">
          <DataTable label="Article table" matrix columns={null}>
            {parts}
          </DataTable>
        </div>
      )
    if (tags.has(tag)) return createElement(tag, { key: i }, parts)
    return parts
  })
}

const Body = memo(function Body({ nodes }: { nodes: Node[] }) {
  const [zoom, expand] = useState('')
  return (
    <>
      {content(nodes, expand)}
      {zoom && (
        <Modal title="Article image" size="project" onClose={() => expand('')}>
          <img
            className="blog-zoom"
            alt="Expanded article illustration"
            referrerPolicy="no-referrer"
            src={zoom}
          />
        </Modal>
      )}
    </>
  )
})

export function Article({
  id,
  post,
  style,
  readingRef,
  backLink,
  actions,
  children,
}: {
  id: string
  post: Post
  style: typeof defaults
  readingRef: Ref<HTMLDivElement>
  backLink: ReactNode
  actions: ReactNode
  children: ReactNode
}) {
  const [nodes, set] = useState<Node[]>()
  const [failed, fail] = useState(false)
  const [retry, refresh] = useState(0)
  const [percent, update] = useState(0)
  const scroll = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const key = 'span.ic.blogs.position.' + id
  useLayoutEffect(() => {
    scroll.current?.focus({ preventScroll: true })
  }, [id])
  useEffect(() => {
    const controller = new AbortController()
    readerRequest<Node[]>('/articles/' + id, controller.signal)
      .then(set)
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [id, retry, post.excerpt])
  useLayoutEffect(() => {
    const root = scroll.current
    if (!nodes || !root) return
    try {
      root.scrollTop = Number(localStorage.getItem(key)) || 0
    } catch {
      /* Position is optional. */
    }
  }, [nodes, key])
  const contents = useArticleContents(scroll, nodes)
  const section = contents?.active ?? 0
  const view = useMemo(
    () =>
      nodes && {
        page: 'blogs',
        layout: 'Reader',
        article: {
          id,
          title: post.title,
          publisher: post.source,
          snapshot: (question: string) =>
            articleSnapshot(post, nodes, section, firstVisibleParagraph(scroll.current), question),
        },
      },
    [id, post, nodes, section],
  )
  useReadingView(view)
  return (
    <>
      <div className="line blog-actions">
        {backLink}
        {contents?.menu}
        {actions}
      </div>
      <ProgressBar label="Reading progress" value={percent} />
      <div className="blog-reading" ref={readingRef}>
        <div
          className="blog-scroll"
          ref={scroll}
          tabIndex={0}
          role="region"
          aria-label="Article"
          onScroll={(e) => {
            if (!nodes) return
            const el = e.currentTarget
            const fraction = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
            update(Math.round(fraction * 100))
            try {
              localStorage.setItem(key, String(el.scrollTop))
            } catch {
              /* Storage unavailable. */
            }
          }}
        >
          <div className="blog-page" style={{ maxWidth: Number(style.width) }}>
            <div className="line blog-byline">
              <PublisherLogo source={post.source} />
              <b>{post.source}</b>
              <span>·</span>
              {new Date(post.published).toLocaleDateString(undefined, { dateStyle: 'long' })}
              {post.minutes > 0 && <span>· {post.minutes} min read</span>}
            </div>
            <h1>{post.title}</h1>
            <TopicLabels post={post} />
            {failed ? (
              <Notice role="alert">
                Couldn’t load this article.
                <Button
                  variant="pill"
                  onClick={() => {
                    fail(false)
                    refresh((n) => n + 1)
                  }}
                >
                  Retry
                </Button>
              </Notice>
            ) : !nodes ? (
              <EmptyState variant="inline">
                <LoadingIndicator label="Loading article" />
              </EmptyState>
            ) : (
              <motion.div
                className="blog-prose"
                initial={reduced ? false : { opacity: 0.65 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                data-agent-quote=""
                style={{
                  fontFamily:
                    style.font === 'Serif' ? '"Source Serif 4 Variable", Georgia, serif' : 'inherit',
                  fontSize: Number(style.size),
                  lineHeight: style.spacing,
                }}
              >
                <Body nodes={nodes} />
              </motion.div>
            )}
            {post.excerpt && (
              <p className="blog-note">
                Only a preview is available here. Read the full article on {post.source}.
              </p>
            )}
            <Anchor className="pill blog-original" href={post.url} target="_blank" rel="noopener noreferrer">
              Open original <ArrowUpRight />
            </Anchor>
            {children}
          </div>
        </div>
        <div className="blog-rail">{contents?.rail}</div>
      </div>
    </>
  )
}

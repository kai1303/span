import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, Maximize2, Minimize2 } from 'lucide-react'
import { Button, EmptyState, Tooltip, TooltipLink } from '../../../design-system/primitives'
import { useViewMotion } from '../../../design-system/useViewMotion'
import { useReaderFocus } from './useReaderFocus'
import { Article } from './Article'
import { articles, readStyle, type Library } from './model'
import { neighbors, type FeedPosition } from './feed'

type Props = {
  id: string
  library: Library
  pending: boolean
  bookmark: (id: string) => void
  openArticle: (id: string) => void
}
export function BlogReader({ id, library, pending, bookmark, openArticle }: Props) {
  const { reader, focus, toggle } = useReaderFocus()
  const reduced = useReducedMotion()
  const [style] = useState(readStyle)
  const origin: FeedPosition | undefined = history.state?.blogReader
  const [order] = useState(() => origin?.order ?? articles(library, '', 'Any length', '').map(([key]) => key))
  const post = Object.hasOwn(library.posts, id) ? library.posts[id] : undefined
  const { previous, next } = neighbors(order, id)
  const readingRef = useViewMotion(order.indexOf(id))
  function back() {
    if (origin) history.back()
    else location.replace('#/blogs')
  }
  const backLink = (
    <Button variant="quiet" className="blog-back" onClick={back} aria-label="Back to articles">
      <ArrowLeft />
      Tech blogs
    </Button>
  )
  if (!post) return <EmptyState>This article isn’t in your library. {backLink}</EmptyState>
  return (
    <motion.div
      ref={reader}
      className="blog-reader"
      data-focus={focus || undefined}
      initial={reduced ? false : { opacity: 0.45, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 0.7, 0.25, 1] }}
    >
      <Article
        key={id}
        {...{ id, post, style, backLink, readingRef }}
        actions={
          <>
            <Button
              className="end"
              variant="quiet"
              aria-pressed={post.saved}
              disabled={pending}
              onClick={() => bookmark(id)}
            >
              <Bookmark fill={post.saved ? 'currentColor' : 'none'} />
              {post.saved ? 'Saved' : 'Save'}
            </Button>
            <Tooltip
              variant="quiet"
              className="blog-focus"
              hint={focus ? 'Exit focus mode' : 'Focus mode'}
              aria-label={focus ? 'Exit focus mode' : 'Focus mode'}
              onClick={toggle}
            >
              {focus ? <Minimize2 /> : <Maximize2 />}
            </Tooltip>
            <TooltipLink
              className="quiet"
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              hint="Open original"
              aria-label="Open original"
            >
              <ArrowUpRight />
            </TooltipLink>
          </>
        }
      >
        {(previous || next) && (
          <div className="blog-next">
            {previous && (
              <Button onClick={() => openArticle(previous)}>
                <small className="line">
                  <ArrowLeft /> Previous
                </small>
                {library.posts[previous]?.title}
              </Button>
            )}
            {next && (
              <Button className="blog-next-link" onClick={() => openArticle(next)}>
                <small className="line">
                  Next <ArrowRight />
                </small>
                {library.posts[next]?.title}
              </Button>
            )}
          </div>
        )}
      </Article>
    </motion.div>
  )
}

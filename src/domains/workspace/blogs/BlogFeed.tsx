import { useLayoutEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Bookmark, RefreshCw, Rss, X } from 'lucide-react'
import {
  Anchor,
  Button,
  EmptyState,
  LayoutIcon,
  Panel,
  Pill,
  SearchField,
  Select,
  Switcher,
  Tooltip,
} from '../../../design-system/primitives'
import { useViewMotion } from '../../../design-system/useViewMotion'
import type { Topic } from './topics'
import { TopicLabels } from './TopicLabels'
import { PublisherLogo } from './PublisherLogo'
import { Sources } from './ReaderOptions'
import { articles, times, type Library, type Post } from './model'
import { groupArticles, layouts, storedLayout, type FeedPosition, type Layout } from './feed'
import './feed.css'

const all = 'All sources'
type Props = {
  topic?: Topic
  library: Library
  today: string
  pending: boolean
  error: string
  change: (path: string, body: object) => Promise<void>
  openArticle: (id: string, position: FeedPosition) => void
  bookmark: (id: string) => void
}

function Thumbnail({ post }: { post: Post }) {
  const [failed, fail] = useState(false)
  const src = post.preview?.image
  return (
    <span className="blog-thumb" data-brand={post.source} aria-hidden>
      {src?.startsWith('https://') && !failed ? (
        <img
          className="blog-cover"
          loading="lazy"
          decoding="async"
          alt=""
          referrerPolicy="no-referrer"
          src={src}
          onError={() => fail(true)}
        />
      ) : (
        <PublisherLogo source={post.source} />
      )}
    </span>
  )
}

export function BlogFeed({ topic, library, today, pending, error, change, openArticle, bookmark }: Props) {
  const position: FeedPosition | undefined = history.state?.blogFeed
  const reduced = useReducedMotion()
  const [layout, setLayout] = useState<Layout>(() => position?.layout ?? storedLayout())
  const [time, duration] = useState<(typeof times)[number]>(position?.time ?? times[0])
  const [source, filter] = useState(position?.source ?? '')
  const [query, search] = useState(position?.query ?? '')
  const [dialog, show] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const { sources, syncing } = library
  const publications = [all, ...sources.map((s) => s.name)]
  const choose = (value: string) => filter(value === all ? '' : value)
  const rows = articles(library, source, time, query, topic)
  const failed = sources.filter((s) => s.enabled && s.failed)
  const active = sources.some((s) => s.enabled)
  const view = useViewMotion(layout + '-' + source + '-' + time + '-' + (topic ?? ''))
  const initial = useRef(position)
  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    root.scrollTop = 0
  }, [layout, source, time, query, topic])
  useLayoutEffect(() => {
    const root = list.current
    const prior = initial.current
    if (!root || !prior) return
    root.scrollTop = prior.scroll
    root
      .querySelector<HTMLElement>('[data-entry="' + CSS.escape(prior.origin) + '"]')
      ?.focus({ preventScroll: true })
  }, [])
  function read(id: string) {
    openArticle(id, {
      layout,
      source,
      time,
      query,
      origin: id,
      scroll: list.current?.scrollTop ?? 0,
      order: rows.map(([key]) => key),
    })
  }
  function switchLayout(value: Layout) {
    setLayout(value)
    try {
      localStorage.setItem('span.ic.blogs.layout', value)
    } catch {
      /* Optional preference. */
    }
  }
  const filtered = topic || source || query || time !== times[0]
  return (
    <motion.div
      className="blog-feed"
      data-layout={layout}
      initial={reduced ? false : { opacity: 0.65 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
    >
      <div className="blog-toolbar">
        <div className="line blog-tools">
          <SearchField
            label="Search articles"
            data-find-in-view
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Select
            label="Reading time"
            options={times.map((value) => ({ value, label: value }))}
            value={time}
            onChange={duration}
          />
          <div className="line end blog-tools-right">
            <Switcher
              label="Article layout"
              options={layouts}
              value={layout}
              onChange={switchLayout}
              compact
              icon={(name) => <LayoutIcon name={name} />}
            />
            <Button variant="quiet" onClick={() => show(true)}>
              <Rss /> Sources
            </Button>
            <Tooltip
              variant="quiet"
              aria-label="Sync now"
              hint="Sync now"
              disabled={pending || syncing || !active}
              onClick={() => change('/runs', {})}
            >
              <RefreshCw />
            </Tooltip>
          </div>
        </div>
        <div className="line blog-sources">
          <Switcher
            className="blog-publications"
            fit
            label="Publication"
            value={source || all}
            onChange={choose}
            options={publications}
            icon={(name) => name !== all && <PublisherLogo source={name} />}
          />
          <Select
            className="blog-source-menu"
            label="Publication"
            options={publications.map((name) => ({
              value: name,
              label: name,
              icon: name === all ? undefined : <PublisherLogo source={name} />,
            }))}
            value={source || all}
            onChange={choose}
          />
          {topic && (
            <Anchor href="#/blogs" className="blog-topic-clear" aria-label={'Clear topic ' + topic}>
              <Pill tone="accent">
                {topic} <X />
              </Pill>
            </Anchor>
          )}
          <small className="end" role="status">
            {syncing
              ? 'Syncing…'
              : failed.length
                ? failed.length + ' unavailable'
                : rows.length + (rows.length === 1 ? ' article' : ' articles')}
          </small>
        </div>
      </div>
      <div className="blog-rows" ref={list}>
        <div className="blog-results" ref={view}>
          {groupArticles(rows, today).map(([label, group]) => (
            <Panel key={label} className="blog-group" aria-label={label}>
              <h2>{label}</h2>
              <div className="blog-entries">
                {group.map(([id, p]) => (
                  <div key={id} className="blog-row">
                    <Anchor
                      className="blog-entry"
                      href={'#/blogs?article=' + encodeURIComponent(id)}
                      data-entry={id}
                      onClick={(e) => {
                        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                        e.preventDefault()
                        read(id)
                      }}
                    >
                      <span className="line blog-meta">
                        <PublisherLogo source={p.source} />
                        <b>{p.source}</b>
                        <span className="blog-length">{p.excerpt ? 'Preview' : p.minutes + ' min read'}</span>
                        <span className="blog-date">
                          {new Date(p.published).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </span>
                      <strong>{p.title}</strong>
                      {layout !== 'Compact' && (
                        <>
                          {p.preview?.text && <span className="blog-summary">{p.preview.text}</span>}
                          <Thumbnail post={p} />
                        </>
                      )}
                    </Anchor>
                    <TopicLabels post={p} compact={layout === 'Compact'} />
                    <Tooltip
                      variant="quiet"
                      className="blog-bookmark"
                      aria-pressed={p.saved}
                      aria-label={(p.saved ? 'Remove bookmark for ' : 'Bookmark ') + p.title}
                      hint={p.saved ? 'Remove bookmark' : 'Save article'}
                      disabled={pending}
                      onClick={() => bookmark(id)}
                    >
                      <Bookmark fill={p.saved ? 'currentColor' : 'none'} />
                    </Tooltip>
                  </div>
                ))}
              </div>
            </Panel>
          ))}
          {!rows.length && (
            <EmptyState variant="page">
              {syncing
                ? 'Checking sources…'
                : filtered
                  ? 'No matching articles.'
                  : active
                    ? 'No articles yet. Try syncing again.'
                    : 'Turn on a source to get started.'}
              {filtered && (
                <Button
                  variant="pill"
                  onClick={() => {
                    if (topic) location.hash = '/blogs'
                    filter('')
                    search('')
                    duration(times[0])
                  }}
                >
                  Clear filters
                </Button>
              )}
            </EmptyState>
          )}
        </div>
      </div>
      {dialog && (
        <Sources
          {...{ sources, pending, error }}
          close={() => show(false)}
          toggle={(s) => {
            if (source === s.name) filter('')
            void change('/sources/' + s.name, { enabled: !s.enabled })
          }}
        />
      )}
    </motion.div>
  )
}

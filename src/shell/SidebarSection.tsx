import { useId } from 'react'
import { motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { Button, Anchor, Collapse, Panel, TooltipLink } from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'
import { insightsPath, type navigationRange } from '../domains/insights/view'
import { usePersonalWork } from '../domains/workspace/usePersonalWork'
import type { RecordItem } from '../workspace'
import { contributorLinks, contributorTaskSection } from './contributorNavigation'
import type { sidebarLinks } from './navigation'
import { navigationGlyphs } from './navigationGlyphs'
import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../design-system/workspaceGlyphs'

type LinksProps = { active: string; close: () => void; unread?: number }

export function DailyLinks({
  items,
  now,
  active,
  ...props
}: LinksProps & { items: RecordItem[]; now: number }) {
  const work = usePersonalWork(items, now)
  return (
    <SidebarSection
      group="Daily"
      links={contributorLinks('Daily')}
      active={contributorTaskSection(active)?.path ?? active}
      {...props}
      reviews={work.reviews.length}
      waiting={work.waitingCount}
    />
  )
}

export function SidebarSection({
  group,
  links,
  active,
  close,
  hidden = false,
  toggle,
  range,
  unread = 0,
  reviews = 0,
  waiting = 0,
}: LinksProps & {
  group: string
  links: ReturnType<typeof sidebarLinks>
  hidden?: boolean
  toggle?: () => void
  range?: ReturnType<typeof navigationRange>
  reviews?: number
  waiting?: number
}) {
  const { reduced, transition } = useControlMotion()
  const groupId = useId()
  const current = links.some((p) => p.path === active)
  return (
    <Panel className="section" role="group" aria-label={group}>
      {toggle && (
        <Button
          className="line section-title"
          aria-expanded={!hidden}
          aria-current={hidden && current ? 'location' : undefined}
          onClick={toggle}
        >
          {group}
          <motion.span
            initial={false}
            animate={{ rotate: hidden ? 0 : 90 }}
            transition={transition}
            aria-hidden
          >
            <ChevronRight />
          </motion.span>
        </Button>
      )}
      <Collapse open={!hidden}>
        {links.map((p) => {
          const glyph = navigationGlyphs[p.path]
          const selected = active === p.path
          const reviewLink = p.path === 'tasks' && reviews > 0
          const waitingCount = p.path === 'tasks' && waiting > 0
          const link = (
            <Anchor
              key={p.path}
              className="navlink"
              aria-current={selected ? 'page' : undefined}
              aria-description={waitingCount ? 'Waiting on: ' + waiting : undefined}
              href={'#/' + (range ? insightsPath(p.path, range) : p.path)}
              onClick={close}
            >
              {selected && (
                <motion.span
                  className="ds-selection"
                  aria-hidden
                  layoutId={reduced ? undefined : groupId}
                  transition={transition}
                />
              )}
              {glyph ? <TwoToneIcon {...glyph} /> : <p.icon aria-hidden />}
              {p.label}
              {p.path === 'inbox' && unread > 0 && (
                <small className="end" aria-label={unread + ' unread'}>
                  {unread}
                </small>
              )}
              {waitingCount && (
                <small className="end ic-waiting-count" aria-hidden>
                  <TwoToneIcon {...workspaceGlyphs['waiting-on']} size={14} />
                  {waiting}
                </small>
              )}
            </Anchor>
          )
          if (!reviewLink) return link
          const label = reviews + (reviews === 1 ? ' pending review' : ' pending reviews')
          return (
            <div key={p.path} className="ic-review-link">
              {link}
              <TooltipLink
                className="ic-review-count"
                href="#/pull-requests?view=reviews"
                hint="Open review inbox"
                aria-label={label}
                onClick={close}
              >
                <TwoToneIcon {...workspaceGlyphs['pull-requests']} size={14} />
                {reviews}
              </TooltipLink>
            </div>
          )
        })}
      </Collapse>
    </Panel>
  )
}

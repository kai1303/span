import { type ReactNode, useId } from 'react'
import { motion } from 'motion/react'
import {
  ChartNoAxesCombined,
  ClipboardCheck,
  KeyRound,
  LayoutDashboard,
  MessageSquareText,
  MessagesSquare,
  Pencil,
  Sprout,
} from 'lucide-react'
import { Button, Initials, Panel, Switcher } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { Drafts } from '../../editor/drafts'
import type { DetailProps } from '../contracts'
import { memberPath, memberTab, memberTabs, type MemberTab } from './memberRoutes'
import { MemberInsights } from './intelligence/MemberInsights'
import { MemberAccess } from './onboarding/MemberAccess'
import { MemberOverview } from './MemberOverview'
import { OneOnOnes } from './OneOnOnes'
import { GrowthPage } from './growth/GrowthPage'
import { GrowthMenu } from './growth/GrowthMenu'
import { careerFields, sections } from './growth/notes'
import { growthDirectory } from './growth/queries'

const sectionIcons = {
  Overview: LayoutDashboard,
  Insights: ChartNoAxesCombined,
  '1:1s': MessagesSquare,
  Growth: Sprout,
  Feedback: MessageSquareText,
  Reviews: ClipboardCheck,
  Access: KeyRound,
}

type Props = DetailProps & {
  save: (row: DetailProps['item']) => Promise<void>
  now: Date
  drafts: Drafts
  section?: string
  children?: ReactNode
}

export function PersonDetail({ section, children, ...props }: Props) {
  const { item, items, create, edit, go, today } = props
  const stakeholder = item.kind === 'stakeholder'
  const tab = stakeholder ? '1:1s' : memberTab(section)
  const select = (next: MemberTab) => go(memberPath(item.id, next, stakeholder))
  const panelId = useId()
  const { reveal } = useControlMotion()
  const level = sections(item.body, careerFields).fields['Current level']
  const data = growthDirectory(items, item.id)
  return (
    <Panel className="mp oo gp" aria-label={item.title}>
      <div className="line mp-heading">
        <Initials name={item.title} />
        <div className="mp-bio">
          <h1>{item.title}</h1>
          <small>
            {[
              item.role,
              item.offboarding && (item.offboarding.completed ? 'Offboarded' : 'Offboarding'),
              level,
              item.cadence && '1:1 · ' + item.cadence,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        <div className="line end mp-actions">
          <Button variant="quiet" onClick={() => edit(item)}>
            <Pencil /> Edit
          </Button>
          {!stakeholder && (
            <GrowthMenu
              create={(_, preset) => create('growth', { ...preset, people: [item.id], start: today })}
            />
          )}
        </div>
      </div>
      {stakeholder ? (
        <Button variant="quiet" onClick={() => select('Overview')}>
          Stakeholder profile
        </Button>
      ) : (
        <div className="line mp-sections">
          <h2>{tab}</h2>
          <Switcher<MemberTab>
            compact
            label="Member sections"
            className="end"
            icon={(name) => {
              const Icon = sectionIcons[name]
              return <Icon aria-hidden />
            }}
            options={memberTabs}
            value={tab}
            onChange={select}
            panelId={panelId}
          />
        </div>
      )}
      <motion.div
        key={tab}
        role={stakeholder ? 'region' : 'tabpanel'}
        aria-label={tab}
        id={panelId}
        {...reveal}
      >
        {tab === 'Overview' ? (
          <MemberOverview {...props} {...{ data, select }}>
            {children}
          </MemberOverview>
        ) : tab === 'Insights' ? (
          <MemberInsights key={item.id} {...props} />
        ) : tab === 'Access' ? (
          <MemberAccess
            key={item.id}
            person={item}
            people={items.filter((p) => p.kind === 'person')}
            today={today}
            save={props.save}
          />
        ) : tab === '1:1s' ? (
          <OneOnOnes {...props} />
        ) : (
          <GrowthPage {...props} {...{ data, tab, select }} />
        )}
      </motion.div>
    </Panel>
  )
}

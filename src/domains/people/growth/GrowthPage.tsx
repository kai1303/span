import { Button } from '../../../design-system/primitives'
import type { DetailProps } from '../../contracts'
import type { Drafts } from '../../../editor/drafts'
import type { MemberTab } from '../memberRoutes'
import type { GrowthDirectory } from './queries'
import { Overview } from './Overview'
import { Feedback } from './Feedback'
import { Reviews } from './Reviews'
import './growth.css'

type Props = DetailProps & {
  drafts: Drafts
  data: GrowthDirectory
  tab: 'Growth' | 'Feedback' | 'Reviews'
  select: (tab: MemberTab) => void
}

export function GrowthPage({ tab, select, ...props }: Props) {
  const View = { Growth: Overview, Feedback, Reviews }[tab]
  return (
    <>
      {tab === 'Reviews' && (
        <Button variant="quiet" onClick={() => select('Insights')}>
          Prepare with evidence
        </Button>
      )}
      <View
        {...props}
        person={props.item}
        add={(category) => props.create('growth', { category, people: [props.item.id], start: props.today })}
        switchTo={(target) => select(target === 'Overview' ? 'Growth' : target)}
      />
    </>
  )
}

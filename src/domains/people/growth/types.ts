import type { SummaryProps } from '../../contracts'
import type { Drafts } from '../../../editor/drafts'
import type { RecordItem } from '../../../workspace'
import type { growthCategories } from '../domain'
import type { GrowthDirectory, GrowthTab } from './queries'

export type GrowthKind = (typeof growthCategories)[number]
export type ViewProps = Pick<SummaryProps, 'items' | 'today' | 'open' | 'edit'> & {
  data: GrowthDirectory
  person: RecordItem
  drafts: Drafts
  add: (category: GrowthKind) => void
  switchTo: (tab: GrowthTab) => void
}

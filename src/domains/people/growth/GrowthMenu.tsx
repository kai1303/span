import { Plus, ChevronDown, Star, Target, MessagesSquare, ClipboardList } from 'lucide-react'
import { Dropdown } from '../../../design-system/primitives'
import { growthCategories } from '../domain'
import type { SummaryProps } from '../../contracts'

export function GrowthMenu({ create }: Pick<SummaryProps, 'create'>) {
  const icons = [<Target />, <MessagesSquare />, <Star />, <ClipboardList />]
  return (
    <Dropdown
      label="New entry"
      className="pill"
      trigger={
        <>
          <Plus /> New entry <ChevronDown />
        </>
      }
      options={growthCategories.map((value, i) => ({ value, label: value, icon: icons[i] }))}
      onSelect={(category) => create('growth', { category })}
    />
  )
}

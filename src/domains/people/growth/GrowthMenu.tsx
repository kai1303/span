import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Plus, ChevronDown } from 'lucide-react'
import { Dropdown } from '../../../design-system/primitives'
import { growthCategories } from '../domain'
import type { SummaryProps } from '../../contracts'

export function GrowthMenu({ create }: Pick<SummaryProps, 'create'>) {
  const icons = [
    workspaceGlyphs.objectives,
    workspaceGlyphs.reviews,
    workspaceGlyphs.recognition,
    workspaceGlyphs.tasks,
  ]
  return (
    <Dropdown
      label="New entry"
      className="pill"
      trigger={
        <>
          <Plus /> New entry <ChevronDown />
        </>
      }
      options={growthCategories.map((value, i) => ({
        value,
        label: value,
        icon: <TwoToneIcon {...icons[i]} size="auto" />,
      }))}
      onSelect={(category) => create('growth', { category })}
    />
  )
}

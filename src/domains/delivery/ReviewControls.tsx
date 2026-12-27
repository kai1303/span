import { type ReactNode } from 'react'

import { Activity } from 'lucide-react'
import { Select } from '../../design-system/primitives'
import { ViewTabs } from '../../design-system'
import type { filterReviews } from './reviewFilters'
import './project-review.css'

type Results = ReturnType<typeof filterReviews>
type Control<T> = { value: T; onChange: (value: T) => void; disabled?: boolean }

type TabsProps<T extends string> = Control<T> & {
  tabs: { key: T; label: string; count: number }[]
  children?: ReactNode
  label?: string
}
export function ReviewTabs<T extends string>({
  tabs,
  value,
  onChange,
  disabled,
  children,
  label = 'Project review filters',
}: TabsProps<T>) {
  return <ViewTabs {...{ tabs, value, onChange, disabled, label }}>{children}</ViewTabs>
}

type HealthProps = Control<string> & Pick<Results, 'levels'>
export function HealthFilter({ levels, value, onChange, disabled }: HealthProps) {
  return (
    <Select
      className="cr-filter"
      label="Filter health"
      value={value}
      options={[
        { value: '', label: 'Health' },
        ...levels.map(({ level, count }) => ({ value: level, label: level + ' (' + count + ')' })),
      ]}
      onChange={onChange}
      disabled={disabled}
      triggerIcon={<Activity />}
    />
  )
}

import { Search } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Field, Input } from './fields'
import './search-field.css'

type Props = Omit<ComponentProps<typeof Input>, 'type' | 'variant' | 'aria-label'> & {
  label: string
  icon?: ReactNode
}

export function SearchField({ label, icon, className, placeholder = label, ...props }: Props) {
  return (
    <Field className={['line', 'ds-search', className].filter(Boolean).join(' ')}>
      {icon ?? <Search aria-hidden />}
      <Input {...props} variant="plain" type="search" placeholder={placeholder} aria-label={label} />
    </Field>
  )
}

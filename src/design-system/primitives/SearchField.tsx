import { Search } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Field, Input } from './fields'
import './search-field.css'

type Props = Omit<ComponentProps<typeof Input>, 'type' | 'variant' | 'aria-label'> & { label: string }

export function SearchField({ label, className, placeholder = label, ...props }: Props) {
  return (
    <Field className={['line', 'ds-search', className].filter(Boolean).join(' ')}>
      <Search aria-hidden />
      <Input {...props} variant="plain" type="search" placeholder={placeholder} aria-label={label} />
    </Field>
  )
}

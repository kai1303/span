import './input.css'
import type { ComponentPropsWithRef } from 'react'

export function Field(props: ComponentPropsWithRef<'label'>) {
  return <label {...props} />
}

type InputProps = ComponentPropsWithRef<'input'> & { variant?: 'plain' | 'standard' }
export function Input({ variant = 'standard', className, ...props }: InputProps) {
  const styled =
    variant === 'standard' &&
    ['text', 'password', 'url', 'email', 'tel', 'number', 'search'].includes(props.type ?? 'text')
  return (
    <input {...props} className={styled ? ['ds-input', className].filter(Boolean).join(' ') : className} />
  )
}

export function TextArea(props: ComponentPropsWithRef<'textarea'>) {
  return <textarea {...props} />
}

import { motion } from 'motion/react'
import type { ComponentPropsWithRef } from 'react'
import { usePreviewedLink } from '../../recordPreview'

type ActionProps = { title?: never; 'data-record-link'?: string }

const variants = {
  pill: 'pill',
  primary: 'pill primary',
  action: 'pill action',
  icon: 'pill icon action',
  quiet: 'quiet',
  property: 'property',
} as const

// Action hints must use Tooltip or TooltipLink, including when props are spread.
type ButtonProps = ComponentPropsWithRef<'button'> & ActionProps & { variant?: keyof typeof variants }

export function Button({ type = 'button', variant, className, ...props }: ButtonProps) {
  const classes = variant ? [variants[variant], className].filter(Boolean).join(' ') : className
  return (
    <button
      type={type}
      className={classes}
      aria-current={usePreviewedLink(props['data-record-link'])}
      {...props}
    />
  )
}

export const MotionButton = motion.create(Button)

export function Anchor(props: ComponentPropsWithRef<'a'> & ActionProps) {
  return <a aria-current={usePreviewedLink(props['data-record-link'])} {...props} />
}

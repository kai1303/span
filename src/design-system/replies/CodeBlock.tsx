import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, TriangleAlert, CircleAlert } from 'lucide-react'
import { Tooltip } from '../primitives'

export function CopyButton({ text, label, icon }: { text: string; label: string; icon?: ReactNode }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(''), 1800)
    return () => window.clearTimeout(timer)
  }, [result])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('Copied')
    } catch {
      setResult('Copy failed')
    }
  }
  return (
    <Tooltip variant="quiet" aria-label={result || label} hint={result || label} onClick={copy}>
      {result === 'Copied' ? <Check /> : result || icon || <Copy />}
    </Tooltip>
  )
}

export { CodeBlock } from './code/SourceBlock'

export function MessageBlockAlert({ children, level }: { children: ReactNode; level: 'warning' | 'error' }) {
  const Icon = level === 'warning' ? TriangleAlert : CircleAlert
  return (
    <div className="ar-alert" data-level={level} role="note" aria-label={level}>
      <Icon />
      <div>{children}</div>
    </div>
  )
}

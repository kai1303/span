import { useId, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '../../design-system/primitives'
import type { Plan, Screening } from './screening'

type Props = {
  rules: Plan['rules']
  report?: Screening
  index: number
  select: (n: number) => void
  children: ReactNode
}

export function RuleList({ rules, report, index, select, children }: Props) {
  const prefix = useId()
  return (
    <ol className="hi-rule-list" aria-label={report ? 'CV evidence' : 'CV rules'}>
      {rules.map((rule, i) => {
        const finding = report?.findings[i]
        const review = finding?.reviewer?.decision
        const caption =
          review && review !== 'Pending'
            ? review
            : finding
              ? finding.excerpt
                ? 'CV excerpt'
                : 'Ask about this'
              : rule.priority
        const detail = finding ? finding.excerpt || 'No matching text' : rule.detail
        const label = rule.label.trim() || 'New rule'
        const expanded = index === i
        const id = prefix + '-' + i
        const Chevron = expanded ? ChevronDown : ChevronRight
        return (
          <li key={i}>
            <Button
              className="hi-rule-row"
              aria-label={label + ' · ' + caption}
              aria-expanded={expanded}
              aria-controls={id}
              aria-describedby={detail ? id + '-description' : undefined}
              onClick={() => select(expanded ? -1 : i)}
            >
              <span className="hi-rule-number">{String(i + 1).padStart(2, '0')}</span>
              <span className="hi-rule-title">{label}</span>
              <span className="hi-rule-priority">{caption}</span>
              <Chevron aria-hidden />
              {detail && <small id={id + '-description'}>{detail}</small>}
            </Button>
            <div id={id}>{expanded && children}</div>
          </li>
        )
      })}
    </ol>
  )
}

import { Box, FileText, Link2 } from 'lucide-react'
import { StageIcon } from '../design-system/WorkflowStatus'
import type { RecordItem } from '../workspace'

export { Status, stageOptions } from '../design-system/WorkflowStatus'

export function Glyph({ item }: { item: RecordItem }) {
  if (item.kind === 'issue') return <StageIcon stage={item.status} />
  const Icon = item.kind === 'project' ? Box : item.kind === 'link' ? Link2 : FileText
  return <Icon />
}

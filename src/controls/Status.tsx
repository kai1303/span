import { ProjectIcon } from '../design-system/ProjectIcon'
import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { recordGlyphs } from '../design-system/workspaceGlyphs'
import { StageIcon } from '../design-system/WorkflowStatus'
import type { RecordItem } from '../workspace'

export { Status, stageOptions } from '../design-system/WorkflowStatus'

export function Glyph({ item, label }: { item: RecordItem; label?: string }) {
  if (item.kind === 'issue')
    return <StageIcon stage={item.status} label={(label ?? 'Task') + ', ' + item.status} />
  if (item.kind === 'project') return <ProjectIcon item={item} />
  return <TwoToneIcon {...recordGlyphs[item.kind]} size={16} label={label} />
}

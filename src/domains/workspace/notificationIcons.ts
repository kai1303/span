import type { TwoToneGlyph } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs.ts'
import type { NotificationRow } from './notifications'

export const notificationIcons = {
  briefing: workspaceGlyphs.briefing,
  overdue: workspaceGlyphs.overdue,
  prep: workspaceGlyphs.calendar,
  risk: workspaceGlyphs.risks,
  decision: workspaceGlyphs.decisions,
  today: workspaceGlyphs.time,
  soon: workspaceGlyphs.time,
} satisfies Record<NotificationRow['reason'], TwoToneGlyph>

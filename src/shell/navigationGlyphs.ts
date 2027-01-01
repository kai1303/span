import type { TwoToneGlyph } from '../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../design-system/workspaceGlyphs.ts'
import { strategyPath } from '../domains/strategy/sections.ts'
import { teamInsightsPath } from './navigation.ts'

export const navigationGlyphs: Partial<Record<string, TwoToneGlyph>> = {
  ...workspaceGlyphs,
  extensions: workspaceGlyphs.overview,
  'agent-studio': workspaceGlyphs.agent,
  'workflow-builder': workspaceGlyphs.infrastructure,
  'code-intelligence': workspaceGlyphs.code,
  profile: workspaceGlyphs.person,
  'action-history': workspaceGlyphs.resume,
  [teamInsightsPath]: workspaceGlyphs.teamInsights,
  [strategyPath('objective')]: workspaceGlyphs.objectives,
  [strategyPath('strategy')]: workspaceGlyphs.initiatives,
  [strategyPath('budget')]: workspaceGlyphs.budget,
}

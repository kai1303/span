export const sections = ['strategy', 'objective', 'budget'] as const
export type Section = (typeof sections)[number]
export const headings = {
  strategy: 'Initiatives',
  objective: 'Objectives & OKRs',
  budget: 'Budget & headcount',
}

export function strategyPath(section?: Section) {
  return section ? 'strategy?tab=' + (section === 'strategy' ? 'initiative' : section) : 'strategy'
}

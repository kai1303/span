export const memberTabs = ['Overview', 'Insights', '1:1s', 'Growth', 'Feedback', 'Reviews', 'Access'] as const
export type MemberTab = (typeof memberTabs)[number]

const key = (tab: MemberTab) => (tab === '1:1s' ? 'one-on-ones' : tab.toLowerCase())

export function memberTab(value?: string) {
  return memberTabs.find((tab) => key(tab) === value) ?? 'Overview'
}

export function memberPath(id: string, tab: MemberTab = 'Overview', stakeholder = false) {
  const root = stakeholder ? 'stakeholders/' : 'team/'
  return root + encodeURIComponent(id) + (tab === 'Overview' ? '' : '?tab=' + key(tab))
}

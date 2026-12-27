import type { RecordItem } from '../../workspace.ts'
export const healthLevels = ['On track', 'At risk', 'Off track'] as const
export type ProjectHealth = (typeof healthLevels)[number]
export const exposure = ['Low', 'Medium', 'High', 'Critical'] as const
export const riskTypes = ['Risk', 'Dependency'] as const

export const active = (item: RecordItem) => item.status !== 'Completed' && item.status !== 'Canceled'

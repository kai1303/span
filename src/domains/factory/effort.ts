export const implementationModel = { model: 'gpt-6.3-astra', effort: 'high' }

export function implementationPhase(role?: string) {
  return role === 'coding' || role === 'testing'
}

export const factoryEffort = (levels: string[]) => ['auto', ...levels.filter((level) => level !== 'auto')]

// Intake keeps the original composer key when its first visit appears.
export function preferenceScope(visit?: { index: number; id: string }) {
  return visit && visit.index !== 0 ? visit.id : 'intake'
}

export function intakeDefaults(profile?: { model: string; effort?: string }) {
  return { model: profile?.model ?? '', effort: profile?.effort ?? 'auto' }
}

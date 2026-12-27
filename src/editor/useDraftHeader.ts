import { useSaveStatus } from '../design-system/useSaveStatus'
import type { Draft } from './drafts'

export function useDraftHeader({ savedTitle, persisting }: Draft) {
  return { title: savedTitle, status: useSaveStatus(persisting) }
}

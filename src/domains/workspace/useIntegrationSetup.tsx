import { useState, type ReactNode } from 'react'
import { Modal } from '../../design-system'
import type { catalog, Connections } from './integrationCatalog'
import { useAppIntegrations } from './useAppIntegrations'
import { useCalendarIntegration } from './useCalendarIntegration'
import { useGitHubIntegration } from './useGitHubIntegration'
import './integrations.css'

export function useIntegrationSetup() {
  const connections: Connections<ReactNode> = {
    ...useAppIntegrations(),
    googlecalendar: useCalendarIntegration(),
    github: useGitHubIntegration(),
  }
  const [app, open] = useState<(typeof catalog)[number]>()
  const active = app && connections[app.id]
  const dialog = app && active && (
    <Modal
      title={active.connected ? app.name : 'Set up ' + app.name}
      onClose={() => open(undefined)}
      busy={active.busy}
    >
      {active.details}
    </Modal>
  )
  return { connections, app, open, dialog }
}

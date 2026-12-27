import { integrationIcons } from './integrationIcons'
import type { IntegrationId } from './integrationCatalog'
export function IntegrationLogo({ id }: { id: IntegrationId }) {
  return (
    <svg className="ic-logo" data-app={id} viewBox="0 0 24 24" aria-hidden="true">
      <image href={integrationIcons[id]} width="24" height="24" />
    </svg>
  )
}

import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { Plus } from 'lucide-react'
import { Button, Panel, Tooltip } from '../../design-system/primitives'
import type { SummaryProps } from '../contracts'
import { state, type Catalog } from './catalog'
import { timestamp, type Deployment } from './domain'
import { Status } from './Rows'
import type { serviceHistory } from './service'

const icons = {
  Production: workspaceGlyphs.production,
  Staging: workspaceGlyphs.layers,
  Development: workspaceGlyphs.development,
}

type Props = {
  versions: ReturnType<typeof serviceHistory>['versions']
  open: SummaryProps['open']
  deploy: (environment: Deployment['environment']) => void
  c: Catalog
}

export function ServiceVersions({ versions, open, deploy, c }: Props) {
  return (
    <>
      <h2>Current versions</h2>
      <Panel className="service-versions" aria-label="Current versions">
        {versions.map(({ environment, current, rollback, ambiguous }) => {
          return (
            <div key={environment} className="service-version">
              <strong className="line">
                <TwoToneIcon {...icons[environment]} size="auto" />
                {environment}
              </strong>
              <div className="version-name">
                {current ? (
                  <>
                    <Button variant="quiet" onClick={() => open(current)}>
                      {current.title}
                    </Button>
                    {current.deployment.revision && <code>{current.deployment.revision}</code>}
                  </>
                ) : (
                  <span>{ambiguous || rollback ? 'Unknown version' : 'No deployment recorded'}</span>
                )}
                {ambiguous && <small>Multiple releases at the same time</small>}
                {rollback && (
                  <Button variant="quiet" onClick={() => open(rollback)}>
                    {current ? 'Inferred after rollback' : 'Rolled back'} · {rollback.title}
                  </Button>
                )}
              </div>
              <span className="version-date">{current && timestamp(current.deployment.at)}</span>
              <span className="version-state">{current && <Status label={state(current, c)} />}</span>
              <Tooltip
                variant="pill"
                aria-label={'New deployment to ' + environment}
                hint={'New deployment to ' + environment}
                onClick={() => deploy(environment)}
              >
                <Plus />
              </Tooltip>
            </div>
          )
        })}
      </Panel>
    </>
  )
}

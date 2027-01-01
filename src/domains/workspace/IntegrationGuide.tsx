import { loadingConnection } from './appConnections'
import { ConnectionStatus } from './ConnectionStatus'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Plus } from 'lucide-react'
import { Anchor, Button, MotionButton, Panel, useControlMotion } from '../../design-system'
import { SpanBrand } from '../../design-system/SpanBrand'
import { IntegrationLogo } from './IntegrationLogo'
import { featuredCount, setupApps, setupHints } from './setupApps'
import { useIntegrationSetup } from './useIntegrationSetup'
import './integration-guide.css'

export function IntegrationGuide({ roleLabel, finish }: { roleLabel: string; finish: () => void }) {
  const { connections, open, dialog } = useIntegrationSetup()
  const [expanded, expand] = useState(false)
  const firstExtra = useRef<HTMLButtonElement>(null)
  const [started, start] = useState(false)
  const { reveal, interactive } = useControlMotion()
  const connected = setupApps.filter(({ id }) => connections[id]?.connected).length
  const loading = Object.values(connections).some((c) => c.state === loadingConnection)
  const returning = !started && connected > 0

  useEffect(() => {
    document.title = 'Connect your apps · Span'
    if (returning) finish()
  }, [returning, finish])

  useLayoutEffect(() => {
    if (!expanded) return
    firstExtra.current?.focus({ preventScroll: true })
    firstExtra.current?.scrollIntoView({ block: 'center' })
  }, [expanded])

  if (returning) return null
  const apps = expanded ? setupApps : setupApps.slice(0, featuredCount)
  return (
    <main className="dm role-entry">
      <motion.div className="role-picker integration-guide" {...reveal}>
        <div className="role-brand">
          <SpanBrand />
          <span aria-hidden="true">Span</span>
        </div>
        <h1>Connect your apps</h1>
        <p>
          Choose what to bring into your {roleLabel} workspace. You can change this later in Integrations.
        </p>
        <Panel className="setup-apps pane" id="setup-app-list" aria-label="Available apps">
          {loading && !started ? (
            <small role="status">Checking your connections…</small>
          ) : (
            apps.map((app, index) => {
              const connection = connections[app.id]
              if (!connection) return null
              const { state, connected } = connection
              const label = state === 'Not connected' || state === 'Setup required' ? 'Connect' : state
              return (
                <MotionButton
                  {...interactive}
                  key={app.id}
                  ref={index === featuredCount ? firstExtra : undefined}
                  className="setup-app"
                  aria-haspopup="dialog"
                  aria-label={app.name + ', ' + label}
                  onClick={() => {
                    start(true)
                    open(app)
                  }}
                >
                  <IntegrationLogo id={app.id} />
                  <span className="setup-summary">
                    <strong>{app.name}</strong>
                    <small>{setupHints[app.id]}</small>
                  </span>
                  <span className="setup-action" data-connected={connected}>
                    {connected ? <Check /> : label === 'Connect' && <Plus />}
                    <ConnectionStatus state={label} />
                  </span>
                </MotionButton>
              )
            })
          )}
        </Panel>
        <div className="line setup-options">
          <Button
            variant="quiet"
            aria-expanded={expanded}
            aria-controls="setup-app-list"
            disabled={loading && !started}
            onClick={() => expand(!expanded)}
          >
            {expanded ? 'Show fewer apps' : 'Show all ' + setupApps.length + ' apps'} <ChevronDown />
          </Button>
          <small role="status">{connected > 0 && connected + ' connected'}</small>
        </div>
        <div className="line setup-footer">
          <Anchor className="quiet" href="/">
            <ArrowLeft /> Change role
          </Anchor>
          <Button variant={connected ? 'primary' : 'pill'} onClick={finish}>
            {connected ? 'Continue to Home' : 'Skip for now'} <ArrowRight />
          </Button>
        </div>
      </motion.div>
      {dialog}
    </main>
  )
}

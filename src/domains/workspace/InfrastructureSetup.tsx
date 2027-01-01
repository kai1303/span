import { LoadingIndicator } from '../../design-system/primitives'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Anchor, Button, Field, Input, Modal, Select, Switcher, useControlMotion } from '../../design-system'
import {
  infrastructureConnection,
  type InfrastructureConnection,
  type InfrastructureSettings,
} from './repository'
import { Telemetry, AwsSources } from './InvestigationSources'
import type { Availability } from './integrationCatalog'

function count(n: number, noun: string, plural = noun + 's') {
  return n + ' ' + (n === 1 ? noun : plural)
}

function status(info: InfrastructureConnection) {
  if (info.managed) return 'Managed by SPAN_INFRA_CONFIG'
  if (info.setup?.paused) return 'Discovery paused'
  if (info.status === 'loading') return 'Discovering services…'
  if (info.status === 'unavailable') return 'Discovery unavailable'
  if (info.status === 'ready')
    return (
      count(info.services ?? 0, 'service') + ' · ' + count(info.dependencies, 'dependency', 'dependencies')
    )
  return info.setup ? 'Waiting for discovery' : 'Kubernetes · Argo CD · Metrics · Logs · Traces · AWS'
}

type Props = {
  dedicated?: boolean
  mine: boolean
  filter: Availability
  grafana?: boolean
  openGrafana: () => void
}

export function InfrastructureSetup({ dedicated, mine, filter, grafana, openGrafana }: Props) {
  const [info, set] = useState<InfrastructureConnection>()
  const [index, select] = useState(0)
  const [open, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const lastSync = useRef<number | null>(null)
  const [pendingDraft, remember] = useState<{ version: number; draft: InfrastructureSettings }>()
  const [attempt, retry] = useState(0)
  const connected = !!(info?.clusters.length || info?.managed)
  useEffect(() => {
    if (busy) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const current = await infrastructureConnection()
        if (!current.clusters || !current.reports) throw Error()
        if (!active) return
        if (open && info && current.version !== info.version) {
          fail('Settings changed in another window. Close this dialog and reopen the connection.')
          return
        }
        set(current)
        if (current.status === 'ready' && current.at !== lastSync.current)
          window.dispatchEvent(new Event('span-infrastructure-change'))
        lastSync.current = current.at
        if (dedicated || current.managed || (current.enabled && current.clusters.some((s) => !s.paused)))
          timer = setTimeout(read, current.status === 'loading' ? 1200 : open ? 15000 : 60000)
      } catch {
        if (active) fail('Cannot load infrastructure settings. Check that the Span API is up to date.')
      }
    }
    void read()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [open, busy, attempt, dedicated])

  function edit(i: number) {
    if (i !== index) remember(undefined)
    select(i)
    fail('')
    show(true)
  }
  function details(info: InfrastructureConnection, i: number): InfrastructureConnection {
    return { ...info, ...info.reports[i], setup: info.clusters[i] ?? null }
  }
  function save(next: InfrastructureSettings | null) {
    if (!info) return
    const clusters = info.clusters.slice()
    if (next) clusters[index] = next
    else clusters.splice(index, 1)
    return apply(true, clusters, !next)
  }
  async function apply(enabled: boolean, clusters: InfrastructureSettings[], close = false) {
    if (!info || busy) return
    wait(true)
    fail('')
    try {
      set(await infrastructureConnection({ current: info, next: { enabled, clusters } }))
      if (close) show(false)
      remember(undefined)
      window.dispatchEvent(new Event('span-infrastructure-change'))
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save infrastructure settings.')
    } finally {
      wait(false)
    }
  }
  const visible =
    (!mine || connected) &&
    (filter === 'Any status' ||
      (connected ? filter === 'Connected' : ['Available', 'Not connected'].includes(filter)))
  return (
    <>
      {dedicated ? (
        <div className="infra-settings">
          {error && !open && (
            <div role="alert">
              {error}{' '}
              <Button
                variant="pill"
                onClick={() => {
                  fail('')
                  retry(attempt + 1)
                }}
              >
                Retry
              </Button>
            </div>
          )}
          {!info ? (
            !error && <LoadingIndicator block label="Loading settings" />
          ) : (
            <>
              <div className="line infra-bar">
                <div>
                  <h2>Infrastructure</h2>
                  <small>
                    {info.managed
                      ? status(info)
                      : 'Discovery runs every minute. Disabling keeps your settings and catalog.'}
                  </small>
                </div>
                {!info.managed && (
                  <Button
                    variant={info.enabled ? 'pill' : 'primary'}
                    className="end"
                    disabled={busy}
                    onClick={() => apply(!info.enabled, info.clusters)}
                  >
                    {info.enabled ? 'Disable extension' : 'Enable extension'}
                  </Button>
                )}
              </div>
              {info.enabled && (
                <>
                  <div className="line infra-bar">
                    <h2>
                      Clusters <small>{info.clusters.length || (info.managed ? 1 : 0)}</small>
                    </h2>
                    {!info.managed && (
                      <Button
                        variant="pill"
                        className="end"
                        disabled={busy || info.clusters.length >= 8}
                        onClick={() => edit(info.clusters.length)}
                      >
                        Add cluster
                      </Button>
                    )}
                  </div>
                  {info.managed && (
                    <Button variant="action" onClick={() => edit(0)}>
                      View managed connection
                    </Button>
                  )}
                  {!info.managed && !info.clusters.length && (
                    <small>
                      Add a Kubernetes context and namespace to discover services. You can connect up to eight
                      pairs.
                    </small>
                  )}
                  {info.clusters.map((s, i) => (
                    <div className="line infra-row" key={JSON.stringify([s.context, s.namespace])}>
                      <TwoToneIcon {...workspaceGlyphs.infrastructure} size="auto" />
                      <div>
                        <strong>
                          {s.context} / {s.namespace}
                        </strong>
                        <small>
                          {s.environment} · {status(details(info, i))}
                        </small>
                        <small>
                          {[
                            'Kubernetes',
                            s.argoNamespace && 'Argo CD',
                            s.metricsUrl && 'VictoriaMetrics',
                            s.investigation.ingress && 'Ingress',
                            s.investigation.gateway && 'Gateway API',
                            s.investigation.logs?.provider,
                            s.investigation.traces?.provider,
                            s.investigation.aws && 'AWS',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </div>
                      <Button
                        variant="pill"
                        className="end"
                        aria-label={'Manage ' + s.context + ' / ' + s.namespace}
                        disabled={busy}
                        onClick={() => edit(i)}
                      >
                        Manage
                      </Button>
                    </div>
                  ))}
                  <div className="line infra-bar">
                    <div>
                      <h2>Grafana</h2>
                      <small>
                        Shared alert feed. For repeated namespaces, include a cluster label matching the
                        Kubernetes context.
                      </small>
                    </div>
                    <Button variant="pill" className="end" onClick={openGrafana}>
                      {grafana ? 'Manage Grafana' : 'Set up Grafana'}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      ) : (
        visible && (
          <div className="line ic-infrastructure">
            <TwoToneIcon {...workspaceGlyphs.infrastructure} size="auto" />
            <div>
              Infrastructure
              <small>
                {info
                  ? info.clusters.length > 1
                    ? info.clusters.length + ' cluster connections'
                    : status(info)
                  : error
                    ? 'Setup unavailable'
                    : 'Checking connection…'}
              </small>
            </div>
            <Anchor className="quiet end" href="#/infrastructure?view=integrations">
              Open extension
            </Anchor>
            {info && info.clusters.length <= 1 && (info.enabled || !connected) && (
              <Button variant="pill" aria-haspopup="dialog" onClick={() => edit(0)}>
                {connected ? 'Manage infrastructure' : 'Connect infrastructure'}
              </Button>
            )}
          </div>
        )
      )}
      {open && (
        <Modal
          title="Infrastructure"
          busy={busy}
          onClose={() => {
            remember(undefined)
            show(false)
          }}
        >
          {error && <p role="alert">{error}</p>}
          {!info ? (
            error ? (
              <Button
                variant="pill"
                onClick={() => {
                  fail('')
                  retry(attempt + 1)
                }}
              >
                Retry
              </Button>
            ) : (
              <LoadingIndicator block label="Loading settings" />
            )
          ) : (
            <Settings
              key={info.version}
              info={details(info, index)}
              busy={busy}
              save={save}
              grafana={grafana}
              initial={pendingDraft?.version === info.version ? pendingDraft.draft : undefined}
              openGrafana={(draft) => {
                remember({ version: info.version, draft })
                show(false)
                openGrafana()
              }}
            />
          )}
        </Modal>
      )}
    </>
  )
}

const sections = ['Cluster', 'Telemetry', 'AWS'] as const
const defaults: InfrastructureSettings = {
  investigation: { ingress: false, gateway: false, logs: null, traces: null, aws: null },
  context: '',
  namespace: '',
  environment: 'Production',
  argoNamespace: null,
  metricsUrl: null,
  paused: false,
  registerServices: true,
}
function Settings({
  info,
  busy,
  save,
  grafana,
  openGrafana,
  initial,
}: Pick<Props, 'grafana'> & {
  openGrafana: (draft: InfrastructureSettings) => void
  initial?: InfrastructureSettings
  info: InfrastructureConnection
  busy: boolean
  save: (next: InfrastructureSettings | null) => void
}) {
  const { setup } = info
  const [tab, choose] = useState<(typeof sections)[number]>('Cluster')
  const [draft, set] = useState(initial ?? setup ?? defaults)
  const { reveal, update } = useControlMotion()
  const sourceProps = {
    busy,
    value: draft.investigation,
    change: (investigation: InfrastructureSettings['investigation']) => set({ ...draft, investigation }),
  }
  const next = {
    ...draft,
    context: draft.context.trim(),
    namespace: draft.namespace.trim(),
    argoNamespace: draft.argoNamespace?.trim() || null,
    metricsUrl: draft.metricsUrl?.trim() || null,
  }
  // Polls return new object identities even when the nested source settings are unchanged.
  const changed = setup && JSON.stringify(next) !== JSON.stringify(setup)
  function field(
    key: 'context' | 'namespace' | 'argoNamespace' | 'metricsUrl',
    name: string,
    placeholder: string,
  ) {
    return (
      <Field>
        {name}
        <Input
          autoComplete="off"
          placeholder={placeholder}
          disabled={busy}
          value={draft[key] ?? ''}
          onChange={(e) => set({ ...draft, [key]: e.target.value })}
        />
      </Field>
    )
  }
  return (
    <motion.div {...reveal} className="ic-setup ic-discovery">
      {(info.managed || setup) && (
        <div role="status">
          <strong>{status(info)}</strong>
          {info.status === 'ready' && (
            <p>
              {count(info.workloads, 'workload')} ·{' '}
              {count(info.applications, 'Argo CD match', 'Argo CD matches')} · {count(info.gaps, 'gap')} ·
              Updated {new Date(info.at!).toLocaleTimeString()}
            </p>
          )}
          {info.status === 'unavailable' && (
            <p>
              Check the API’s kubectl context, namespace and read access. Discovery supports up to 100
              services.
            </p>
          )}
          {!!info.sources?.length && (
            <p>{info.sources.map((s) => s.name + ' (' + s.count + ')').join(' · ')}</p>
          )}
          {!!info.missing?.length && <p>Missing data from {info.missing.join(', ')}</p>}
        </div>
      )}
      {!info.managed && (
        <Switcher
          fit
          label="Infrastructure sources"
          value={tab}
          options={sections}
          onChange={choose}
          panelId="ic-infra-source"
        />
      )}
      <motion.div {...update} key={tab} id="ic-infra-source" role="tabpanel" aria-label={tab}>
        {tab === 'Telemetry' ? (
          <Telemetry {...sourceProps} />
        ) : tab === 'AWS' ? (
          <AwsSources {...sourceProps} />
        ) : (
          <>
            {!info.managed && (
              <>
                <h3>Kubernetes</h3>
                <p>Span reads Services and Deployments every minute using kubectl on the API host.</p>
                <div className="ic-credentials">
                  {field('context', 'Kubernetes context', 'Context name')}
                  {field('namespace', 'Namespace', 'shop')}
                  <Field>
                    Environment
                    <Select<string>
                      disabled={busy}
                      label="Environment"
                      value={draft.environment}
                      options={['Production', 'Staging', 'Development'].map((value) => ({
                        value,
                        label: value,
                      }))}
                      onChange={(environment) => set({ ...draft, environment })}
                    />
                  </Field>
                </div>
                <h3>
                  Deployment and metrics <small>Optional</small>
                </h3>
                <div className="ic-credentials">
                  {field('argoNamespace', 'Argo CD namespace', 'argocd')}
                  {field('metricsUrl', 'VictoriaMetrics URL', 'http://127.0.0.1:8428')}
                </div>
                <p>
                  Use a local metrics proxy or the HTTPS URL configured on the API. Leave credentials out of
                  the URL.
                </p>
              </>
            )}
            <div className="line">
              <h3>Grafana alerts</h3>
              <Button variant="pill" className="end" disabled={busy} onClick={() => openGrafana(draft)}>
                {grafana ? 'Manage Grafana' : 'Set up Grafana'}
              </Button>
            </div>
            <p>Sync alert state and service labels to Insights for the same cluster.</p>
          </>
        )}
      </motion.div>
      {!info.managed && (
        <>
          {(tab === 'Cluster' || !setup) && (
            <div className="ic-registration">
              <strong>Automatic service registration</strong>
              <p>
                Span adds new services to the catalog. If ownership labels are missing or disagree, the owner
                is Unassigned. Disconnecting keeps your catalog and edits.
              </p>
            </div>
          )}
          <div className="line ic-discovery-actions">
            {setup && (
              <>
                <Button variant="action" disabled={busy} onClick={() => save(null)}>
                  Disconnect
                </Button>
                <Button
                  variant="action"
                  disabled={busy || !!changed}
                  onClick={() => save({ ...setup, paused: !setup.paused })}
                >
                  {setup.paused ? 'Resume' : 'Pause'}
                </Button>
              </>
            )}
            {(!setup?.paused || changed) && (
              <Button
                variant="primary"
                className="end"
                disabled={busy || !next.context || !next.namespace}
                onClick={() => save(next)}
              >
                {busy
                  ? 'Saving…'
                  : !setup
                    ? 'Enable discovery'
                    : changed
                      ? setup.paused
                        ? 'Save settings'
                        : 'Save and sync'
                      : 'Sync now'}
              </Button>
            )}
          </div>
        </>
      )}
    </motion.div>
  )
}

import { useState } from 'react'
import { Button, Panel, Anchor } from '../../design-system/primitives'
import { useApps } from '../workspace/appsClient'
import type { Feed } from '../workspace/appConnections'
import type { SummaryProps } from '../contracts'

export function AlertFeed({ items, create }: Pick<SummaryProps, 'items' | 'create'>) {
  const { data, offline } = useApps<Feed>('/feeds/insights')
  const [show, toggle] = useState(false)
  const alerts = (['pagerduty', 'grafana', 'sentry', 'datadog'] as const).flatMap(
    (key) =>
      data?.[key]?.rows.map((row) => ({
        ...row,
        source: { grafana: 'Grafana', pagerduty: 'PagerDuty', sentry: 'Sentry', datadog: 'Datadog' }[key],
      })) ?? [],
  )
  if (!alerts.length) return null
  return (
    <Panel className="ops-block">
      <Button variant="quiet" aria-expanded={show} onClick={() => toggle(!show)}>
        Connected alerts · {alerts.length} {offline ? '· Offline' : ''}
      </Button>
      {show && <small>Confirm service, time and severity before saving an incident.</small>}
      {show &&
        alerts.map((row, n) => {
          const saved = row.url && items.find((x) => x.incident?.url === row.url)
          return (
            <div className="line" key={n}>
              <span className="clip">
                {row.source} · {row.title}
              </span>
              {saved ? (
                <Anchor className="pill end" href={'#/incidents/' + saved.id}>
                  View incident
                </Anchor>
              ) : (
                <Button
                  variant="pill"
                  className="end"
                  onClick={() =>
                    create('incident', {
                      title: row.title,
                      body: [row.detail, row.body].filter(Boolean).join('\n'),
                      incident: {
                        environment: 'Production',
                        serviceId: '',
                        severity: 'SEV2',
                        at: Date.now(),
                        url: row.url || undefined,
                      },
                    })
                  }
                >
                  Review incident
                </Button>
              )}
            </div>
          )
        })}
    </Panel>
  )
}

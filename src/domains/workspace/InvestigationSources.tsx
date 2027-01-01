import { Button, Checkbox, Field, Input, Select } from '../../design-system'
import type { InvestigationSources } from './repository'

type Props = { value: InvestigationSources; change: (next: InvestigationSources) => void; busy: boolean }

const ports = { VictoriaLogs: 9428, Loki: 3100, Tempo: 3200, Jaeger: 16686 }
export function Telemetry({ value, change, busy }: Props) {
  function reader(key: 'logs' | 'traces', label: string, providers: string[]) {
    const reader = value[key]
    return (
      <div className="ic-credentials">
        <Field>
          {label}
          <Select<string>
            label={label}
            disabled={busy}
            value={reader?.provider ?? 'Off'}
            options={['Off', ...providers].map((value) => ({ value, label: value }))}
            onChange={(provider) =>
              change({
                ...value,
                [key]: provider === 'Off' ? null : { provider, url: '', entryService: null },
              })
            }
          />
        </Field>
        {reader && (
          <Field>
            {reader.provider} URL
            <Input
              autoComplete="off"
              disabled={busy}
              value={reader.url}
              placeholder={'http://127.0.0.1:' + ports[reader.provider]}
              onChange={(e) => change({ ...value, [key]: { ...reader, url: e.target.value.trim() } })}
            />
          </Field>
        )}
        {reader?.provider === 'Jaeger' && (
          <Field>
            Entry service
            <Input
              disabled={busy}
              value={reader.entryService ?? ''}
              placeholder="checkout"
              onChange={(e) =>
                change({ ...value, [key]: { ...reader, entryService: e.target.value.trim() } })
              }
            />
          </Field>
        )}
      </div>
    )
  }
  return (
    <>
      <h3>Logs and distributed traces</h3>
      <p>
        Check the last five minutes for error logs, failed spans and calls between services. Span keeps counts
        and service links only.
      </p>
      {reader('logs', 'Log source', ['VictoriaLogs', 'Loki'])}
      {reader('traces', 'Trace source', ['Tempo', 'Jaeger'])}
      <p>Use a local proxy or the HTTPS URL configured on the API. Keep credentials out of URLs.</p>
      <h3 className="ic-source-title">Kubernetes routing</h3>
      <Field className="line ic-setup-option">
        <Checkbox
          disabled={busy}
          checked={value.ingress}
          onChange={(e) => change({ ...value, ingress: e.target.checked })}
        />
        Ingress and ready endpoints
      </Field>
      <Field className="line ic-setup-option">
        <Checkbox
          disabled={busy}
          checked={value.gateway}
          onChange={(e) => change({ ...value, gateway: e.target.checked })}
        />
        Gateway API HTTPRoutes
      </Field>
      <p>Uses the context and namespace selected under Cluster.</p>
    </>
  )
}

const emptyResource = { service: '', kind: 'RDS', name: '' }
export function AwsSources({ value, change, busy }: Props) {
  const aws = value.aws
  function update(resources: (typeof emptyResource)[]) {
    if (aws) change({ ...value, aws: { ...aws, resources } })
  }
  return (
    <>
      <Field className="line ic-setup-option">
        <Checkbox
          disabled={busy}
          checked={!!aws}
          onChange={(e) =>
            change({
              ...value,
              aws: e.target.checked
                ? { region: '', profile: '', account: '', resources: [emptyResource] }
                : null,
            })
          }
        />
        Check AWS resource health
      </Field>
      <p>
        Use an existing read-only AWS CLI profile on the API host. Span checks the account before reading
        mapped resources.
      </p>
      {aws && (
        <>
          <div className="ic-credentials">
            {(['profile', 'region', 'account'] as const).map((key, i) => (
              <Field key={key}>
                {['Profile', 'Region', 'Account ID'][i]}
                <Input
                  disabled={busy}
                  value={aws[key]}
                  autoComplete="off"
                  placeholder={['readonly', 'us-east-1', '12 digits'][i]}
                  onChange={(e) => change({ ...value, aws: { ...aws, [key]: e.target.value.trim() } })}
                />
              </Field>
            ))}
          </div>
          <h3 className="ic-source-title">Service mappings</h3>
          {aws.resources.map((r, i) => {
            const patch = (part: Partial<typeof r>) =>
              update(aws.resources.map((v, j) => (j === i ? { ...r, ...part } : v)))
            return (
              <div className="ic-aws-row" key={i}>
                <div className="ic-credentials">
                  <Field>
                    Kubernetes Service
                    <Input
                      disabled={busy}
                      value={r.service}
                      placeholder="checkout"
                      onChange={(e) => patch({ service: e.target.value.trim() })}
                    />
                  </Field>
                  <Field>
                    Resource
                    <Select<string>
                      label={'AWS resource ' + (i + 1)}
                      disabled={busy}
                      value={r.kind}
                      options={[
                        { value: 'RDS', label: 'RDS instance' },
                        { value: 'EKS', label: 'EKS cluster' },
                        { value: 'ELB', label: 'ELB target group' },
                      ]}
                      onChange={(kind) => patch({ kind, name: '' })}
                    />
                  </Field>
                  <Field>
                    {r.kind === 'ELB'
                      ? 'Target group ARN'
                      : r.kind === 'EKS'
                        ? 'Cluster name'
                        : 'DB identifier'}
                    <Input
                      disabled={busy}
                      value={r.name}
                      onChange={(e) => patch({ name: e.target.value.trim() })}
                    />
                  </Field>
                </div>
                {aws.resources.length > 1 && (
                  <Button
                    variant="action"
                    disabled={busy}
                    onClick={() => update(aws.resources.filter((_, j) => i !== j))}
                  >
                    Remove mapping
                  </Button>
                )}
              </div>
            )
          })}
          <Button
            variant="pill"
            disabled={busy || aws.resources.length >= 12}
            onClick={() => update([...aws.resources, emptyResource])}
          >
            Add resource
          </Button>
        </>
      )}
    </>
  )
}

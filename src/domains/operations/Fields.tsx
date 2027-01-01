import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { motion } from 'motion/react'
import {
  Anchor,
  DatePicker,
  Field,
  Input,
  MultiSelect,
  Select,
  TimePicker,
} from '../../design-system/primitives'
import { dateKey } from '../../design-system/dates'
import { useControlMotion } from '../../design-system/motion'
import type { FieldProps } from '../contracts'
import { environments, outcomes, severities, tiers, type Deployment, type Incident } from './domain'

export const options = <T extends string>(values: readonly T[]) =>
  values.map((value) => ({ value, label: value }))

function Moment({
  label,
  value,
  base,
  change,
  required = false,
}: {
  label: string
  value?: number
  base: number
  change: (v?: number) => void
  required?: boolean
}) {
  const date = new Date(value ?? base)
  const day = dateKey(date)
  const clock = date.toTimeString().slice(0, 5)
  return (
    <div className="em-field">
      {label}
      <div className="line ops-time">
        <DatePicker
          label={label + ' date'}
          value={value ? day : ''}
          required={required}
          onChange={(v) => change(v ? new Date(v + 'T' + clock).getTime() : undefined)}
        />
        <TimePicker
          label={label + ' time'}
          value={value ? clock : ''}
          required={required}
          onChange={(v) => change(v ? new Date(day + 'T' + v).getTime() : undefined)}
        />
      </div>
    </div>
  )
}
export function Fields({ item, items, update }: FieldProps) {
  const { reveal } = useControlMotion()
  const services = items
    .filter((r) => r.service && r.id !== item.id)
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((r) => ({ value: r.id, label: r.title }))
  const { service: s, deployment: d, incident: i } = item
  if (s)
    return (
      <>
        <Field className="em-field">
          Owning team
          <Input
            required
            maxLength={120}
            placeholder="Platform"
            value={s.teamName}
            onChange={(e) => update({ service: { ...s, teamName: e.target.value } })}
          />
        </Field>
        <div className="em-field">
          Tier
          <Select<typeof s.tier>
            label="Tier"
            options={options(tiers)}
            value={s.tier}
            onChange={(tier) => update({ service: { ...s, tier } })}
          />
        </div>
        {(['repository', 'runbook'] as const).map((k) => (
          <Field className="em-field" key={k}>
            {k === 'repository' ? 'Repository' : 'Runbook'}
            <Input
              type="url"
              placeholder="https://"
              value={s[k] ?? ''}
              onChange={(e) => update({ service: { ...s, [k]: e.target.value || undefined } })}
            />
          </Field>
        ))}
        {!!services.length && (
          <div className="em-field em-wide">
            Depends on
            <MultiSelect
              label="Select services"
              icon={<TwoToneIcon {...workspaceGlyphs.services} size={16} />}
              value={s.dependencies ?? []}
              options={services}
              onChange={(dependencies) => update({ service: { ...s, dependencies } })}
            />
          </div>
        )}
      </>
    )
  const event = d ?? i!
  const deploy = (patch: Partial<Deployment>) => update({ deployment: { ...d!, ...patch } })
  const incident = (patch: Partial<Incident>) => update({ incident: { ...i!, ...patch } })
  const service = items.find((r) => r.id === event.serviceId)?.service
  function switchScope(patch: Partial<Pick<Deployment, 'serviceId' | 'environment'>>) {
    if (!d) return incident({ ...patch, causedBy: undefined })
    if (!patch.serviceId) return deploy({ ...patch, fixes: undefined })
    const target = items.find((r) => r.id === patch.serviceId && r.service)
    update({ projectId: target?.projectId ?? '', deployment: { ...d, ...patch, fixes: undefined } })
  }
  const eligible = items.filter((r) => {
    if (r.id === (d?.fixes ?? i?.causedBy)) return true
    const related = d ? r.incident : r.deployment
    return (
      related &&
      related.serviceId === event.serviceId &&
      related.environment === event.environment &&
      related.at <= event.at &&
      r.deployment?.outcome !== 'Pipeline failed' &&
      r.incident?.causedBy !== item.id &&
      r.deployment?.fixes !== item.id
    )
  })
  return (
    <>
      <div className="em-field">
        Service
        <Select<string>
          label="Select service"
          options={services}
          value={event.serviceId}
          onChange={(serviceId) => switchScope({ serviceId })}
        />
      </div>
      <div className="em-field">
        Environment
        <Select<typeof event.environment>
          label="Environment"
          options={options(environments)}
          value={event.environment}
          onChange={(environment) => switchScope({ environment })}
        />
      </div>
      {d && service && (
        <div className="em-wide service-context">
          {service.teamName}
          {service.repository && (
            <>
              {' '}
              ·{' '}
              <Anchor href={service.repository} target="_blank" rel="noreferrer">
                {service.repository}
              </Anchor>
            </>
          )}
        </div>
      )}
      <Moment
        label={i ? 'Started' : d?.outcome === 'Pipeline failed' ? 'Failed at' : 'Deployed at'}
        value={event.at}
        base={event.at}
        required
        change={(at) => at && (d ? deploy({ at }) : incident({ at }))}
      />
      {d && (
        <>
          <div className="em-field">
            Outcome
            <Select<Deployment['outcome']>
              label="Outcome"
              options={options(outcomes)}
              value={d.outcome}
              onChange={(outcome) =>
                deploy({
                  outcome,
                  fixes: outcome === 'Pipeline failed' ? undefined : d.fixes,
                  recoveredAt: ['Deployed', 'Pipeline failed'].includes(outcome) ? undefined : d.recoveredAt,
                })
              }
            />
          </div>
          <Moment
            label="Committed at"
            base={event.at}
            value={d.committedAt}
            change={(committedAt) => deploy({ committedAt })}
          />
          <Field className="em-field">
            Revision
            <Input
              placeholder="Merge SHA, #PR or version"
              maxLength={120}
              value={d.revision ?? ''}
              onChange={(e) => deploy({ revision: e.target.value || undefined })}
            />
          </Field>
          {['Intervention required', 'Rolled back'].includes(d.outcome) && (
            <motion.div {...reveal}>
              <Moment
                label="Service restored"
                value={d.recoveredAt}
                base={event.at}
                change={(recoveredAt) => deploy({ recoveredAt })}
              />
            </motion.div>
          )}
        </>
      )}
      {i && (
        <>
          <div className="em-field">
            Severity
            <Select<Incident['severity']>
              label="Severity"
              options={options(severities)}
              value={i.severity}
              onChange={(severity) => incident({ severity })}
            />
          </div>
          <Moment
            label="Resolved at"
            value={i.resolvedAt}
            base={event.at}
            change={(resolvedAt) => incident({ resolvedAt })}
          />
        </>
      )}
      {d?.outcome !== 'Pipeline failed' && (
        <div className="em-field">
          {d ? 'Remediates incident' : 'Caused by deployment'}
          <Select<string>
            label={d ? 'Remediates incident' : 'Caused by deployment'}
            value={d?.fixes ?? i?.causedBy ?? ''}
            options={[
              { value: '', label: 'None' },
              ...eligible.map((r) => ({ value: r.id, label: r.title })),
            ]}
            onChange={(id) =>
              d ? deploy({ fixes: id || undefined }) : incident({ causedBy: id || undefined })
            }
          />
        </div>
      )}
      <Field className="em-field">
        {d ? 'Pipeline URL' : 'Incident URL'}
        <Input
          type="url"
          placeholder="https://"
          value={event.url ?? ''}
          onChange={(e) => {
            const url = e.target.value || undefined
            d ? deploy({ url }) : incident({ url })
          }}
        />
      </Field>
    </>
  )
}

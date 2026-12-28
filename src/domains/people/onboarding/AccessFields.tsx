import { Field, Input, Select } from '../../../design-system/primitives'
import type { Access } from './model'
import { connections, providers, type Binding } from './provisioning'

type Props = { access: Access; template?: boolean; change: (fields: Partial<Access>) => void }
export function AccessFields({ access, template, change }: Props) {
  const b = access.binding
  const provider = b?.provider ?? 'Manual'
  function select(p: Binding['provider'] | 'Manual') {
    if (p === provider) return
    if (p === 'Manual') change({ binding: undefined, level: '' })
    else change({ binding: { provider: p, account: '', target: '' }, level: connections[p].levels[0] })
  }
  return (
    <>
      <div className="em-field">
        Integration
        <Select
          label="Access integration"
          value={provider}
          options={(['Manual', ...providers] as const).map((value) => ({ value, label: value }))}
          onChange={select}
        />
      </div>
      {!b ? (
        <Field className="em-field">
          Access level
          <Input
            maxLength={160}
            placeholder="e.g. Repository read"
            value={access.level}
            onChange={(e) => change({ level: e.target.value })}
          />
        </Field>
      ) : (
        <>
          <Field className="em-field">
            {connections[b.provider].destination}
            <Input
              value={b.target}
              required
              maxLength={160}
              placeholder={connections[b.provider].example}
              onChange={(e) => change({ binding: { ...b, target: e.target.value.trim() } })}
            />
          </Field>
          {!template && (
            <Field className="em-field">
              {connections[b.provider].identity}
              <Input
                value={b.account}
                maxLength={80}
                placeholder="Link an existing account"
                onChange={(e) => change({ binding: { ...b, account: e.target.value.trim() } })}
              />
            </Field>
          )}
          <div className="em-field">
            Access level
            <Select
              label="Access level"
              options={connections[b.provider].levels.map((value) => ({ value, label: value }))}
              value={access.level}
              onChange={(level) => change({ level })}
            />
          </div>
          {template && (
            <small>Link each hire’s account and approve access individually in Access setup or Team.</small>
          )}
        </>
      )}
    </>
  )
}

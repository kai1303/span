import { Field, Notice, Toggle } from '../../design-system'
import { example } from './repository'
import type { Permissions } from './studioFeatures'

const labels = {
  knowledge: 'Include knowledge',
  memory: 'Include memory',
  workspace: 'Allow Span MCP requests',
  delegation: 'Allow delegation',
}

export function StudioPermissions({
  permissions,
  change,
  codex,
  tools,
  grant,
  disabled,
}: {
  permissions: Permissions
  change: (next: Permissions) => void
  codex: boolean
  tools: boolean
  grant: (on: boolean) => void
  disabled: boolean
}) {
  return (
    <>
      <strong>Profile permissions</strong>
      {(Object.keys(labels) as (keyof Permissions)[]).map((key) => (
        <Field key={key} className="line">
          <Toggle
            checked={permissions[key]}
            disabled={disabled}
            onChange={(e) => change({ ...permissions, [key]: e.target.checked })}
          />
          {labels[key]}
        </Field>
      ))}
      <small>
        Save the profile to keep these settings. Delegation requires reviewing the excerpt and sending it to
        another saved agent. File tools stay off.
      </small>
      <strong>One-time access</strong>
      <Field className="line">
        <Toggle
          checked={tools}
          disabled={disabled || example || !codex || !permissions.workspace}
          onChange={(e) => grant(e.target.checked)}
        />
        Span MCP for the next test
      </Field>
      <small>
        Codex can look up public workspace records and knowledge for this test. Suites and delegated requests
        always run with tools off.
      </small>
      {example ? (
        <Notice>Tools are off in examples.</Notice>
      ) : (
        !codex && <Notice>Choose Codex to use Span MCP.</Notice>
      )}
    </>
  )
}

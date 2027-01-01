import { Select } from '../../design-system'
import { environments } from './domain'
import { keyOf, nameOf, type infrastructureScope } from './infrastructureScope'
import type { Topology } from './infrastructure'

export function InfrastructureFilters({
  scope,
  change,
}: {
  scope: ReturnType<typeof infrastructureScope>
  change: (selected: Topology | null, environment: string) => void
}) {
  const { environment, choices, selected, key } = scope
  return (
    <>
      <Select<string>
        label="Filter environment"
        value={environment}
        options={[
          { label: 'All environments', value: '' },
          ...environments.map((value) => ({ value, label: value })),
        ]}
        onChange={(e) => change(null, e)}
      />
      <Select<string>
        label="Filter cluster"
        value={key ?? ''}
        options={[
          { label: 'All clusters', value: '' },
          ...(key && !selected ? [{ label: 'Unavailable cluster', value: key }] : []),
          ...choices.map((s) => ({ label: nameOf(s), value: keyOf(s) })),
        ]}
        onChange={(value) => change(choices.find((s) => keyOf(s) === value) ?? null, environment)}
      />
    </>
  )
}

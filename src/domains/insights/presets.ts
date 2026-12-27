import type { RecordItem } from '../../workspace.ts'

const options = [
  ['Delivery', 'Cycle time', 'days', true],
  ['Delivery', 'Deployment frequency', '/week', false],
  ['Delivery', 'Lead time', 'days', true],
  ['Delivery', 'Delivery predictability', '%', false],
  ['Quality', 'Change failure rate', '%', true],
  ['Quality', 'Defect rate', '%', true],
  ['Quality', 'Escaped defects', '', true],
  ['Reliability', 'Recovery time', 'min', true],
  ['Reliability', 'Availability', '%', false],
  ['Reliability', 'Incident count', '', true],
  ['Reliability', 'SLO attainment', '%', false],
  ['Business', 'Payment success', '%', false],
  ['Business', 'Conversion', '%', false],
  ['Business', 'Adoption', '%', false],
] as const

export const presets = options.map(([group, title, unit, lower]) => ({
  label: group + ' · ' + title,
  value: title,
  group,
  lower,
  fields: {
    title,
    unit,
    category: 'Lagging',
    labels: ['Metric: ' + group, lower ? 'Target: Lower' : 'Target: Higher'],
  } satisfies Partial<RecordItem>,
}))

export const matchingPreset = (item: RecordItem) =>
  presets.find((p) => p.value.toLowerCase() === item.title.trim().toLowerCase())

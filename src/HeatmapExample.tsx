import { useState } from 'react'
import { Box } from 'lucide-react'
import { IsometricHeatmap, Panel, Select } from './design-system'
import { moveDay } from './design-system/dates'
import { today } from './galleryData'

const history = Array.from({ length: 84 }, (_, i) => ({
  date: moveDay(today, i - 83),
  value: i % 7 === 1 ? 0 : ((i * 17 + i * i * 3) % 11) + (i % 19 === 0 ? 9 : 0),
}))
const subjects = [
  'Payment retry',
  'Release checks',
  'Cache policy',
  'Request tracing',
  'Mobile sync',
  'Query plan',
]
function reviewDetails(date: string) {
  const n = history.find((d) => d.date === date)?.value ?? 0
  return Array.from({ length: n }, (_, i) => ({
    label: subjects[i % subjects.length],
    caption: 'Pull request #' + (820 + i + Number(date.slice(-2)) * 10),
    value: i % 3 === 0 ? 'Revised' : 'Approved',
  }))
}
const tones = ['lavender', 'emerald', 'amber'] as const
export function HeatmapExample() {
  const [tone, setTone] = useState<(typeof tones)[number]>('lavender')
  return (
    <Panel id="isometric-heatmap" className="pane" style={{ padding: '0 22px 16px' }}>
      <div className="line lib-head">
        <Box />
        <h2>Isometric heatmap</h2>
        <Select
          label="Palette"
          value={tone}
          options={tones.map((value) => ({ value, label: value }))}
          onChange={setTone}
          className="end"
        />
      </div>
      <IsometricHeatmap
        label="Review activity"
        endDate={today}
        data={history}
        palette={tone}
        unit=" reviews"
        details={reviewDetails}
      />
    </Panel>
  )
}

import { LevelWheel, RadarChart, RadarPair } from './design-system'

const axes = [
  'Expertise',
  'Design',
  'Quality',
  'Problem solving',
  'Ownership',
  'Delivery',
  'Communication',
  'Leadership',
  'Impact',
  'Operations',
]
const manager = [4, 3, 4, 4, 3, 3, 3, 2, 3, 3]
const self = [4, 4, 4, 4, 4, 3, 4, 3, 3, 4]

export function RadarExample() {
  return (
    <>
      <div id="radar-pair-preview" className="line lib-head">
        <h2>Synchronized radars</h2>
      </div>
      <RadarPair
        label="Sample paired ratings"
        axes={axes}
        max={5}
        initialAxis={7}
        series={[
          { label: 'Self', values: self },
          { label: 'Manager', values: manager },
        ]}
        detail={() => (
          <span>
            Staff target <b>4</b>
          </span>
        )}
      />
      <div id="level-wheel-preview" className="line lib-head">
        <h2>Segmented skill wheel</h2>
      </div>
      <LevelWheel
        label="Sample skill wheel"
        levelsLabel="Manager level"
        markerLabel="Self rating"
        summary={{ value: '3/10', caption: 'at target' }}
        axes={axes.map((label, i) => ({
          label,
          value: manager[i],
          marker: self[i],
          reading: { value: String(manager[i] - 4), caption: 'vs target' },
        }))}
      />
      <div id="radar-preview" className="line lib-head">
        <h2>Competency comparison</h2>
      </div>
      <RadarChart
        label="Sample assessment"
        max={5}
        axes={axes}
        series={[
          { label: 'Self', values: [4, 4, 5, 4, 3, 4, 3, 2, 4, 4], color: 'var(--accent-icon)' },
          { label: 'Manager', values: [4, 3, 4, 3, 4, 3, 3, 2, 3, 5], color: 'var(--positive)', solid: true },
          { label: 'Staff', values: Array(10).fill(4), color: 'var(--muted)', dashed: true },
        ]}
      />
    </>
  )
}

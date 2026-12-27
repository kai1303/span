import { Boxes, ChartNoAxesColumn, ChartArea, ChartPie, Network, PanelsTopLeft } from 'lucide-react'
import { Panel, StackedBar3D, Area3D, Donut3D, Network3D, Treemap3D } from './design-system'
import './spatial-examples.css'

const weekly = [
  [10, 4, 3],
  [13, 7, 4],
  [8, 6, 2],
  [17, 3, 5],
  [12, 5, 3],
  [16, 9, 2],
  [14, 6, 5],
].map(([features, fixes, ops], i) => ({ label: 'W' + (i + 1), values: { features, fixes, ops } }))
const areas = [
  { label: 'Platform', data: [9, 14, 11, 18, 13, 15, 21, 16, 24, 22] },
  { label: 'Mobile', data: [7, 8, 13, 8, 14, 12, 16, 11, 17, 12] },
  { label: 'Payments', data: [3, 5, 4, 7, 5, 10, 6, 8, 5, 9] },
].map(({ label, data }) => ({ id: label, label, points: data.map((y, i) => ({ x: i + 1, y })) }))
const nodes = ['API', 'Identity', 'Checkout', 'Ledger', 'Launch'].map((label) => ({ id: label, label }))
const edges = [
  ['API', 'Checkout'],
  ['Identity', 'Checkout'],
  ['API', 'Ledger'],
  ['Checkout', 'Launch'],
  ['Ledger', 'Launch'],
].map(([from, to]) => ({ from, to }))
const allocations = ['Cloud', 'Tools', 'Security', 'Data', 'Training', 'Support'].map((label, i) => ({
  id: label,
  label,
  value: [36, 24, 15, 12, 8, 5][i],
}))
export function SpatialExamples() {
  return (
    <div id="spatial-charts">
      <div className="line lib-head">
        <Boxes />
        <h2>3D charts</h2>
        <small className="end">Drag to rotate · Scroll to zoom · Select to inspect</small>
      </div>
      <div className="sp-gallery">
        <Panel className="pane">
          <h2 className="line">
            <ChartNoAxesColumn />
            Stacked bar
          </h2>
          <StackedBar3D
            label="Weekly delivery"
            data={weekly}
            series={[
              { key: 'features', label: 'Features' },
              { key: 'fixes', label: 'Fixes' },
              { key: 'ops', label: 'Operations' },
            ]}
          />
        </Panel>
        <Panel id="donut-preview" className="pane">
          <h2 className="line">
            <ChartPie />
            Donut
          </h2>
          <Donut3D
            label="Delivery health"
            data={[
              { label: 'On track', value: 18, color: 'var(--positive)' },
              { label: 'At risk', value: 7, color: 'var(--warning)' },
              { label: 'Off track', value: 4, color: 'var(--negative)' },
            ]}
          />
        </Panel>
        <Panel id="area-preview" className="pane">
          <h2 className="line">
            <ChartArea />
            Area
          </h2>
          <Area3D label="Weekly releases" series={areas} formatX={(x) => 'W' + x} />
        </Panel>
        <Panel id="treemap-preview" className="pane">
          <h2 className="line">
            <PanelsTopLeft />
            Treemap
          </h2>
          <Treemap3D label="Budget allocation" data={allocations} unit="k" />
        </Panel>
        <Panel id="network-preview" className="pane">
          <h2 className="line">
            <Network />
            Network graph
          </h2>
          <Network3D label="Launch dependencies" nodes={nodes} edges={edges} height={275} />
        </Panel>
      </div>
    </div>
  )
}

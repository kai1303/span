import { memo, useEffect, useRef, useState } from 'react'
import { Download, Check, Copy, Table2 } from 'lucide-react'
import { Tooltip } from '../primitives'
import { chartPng, downloadPng } from './charts/export'
import { CodeBlock, CopyButton } from './CodeBlock'
import { Plot } from './Plot'
import { parseAgentChart, parseAgentChartBlock, type AgentChartSpec, type AgentChartBlock } from './chart'
import './charts/charts.css'
function chartData({ series, data, xKey, nameKey }: AgentChartSpec) {
  const key = nameKey ?? xKey
  return [
    [key, ...series.map((s) => s.label)],
    ...data.map((row) => [row[key], ...series.map((s) => row[s.dataKey])]),
  ]
    .map((row) =>
      row
        .map((cell) => {
          if (typeof cell !== 'string') return cell
          const plain = cell.replace(/[\t\r\n]+/g, ' ')
          return /^\s*[=+@-]/.test(plain) ? "'" + plain : plain
        })
        .join('\t'),
    )
    .join('\n')
}

function ChartHeader({ chart }: { chart: AgentChartSpec }) {
  const header = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'busy' | 'copied' | 'copyError' | 'downloadError' | null>(null)
  useEffect(() => {
    if (status !== 'copied') return
    const timer = setTimeout(() => setStatus(null), 2000)
    return () => clearTimeout(timer)
  }, [status])

  async function exportChart(copy: boolean) {
    if (status === 'busy') return
    setStatus('busy')
    try {
      const render = () => chartPng(header.current!, <Plot chart={chart} />, chart.meta)
      if (copy) {
        // Safari requires the write itself to start inside the user gesture.
        if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error()
        const png = render()
        await Promise.all([png, navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])])
        setStatus('copied')
      } else {
        downloadPng(await render(), chart.meta.title)
        setStatus(null)
      }
    } catch {
      setStatus(copy ? 'copyError' : 'downloadError')
    }
  }

  return (
    <>
      <div className="ar-agent-chart-header" ref={header}>
        <strong>{chart.meta.title}</strong>
        <CopyButton icon={<Table2 />} label="Copy chart data" text={chartData(chart)} />
        <Tooltip
          variant="quiet"
          hint="Copy chart image"
          aria-label={status === 'copied' ? 'Copied' : 'Copy chart'}
          disabled={status === 'busy'}
          onClick={() => exportChart(true)}
        >
          {status === 'copied' ? <Check size={16} /> : <Copy size={16} />}
        </Tooltip>
        <Tooltip
          variant="quiet"
          hint="Download PNG"
          aria-label="Download PNG"
          disabled={status === 'busy'}
          onClick={() => exportChart(false)}
        >
          <Download size={16} />
        </Tooltip>
      </div>
      {status === 'copyError' && <small role="alert">Could not copy chart. Download the PNG instead.</small>}
      {status === 'downloadError' && <small role="alert">Could not download chart.</small>}
    </>
  )
}

// Revalidate saved responses as well as fragments coming directly from Markdown.
export const AgentChart = memo(function AgentChart({ source }: { source: string | AgentChartBlock }) {
  let chart: AgentChartSpec
  try {
    chart = typeof source === 'string' ? parseAgentChart(source) : parseAgentChartBlock(source).data.content
  } catch {
    return (
      <CodeBlock
        language="recharts-json"
        code={typeof source === 'string' ? source : JSON.stringify(source)}
      />
    )
  }
  return (
    <div className="ar-agent-chart">
      <ChartHeader key={typeof source === 'string' ? source : JSON.stringify(chart)} chart={chart} />
      <Plot chart={chart} />
      {chart.meta.footer && <div className="ar-agent-chart-footer">{chart.meta.footer}</div>}
    </div>
  )
})

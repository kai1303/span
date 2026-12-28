import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight'
import { Copy } from '@phosphor-icons/react/dist/csr/Copy'
import { FileText } from '@phosphor-icons/react/dist/csr/FileText'
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { PencilSimple } from '@phosphor-icons/react/dist/csr/PencilSimple'
import { PlugsConnected } from '@phosphor-icons/react/dist/csr/PlugsConnected'
import { Terminal } from '@phosphor-icons/react/dist/csr/Terminal'
import { Wrench } from '@phosphor-icons/react/dist/csr/Wrench'
import { motion } from 'motion/react'
import { useId, useState, type ReactNode } from 'react'
import { Button, Collapse } from '../primitives'
import { useControlMotion } from '../motion'
import { CopyButton } from './CodeBlock'
import { FileToolDetails } from './FileToolDetails'
import { groupSummary, toolSummary } from './toolSummary'
import type { AgentTool } from './response'

const icons = {
  shell: Terminal,
  read: FileText,
  edit: PencilSimple,
  preview: PencilSimple,
  connector: PlugsConnected,
  search: MagnifyingGlass,
  other: Wrench,
}
type Summary = ReturnType<typeof toolSummary>

function ToolToggle({ label, children, group }: { label: Summary; children: ReactNode; group?: boolean }) {
  const id = useId()
  const [open, toggle] = useState(false)
  const { reduced } = useControlMotion()
  const Icon = icons[label.kind]
  return (
    <div className="ar-tool" data-group={group || undefined}>
      <Button
        variant="quiet"
        className="ar-tool-toggle"
        aria-expanded={open}
        aria-controls={id}
        data-kind={label.kind}
        data-failed={label.failure === 'failed' || undefined}
        onClick={() => toggle(!open)}
      >
        <Icon aria-hidden size={15} />
        <span className="clip" data-running={(label.running && !open && !reduced) || undefined}>
          {label.shell ? (
            <>
              {label.shell.verb} {label.shell.title}
            </>
          ) : (
            label.text
          )}
        </span>
        <motion.span
          className="ar-caret"
          animate={{ rotate: open ? 90 : 0 }}
          transition={{ duration: reduced ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
        >
          <CaretRight size={12} aria-hidden />
        </motion.span>
      </Button>
      <div id={id}>
        <Collapse open={open} preserve={group} duration={0.18}>
          {group ? <div className="ar-tool-group">{children}</div> : children}
        </Collapse>
      </div>
    </div>
  )
}

type DetailsProps = { tool: AgentTool; label: Summary }

function outputPreview(output: string) {
  if (output.length <= 1200 && output.split('\n', 13).length <= 12) return output
  const head = output
    .slice(0, 300)
    .split('\n', 2)
    .join('\n')
    .replace(/[\uD800-\uDBFF]$/, '')
  const tail = output
    .slice(-600)
    .trimEnd()
    .split('\n')
    .slice(-5)
    .join('\n')
    .replace(/^[\uDC00-\uDFFF]/, '')
  return head + '\n…\n' + tail
}

function ShellDetails({ tool, label }: DetailsProps) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const output = tool.result
  const preview = output && outputPreview(output)
  const status = label.running
    ? 'Running'
    : (label.failure ?? (tool.outcome === 'success' ? 'Success' : 'Exit status unavailable'))
  const long = label.command.length > 120 || /[\r\n]/.test(label.command)
  const source = (
    <>
      <code tabIndex={long ? 0 : undefined}>
        <span aria-hidden="true">$ </span>
        {label.command}
      </code>
      {label.shell?.cwd && (
        <div className="ar-cwd" aria-label="Working directory">
          {label.shell.cwd}
        </div>
      )}
    </>
  )
  return (
    <div className="ar-shell">
      {label.command && (
        <div className="ar-command">
          {long ? (
            <details>
              <summary>Full command</summary>
              {source}
            </details>
          ) : (
            source
          )}
          <CopyButton text={label.command} label="Copy command" icon={<Copy size={14} />} />
        </div>
      )}
      <div className="ar-command">
        {output ? (
          <>
            <pre id={id} tabIndex={0} aria-label="Tool result">
              {expanded ? output : preview}
            </pre>
            <CopyButton text={output} label="Copy output" icon={<Copy size={14} />} />
          </>
        ) : label.running ? (
          'Waiting for output…'
        ) : (
          'No output'
        )}
      </div>
      <div className="ar-shell-footer">
        {status[0].toUpperCase() + status.slice(1)}
        {preview !== output && (
          <Button
            variant="quiet"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : 'Show full output'}
          </Button>
        )}
      </div>
    </div>
  )
}

function ToolDetails({ tool, label }: DetailsProps) {
  if (label.kind === 'shell') return <ShellDetails tool={tool} label={label} />
  const file = label.kind === 'edit' || label.kind === 'preview'
  return (
    <div className="ar-tool-details">
      {file && <FileToolDetails tool={tool} />}
      {tool.arguments && (
        <div role="region" aria-label="Tool input">
          <strong>Input</strong>
          <pre tabIndex={0} aria-label="Tool input data">
            {tool.arguments}
          </pre>
        </div>
      )}
      {tool.result && (
        <div role="region" aria-label="Tool output">
          <strong>Output</strong>
          <pre tabIndex={0} aria-label="Tool result">
            {tool.result}
          </pre>
        </div>
      )}
    </div>
  )
}

export function ToolExecution({ tools, streaming }: { tools: AgentTool[]; streaming: boolean }) {
  const labels = tools.map((tool) => toolSummary(tool, streaming))
  const rows = tools.map((tool, i) => (
    <ToolToggle key={tool.id} label={labels[i]}>
      <ToolDetails tool={tool} label={labels[i]} />
    </ToolToggle>
  ))
  if (tools.length === 1) return rows[0]
  const heading: Summary = streaming
    ? (labels
        .slice()
        .reverse()
        .find((label) => label.running) ?? labels[labels.length - 1])
    : { ...labels[0], text: groupSummary(labels), failure: undefined, shell: undefined, kind: 'other' }
  return (
    <ToolToggle label={heading} group>
      {rows}
    </ToolToggle>
  )
}

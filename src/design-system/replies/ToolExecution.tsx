import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight'
import { Copy } from '@phosphor-icons/react/dist/csr/Copy'
import { motion } from 'motion/react'
import { useContext, useId, useState, type ReactNode } from 'react'
import { ToolPresentation } from './ToolPresentation'
import { Button, Collapse } from '../primitives'
import { useControlMotion } from '../motion'
import { CodeBlock, CopyButton } from './CodeBlock'
import { FileRead, FileToolDetails } from './FileToolDetails'
import { groupSummary, toolSummary } from './toolSummary'
import { toolIcon } from './toolIcon'
import type { AgentTool } from './response'

type Summary = ReturnType<typeof toolSummary>

function ToolToggle({
  label,
  children,
  group,
  headingId,
}: {
  label?: Summary
  children: ReactNode
  group?: boolean
  headingId?: string
}) {
  const id = useId()
  const [expanded, toggle] = useState<boolean>()
  const open = !label || !!expanded
  const { reduced } = useControlMotion()
  // An expanded group shows progress on its individual calls.
  const moving = !!label?.running && !reduced && !(group && open)
  return (
    <div className="ar-tool" data-group={group && label ? true : undefined}>
      {label && (
        <Button
          variant="quiet"
          className="ar-tool-toggle"
          aria-expanded={open}
          aria-controls={id}
          data-kind={label.kind}
          data-failed={label.failure === 'failed' || undefined}
          onClick={() => toggle(!open)}
        >
          {toolIcon(label, moving)}
          <motion.span
            key={headingId}
            className="clip"
            data-running={moving || undefined}
            initial={group && !reduced ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            transition={{ duration: reduced ? 0 : 0.16 }}
          >
            {label.shell ? (
              <>
                {label.shell.verb} {label.shell.title}
              </>
            ) : (
              label.text
            )}
          </motion.span>
          <motion.span
            className="ar-caret"
            animate={{ rotate: open ? 90 : 0 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
          >
            <CaretRight size={12} aria-hidden />
          </motion.span>
        </Button>
      )}
      <div
        id={id}
        hidden={group && !!label && expanded === undefined}
        onFocusCapture={group ? () => toggle(true) : undefined}
        onClickCapture={group && !label ? () => toggle(true) : undefined}
      >
        <Collapse open={open} preserve={group} duration={0.18}>
          {group ? <div className={label ? 'ar-tool-group' : undefined}>{children}</div> : children}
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

// Leave partial streams, deeply nested data and oversized payloads as selectable text.
function ToolValue({ value, label }: { value: string; label: string }) {
  if (value.length <= 32768 && /^\s*(?:\[|\{)/.test(value)) {
    try {
      const depth = new WeakMap<object, number>()
      const formatted = JSON.stringify(
        JSON.parse(value),
        function (_, entry) {
          if (entry && typeof entry === 'object') {
            const level = (depth.get(this) ?? 0) + 1
            if (level > 20) throw new Error('Nested tool data')
            depth.set(entry, level)
          }
          return entry
        },
        2,
      )
      if (formatted.length <= 32768) return <CodeBlock language="json" code={formatted} firstLine={null} />
    } catch {
      // Keep the raw input available while the call is still arriving.
    }
  }
  return (
    <pre tabIndex={0} aria-label={label}>
      {value}
    </pre>
  )
}

function ToolDetails({ tool, label }: DetailsProps) {
  if (label.kind === 'shell') return <ShellDetails tool={tool} label={label} />
  if (label.kind === 'read' && label.excerpts && !label.failure)
    return (
      <div className="ar-tool-details" role="region" aria-label="File excerpts">
        {label.excerpts.map(({ path, range, state }, i) => (
          <div key={i}>
            <code>{path}</code> {range} {state && <small>· {state}</small>}
          </div>
        ))}
      </div>
    )
  if (label.kind === 'read' && !label.failure && !label.unavailable && label.paths.length === 1)
    return (
      <div className="ar-tool-details">
        <FileRead tool={tool} path={label.paths[0]} running={label.running} />
      </div>
    )
  const file = label.kind === 'edit' || label.kind === 'preview'
  return (
    <div className="ar-tool-details">
      <code className="ar-tool-name">{tool.name}</code>
      {file && <FileToolDetails tool={tool} />}
      {tool.arguments && (
        <div role="region" aria-label="Tool input">
          <strong>Input</strong>
          <ToolValue value={tool.arguments} label="Tool input data" />
        </div>
      )}
      {tool.result && (
        <div role="region" aria-label="Tool output">
          <strong>Output</strong>
          <ToolValue value={tool.result} label="Tool result" />
        </div>
      )}
    </div>
  )
}

export function ToolExecution({
  tools,
  streaming,
  current,
}: {
  tools: AgentTool[]
  streaming: boolean
  current: boolean
}) {
  const present = useContext(ToolPresentation)
  const presentations = tools.map((tool) => present?.(tool))
  const labels = tools.map((tool, i) => {
    const label = toolSummary(tool, streaming)
    const title = presentations[i]?.title
    const suffix = tool.repetitions ? ' ×' + tool.repetitions : ''
    return { ...label, text: (title ?? label.text) + suffix }
  })
  const rows = tools.map((tool, i) => (
    <ToolToggle key={tool.id} label={labels[i]}>
      {presentations[i]?.content ?? <ToolDetails tool={tool} label={labels[i]} />}
    </ToolToggle>
  ))
  // Keep the same rows mounted when a second call turns a single tool into a group.
  const title = tools[0].groupTitle
  if (tools.length === 1 && !title) return <ToolToggle group>{rows}</ToolToggle>
  const first = labels[0]
  const sameProvider = labels.every((row) => row.provider?.id === first.provider?.id)
  const active = labels.reduce((last, row, index) => (row.running ? index : last), -1)
  const latest = active < 0 ? tools.length - 1 : active
  const showCurrent = streaming && current && !title && !presentations.some(Boolean)
  const heading: Summary = showCurrent
    ? labels[latest]
    : {
        ...first,
        text: title
          ? [title, groupSummary(labels.filter((row) => row.failure))].filter(Boolean).join(' · ')
          : groupSummary(labels),
        running: active >= 0,
        failure: undefined,
        shell: undefined,
        kind: 'other',
        provider: sameProvider ? first.provider : undefined,
        icon: labels.every((row) => row.icon === first.icon) ? first.icon : 'other',
      }
  return (
    <ToolToggle label={heading} group headingId={showCurrent ? tools[latest].id : undefined}>
      {rows}
    </ToolToggle>
  )
}

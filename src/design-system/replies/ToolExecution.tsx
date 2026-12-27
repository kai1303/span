import { Check, CircleAlert, LoaderCircle, Terminal, Plug } from 'lucide-react'
import { useReducedMotion, motion } from 'motion/react'
import { CodeBlock } from './CodeBlock'
import { FileToolDetails } from './FileToolDetails'
import type { AgentTool } from './response'

function ToolRow({ tool, streaming }: { tool: AgentTool; streaming: boolean }) {
  const reduced = useReducedMotion()
  const running = streaming && (tool.status === 'calling' || tool.status === 'running')
  const failed =
    tool.status === 'interrupted' || ['declined', 'stopped', 'failed'].includes(tool.outcome ?? '')
  const status = running
    ? tool.status === 'calling'
      ? 'Preparing'
      : 'Running'
    : failed
      ? (tool.outcome ?? 'Interrupted')
      : tool.status === 'completed'
        ? 'Completed'
        : 'Interrupted'
  const file = ['write_file', 'edit_file', 'fs_write', 'fs_append', 'Write', 'fileChange'].includes(tool.name)
  let label = tool.name
  if (tool.name === 'shell' || tool.name === 'fileChange') {
    try {
      const args = JSON.parse(tool.arguments)
      if (tool.name === 'shell' && typeof args.command === 'string')
        label = args.command.replace(/^.*?\/(?:ba|z)?sh -l?c /, '').replace(/^'(.*)'$/, '$1')
      if (file && typeof args.changes?.[0]?.path === 'string') label = 'Edit ' + args.changes[0].path
    } catch {
      /* Keep the tool name for partial input. */
    }
  }
  const Icon = tool.mcp_logo_host ? Plug : Terminal
  return (
    <details className="ar-tool">
      <summary>
        <Icon />
        <span className="clip" title={label}>
          {label}
          {tool.mcp_logo_host && ' · ' + tool.mcp_logo_host}
        </span>
        <span className="ar-outcome">
          {status}
          {running ? (
            <motion.span
              animate={reduced ? {} : { rotate: 360 }}
              transition={reduced ? { duration: 0 } : { duration: 1, repeat: Infinity, ease: 'linear' }}
            >
              <LoaderCircle />
            </motion.span>
          ) : failed || tool.status !== 'completed' ? (
            <CircleAlert />
          ) : (
            <Check />
          )}
        </span>
      </summary>
      {file && <FileToolDetails tool={tool} />}
      {tool.arguments && (
        <details>
          <summary>Input</summary>
          <CodeBlock code={tool.arguments} language="json" />
        </details>
      )}
      {tool.result && (
        <details>
          <summary>Result</summary>
          <CodeBlock code={tool.result} language="text" />
        </details>
      )}
    </details>
  )
}

export function ToolExecution({ tools, streaming }: { tools: AgentTool[]; streaming: boolean }) {
  const active = streaming && tools.some((t) => t.status === 'running' || t.status === 'calling')
  return (
    <details className="ar-timeline" open={active || undefined}>
      <summary>
        {tools.length} tool {tools.length === 1 ? 'call' : 'calls'}
      </summary>
      {tools.map((tool) => (
        <ToolRow key={tool.id} tool={tool} streaming={streaming} />
      ))}
    </details>
  )
}

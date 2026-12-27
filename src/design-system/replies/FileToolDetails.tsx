import type { AgentTool } from './response'
import { CodeBlock } from './CodeBlock'
import { z } from 'zod'

const edit = z.object({
  oldText: z.string().optional(),
  old_string: z.string().optional(),
  old_str: z.string().optional(),
  newText: z.string().optional(),
  new_string: z.string().optional(),
  new_str: z.string().optional(),
})
const input = edit.extend({
  path: z.string().optional(),
  file_path: z.string().optional(),
  content: z.string().optional(),
  dryRun: z.boolean().optional(),
  edits: z.array(edit).optional(),
  changes: z.array(z.object({ path: z.string(), diff: z.string() })).optional(),
})

function readInput(source: string): z.infer<typeof input> {
  try {
    return input.parse(JSON.parse(source))
  } catch {
    return {}
  }
}
const limit = 32000
export function FileToolDetails({ tool }: { tool: AgentTool }) {
  const values = readInput(tool.arguments)
  const path = values.path ?? values.file_path ?? 'output.txt'
  const language = path.split('.').at(-1) ?? 'text'
  const patch = tool.result?.match(/^(`{3,})diff\r?\n([\s\S]*?)\1\s*$/)?.[2]
  const changes = values.changes ?? (patch ? [{ path, diff: patch }] : [])
  return (
    <div className="ar-file-output">
      {values.dryRun && <small>Preview only</small>}
      {changes.slice(0, 20).map(({ path, diff }, i) => (
        <details key={i} open={changes.length === 1 || undefined}>
          <summary>{path}</summary>
          <CodeBlock
            code={diff.slice(0, limit)}
            language="diff"
            patch={{ path, shortened: diff.length > limit }}
          />
        </details>
      ))}
      {values.content !== undefined && (
        <>
          <strong>{path}</strong>
          <CodeBlock language={language} code={values.content.slice(0, limit)} />
        </>
      )}
      {(values.edits ?? [values]).slice(0, 20).map((item, i) => {
        const before = item.oldText ?? item.old_string ?? item.old_str
        const after = item.newText ?? item.new_string ?? item.new_str
        if (before === undefined || after === undefined) return null
        return (
          <div key={i}>
            <strong>
              {path} · Requested edit {i + 1}
            </strong>
            <p>Before</p>
            <CodeBlock language={language} code={before.slice(0, limit)} />
            <p>After</p>
            <CodeBlock language={language} code={after.slice(0, limit)} />
          </div>
        )
      })}
      {(changes.length > 20 || (values.edits?.length ?? 0) > 20 || (values.content?.length ?? 0) > limit) && (
        <small>Preview shortened. See Input for the full data.</small>
      )}
    </div>
  )
}

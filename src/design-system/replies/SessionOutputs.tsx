import { TwoToneIcon } from '../TwoToneIcon'
import { workspaceGlyphs } from '../workspaceGlyphs'
import type { RefObject } from 'react'
import { Download } from 'lucide-react'
import { Anchor, Tooltip } from '../primitives'
import { replyLink } from './replyLink'
import { CodeBlock, CopyButton } from './CodeBlock'
import { ResponseComponent } from './ResponseComponent'
import type { Outputs } from './outputs'

function download(file: Outputs['files'][number]) {
  const url = URL.createObjectURL(new Blob([file.content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.path.split('/').at(-1) || 'result.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function Action({ url, label }: { url?: string; label: string }) {
  const link = replyLink(url)
  return link ? <Anchor {...link}>{label}</Anchor> : <span>{label}</span>
}

// Static previews have no script, navigation, forms, downloads or network access.
function Preview({ source, title }: { source: string; title: string }) {
  const content = source.replace(/<meta\b[^>]*>/gi, '')
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'"
  const doc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><style>body{color-scheme:dark;color:#eee;font:14px system-ui;overflow-wrap:anywhere}a{pointer-events:none}</style>${content}`
  return (
    <>
      <iframe sandbox="" inert title={title} className="ar-preview" srcDoc={doc} />
      <details>
        <summary>View source</summary>
        <CodeBlock code={source} language="html" />
      </details>
    </>
  )
}

export function SessionOutputs({
  outputs,
  fileRefs,
}: {
  outputs: Outputs
  fileRefs: RefObject<Array<HTMLDetailsElement | null>>
}) {
  const { context, preview, files, changes, views, actions } = outputs
  return (
    <div className="ar-markdown ar-outputs">
      {context && (
        <div className="line">
          {context.repository && <Action {...context.repository} />}
          {context.head_branch && (
            <code>
              {context.head_branch}
              {context.base_branch && ' → ' + context.base_branch}
            </code>
          )}
          {context.pull_request && <Action {...context.pull_request} />}
        </div>
      )}
      {actions?.map((action, i) => (
        <Action key={i} {...action} />
      ))}
      {preview && (
        <div>
          <Action {...preview} /> · {preview.state}
          {preview.document && <Preview source={preview.document} title={preview.label} />}
        </div>
      )}
      {views?.map((v) => (
        <details key={v.key}>
          <summary>{v.name}</summary>
          {v.type === 'blocks' ? (
            v.blocks.map((c) => <ResponseComponent key={c.id} component={c} />)
          ) : (
            <Preview title={v.name} source={v.content} />
          )}
        </details>
      ))}
      {outputs.folder && (
        <div className="line ar-folder">
          <TwoToneIcon {...workspaceGlyphs.folder} size="auto" />
          <span className="clip" title={outputs.folder}>
            Saved changes · {outputs.folder.split('/').at(-1)}
          </span>
          <CopyButton label="Copy folder path" text={outputs.folder} />
        </div>
      )}
      {files.map((f, i) => (
        <details
          ref={(el) => {
            fileRefs.current[i] = el
          }}
          key={'file' + i}
        >
          <summary>
            <span>{f.path}</span>
            <Tooltip
              variant="quiet"
              hint="Download file"
              aria-label={'Download ' + f.path}
              onClick={(e) => {
                e.preventDefault()
                download(f)
              }}
            >
              <Download />
            </Tooltip>
          </summary>
          <CodeBlock code={f.content} language={f.language ?? f.path.split('.').at(-1) ?? 'text'} />
        </details>
      ))}
      {changes.map((c, i) => (
        <details key={'change' + i}>
          <summary>
            {c.kind ? c.kind[0].toUpperCase() + c.kind.slice(1) : 'Changes'} · {c.path}
          </summary>
          <CodeBlock language="diff" code={c.patch} patch={{ path: c.path }} />
        </details>
      ))}
    </div>
  )
}

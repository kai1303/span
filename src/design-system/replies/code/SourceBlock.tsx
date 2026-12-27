import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '../../primitives'
import './code.css'
import { highlightCode, languageName, type CodeToken } from './syntax-highlight'
import { patchLines } from './patch-lines'

import { copyCode } from './copy'
function renderTokens(tokens: CodeToken[]) {
  return tokens.map((token, index) => (
    <span key={index} className={token.role ? `ar-code-token--${token.role}` : undefined}>
      {token.content}
    </span>
  ))
}

export function CodeBlock({
  code,
  language = 'text',
  patch,
  firstLine = 1,
}: {
  code: string
  language?: string
  patch?: { path: string; shortened?: boolean }
  firstLine?: number | null
}) {
  const [highlighted, setHighlighted] = useState<{
    code: string
    language: string
    patchPath?: string
    lines: CodeToken[][]
  } | null>(null)
  const [copy, setCopy] = useState<'idle' | 'copied' | 'error'>('idle')
  const revision = useRef(0)
  const patchPath = patch?.path
  const fileName = patchPath?.split(/[\\/]/).at(-1)
  const rows = useMemo(
    () => (patchPath === undefined ? null : patchLines(code.replace(/\r\n?/g, '\n').replace(/\n$/, ''))),
    [code, patchPath],
  )
  useEffect(() => {
    revision.current++
    setCopy('idle')
    return () => {
      revision.current++
    }
  }, [code])
  useEffect(() => {
    let cancelled = false
    async function highlight() {
      if (!rows) return highlightCode(code, language)
      const sourceLanguage = fileName?.split('.').at(-1) ?? 'text'
      const original = rows.map((row) =>
        row.kind === 'removed' || row.kind === 'context' ? row.line.slice(1) : '',
      )
      const updated = rows.map((row) =>
        row.kind === 'added' || row.kind === 'context' ? row.line.slice(1) : '',
      )
      const [before, after] = await Promise.all([
        highlightCode(original.join('\n'), sourceLanguage),
        highlightCode(updated.join('\n'), sourceLanguage),
      ])
      return rows.map((row, index) =>
        row.kind === 'meta'
          ? [{ content: row.line }]
          : ((row.kind === 'removed' ? before : after)[index] ?? [{ content: row.line.slice(1) }]),
      )
    }
    void highlight()
      .then((lines) => {
        if (!cancelled) setHighlighted({ code, language, patchPath, lines })
      })
      .catch(() => {
        /* Plain text stays visible if a grammar cannot load. */
      })
    return () => {
      cancelled = true
    }
  }, [code, fileName, language, patchPath, rows])
  const lines =
    highlighted?.code === code && highlighted.language === language && highlighted.patchPath === patchPath
      ? highlighted.lines
      : (
          rows?.map((row) => (row.kind === 'meta' ? row.line : row.line.slice(1))) ?? code.split(/\r\n|\r|\n/)
        ).map((content) => [{ content }])
  const breaks = code.match(/\r\n|\r|\n/g) ?? []
  const label = patch ? `Diff for ${patch.path}` : `${languageName(language)} code block`
  return (
    <div className={patch ? 'ar-code-block ar-code-patch' : 'ar-code-block'} role="group" aria-label={label}>
      <div className="ar-code-header">
        {patch && rows ? (
          <div className="ar-code-patch-title">
            <span title={patch.path}>{fileName || patch.path}</span>
            {patch.shortened ? (
              <span>Preview</span>
            ) : (
              <span className="ar-code-patch-counts">
                <span className="ar-agent-file-added">
                  +{rows.filter((row) => row.kind === 'added').length}
                </span>
                <span className="ar-agent-file-removed">
                  −{rows.filter((row) => row.kind === 'removed').length}
                </span>
              </span>
            )}
          </div>
        ) : (
          <span className="ar-code-language">{languageName(language)}</span>
        )}
        <Button
          variant="quiet"
          aria-label={copy === 'copied' ? 'Copied' : patch ? 'Copy diff' : 'Copy'}
          onClick={async (event) => {
            const version = revision.current
            try {
              await copyCode(code, event.currentTarget)
              if (version === revision.current) setCopy('copied')
            } catch {
              if (version === revision.current) setCopy('error')
            }
          }}
        >
          {copy === 'copied' ? <Check size={16} /> : <Copy size={16} />}
        </Button>
      </div>
      <div className="ar-code-scroll" role="region" aria-label={label} tabIndex={0}>
        {rows ? (
          <pre>
            <code>
              {rows.map((row, index) => (
                <span key={row.index} className="ar-code-patch-row" data-change={row.kind}>
                  <span className="ar-code-patch-gutter">
                    {row.kind === 'added'
                      ? `+${row.newNumber ?? ''}`
                      : row.kind === 'removed'
                        ? `−${row.oldNumber ?? ''}`
                        : row.newNumber}
                  </span>
                  <span className="ar-code-patch-line">{renderTokens(lines[index] ?? [])}</span>
                </span>
              ))}
            </code>
          </pre>
        ) : (
          <>
            {firstLine !== null && (
              <div className="ar-code-gutter" aria-hidden="true">
                {lines.map((_, index) => (
                  <span key={index}>{index + firstLine}</span>
                ))}
              </div>
            )}
            <pre>
              <code>
                {lines.map((line, index) => (
                  <Fragment key={index}>
                    {renderTokens(line)}
                    {breaks[index] ?? ''}
                  </Fragment>
                ))}
              </code>
            </pre>
          </>
        )}
      </div>
      {copy !== 'idle' && (
        <span
          className={`ar-code-feedback ${copy === 'error' ? 'ar-field-error' : ''}`}
          role={copy === 'error' ? 'alert' : 'status'}
        >
          {copy === 'copied' ? 'Copied' : 'Could not copy. Select the code and copy it manually.'}
        </span>
      )}
    </div>
  )
}

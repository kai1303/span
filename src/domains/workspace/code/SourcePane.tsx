import { useEffect, useState } from 'react'
import { Button, LoadingIndicator, Notice } from '../../../design-system'
import { CodeBlock } from '../../../design-system/replies/code/SourceBlock'
import { example } from '../repository'
import { definition, type Definition } from './client'
import { exampleSource } from './exampleSource'
import type { Entry, Model } from './projection'
import type { SourceInteraction } from './useSourceNavigation'

export function SourcePane({
  repo,
  commit,
  entry,
  model,
  interaction,
}: {
  repo: string
  commit: string
  entry: Entry
  model: Model
  interaction?: SourceInteraction
}) {
  const symbol = entry.symbol!
  const [source, show] = useState<Definition | undefined>(() => (example ? exampleSource(symbol) : undefined))
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (example) return
    const controller = new AbortController()
    const { signal } = controller
    definition(repo, commit, symbol.id, signal)
      .then((value) => {
        if (!signal.aborted) show(value)
      })
      .catch((e) => {
        if (!signal.aborted) report(e.message)
      })
    return () => controller.abort()
  }, [repo, commit, symbol.id, attempt])
  const extension = entry.file!.path.split('.').at(-1)!
  const language = extension.replace(/^[cm]([jt]s)$/, '$1')
  const targets = new Map(
    entry.targets.map((id) => {
      const row = model.entries.get(id)!
      return [row.symbol!.id, row]
    }),
  )
  const actions =
    interaction &&
    source?.sites.flatMap(({ start, end, target }) => {
      const row = targets.get(target)
      return row
        ? [
            {
              start,
              end,
              target: row.id,
              label: 'Focus ' + row.name + ' in Sankey',
              activate: () => interaction.follow(row.id),
            },
          ]
        : []
    })
  return (
    <div className="cg-source">
      {source ? (
        <CodeBlock
          code={source.code}
          firstLine={source.firstLine}
          language={language}
          actions={actions}
          highlighted={interaction?.highlighted}
          relatedLine={(id) => {
            const caller = model.entries.get(id)
            return caller?.targets.includes(entry.id)
              ? { line: symbol.line, label: 'Called by ' + caller.name }
              : undefined
          }}
          onPreview={interaction?.onPreview}
          wrap
        />
      ) : error ? (
        <Notice role="alert">
          {error}{' '}
          <Button
            variant="quiet"
            onClick={() => {
              report('')
              retry((i) => i + 1)
            }}
          >
            Retry
          </Button>
        </Notice>
      ) : (
        <LoadingIndicator label="Loading source" />
      )}
    </div>
  )
}

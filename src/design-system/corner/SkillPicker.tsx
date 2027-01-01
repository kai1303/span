import { useEffect, useState, useRef } from 'react'
import { Check } from 'lucide-react'
import { LoadingIndicator, Button, Modal, SearchField } from '../primitives'
import type { SkillCatalog, SkillRef } from './agent'

type Props = {
  catalog: SkillCatalog
  current?: SkillRef
  select: (skill: SkillRef) => void
  close: () => void
}

export function SkillPicker({ catalog, current, select, close }: Props) {
  const [load] = useState(() => catalog.load)
  const [rows, set] = useState<Awaited<ReturnType<typeof load>>>()
  const [error, fail] = useState('')
  const [retry, refresh] = useState(0)
  const [query, search] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
      .then((items) => {
        if (!request.signal.aborted) set(items)
      })
      .catch((e) => {
        if (!request.signal.aborted) fail(e.message)
      })
    return () => request.abort()
  }, [load, retry])
  const terms = query.trim().toLowerCase().split(/\s+/)
  const matches = rows?.filter((row) =>
    terms.every((word) => (row.name + ' ' + row.description + ' ' + row.origin).toLowerCase().includes(word)),
  )
  const choose = ({ agent, id, name }: SkillRef) => select({ agent, id, name })
  return (
    <Modal
      size="compact"
      title={catalog.label + ' skills'}
      onClose={close}
      footer={
        <small>
          {catalog.agent === 'preview'
            ? 'Example only'
            : catalog.agent === 'codex'
              ? 'Use one skill for this message. Chat permissions stay the same.'
              : 'Only the selected instructions are sent. Scripts and tools stay off.'}
        </small>
      }
    >
      <SearchField
        label="Search skills"
        ref={field}
        value={query}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || !matches?.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            list.current?.querySelector('button')?.focus()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            choose(matches[0])
          }
        }}
      />
      <div
        className="cp-source-list cp-skill-list"
        ref={list}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const active = e.target as HTMLElement
          const target = e.key === 'ArrowDown' ? active.nextElementSibling : active.previousElementSibling
          if (target instanceof HTMLElement) target.focus()
          else if (e.key === 'ArrowUp') field.current?.focus()
        }}
      >
        {error ? (
          <div role="alert">
            {error}{' '}
            <Button
              variant="pill"
              onClick={() => {
                fail('')
                refresh((n) => n + 1)
              }}
            >
              Retry
            </Button>
          </div>
        ) : !matches ? (
          <LoadingIndicator block label="Loading installed skills" />
        ) : !matches.length ? (
          <small role="status">
            {rows?.length ? 'No matching skills' : 'No installed skills available for ' + catalog.label + '.'}
          </small>
        ) : (
          matches.map((row) => (
            <Button
              variant="quiet"
              key={row.id}
              aria-pressed={row.id === current?.id}
              onClick={() => choose(row)}
            >
              <span className="line">
                {row.id === current?.id && <Check />}
                <span className="clip">{row.name}</span>
                <small className="end">{row.origin}</small>
              </span>
              <small>{row.description}</small>
            </Button>
          ))
        )}
      </div>
    </Modal>
  )
}

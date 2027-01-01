import { useEffect, useState } from 'react'
import { LoadingIndicator, Button, Checkbox, Field, Modal, SearchField } from '../primitives'
import type { ListSources, SourceLink } from './agent'

type Props = {
  list: ListSources
  current?: string
  sources: SourceLink[]
  close: () => void
  apply: (links: SourceLink[]) => void
}
export function SourcePicker({ list, current, sources, close, apply }: Props) {
  const [load] = useState(() => list)
  const [options, set] = useState<Awaited<ReturnType<ListSources>>>()
  const [error, fail] = useState('')
  const [selected, select] = useState(sources)
  const [query, search] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
      .then(set)
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message)
      })
    return () => controller.abort()
  }, [load])
  const terms = query.toLowerCase().trim().split(/\s+/)
  const rows = options?.filter(
    ({ href, id, title, keywords }) =>
      href !== current && terms.every((term) => [id, title, keywords].join(' ').toLowerCase().includes(term)),
  )
  return (
    <Modal
      title="Add context"
      size="compact"
      onClose={close}
      footer={
        <>
          <small role="status">{selected.length} of 4 selected</small>
          <Button variant="pill" className="end" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => apply(selected)}>
            Done
          </Button>
        </>
      }
    >
      <SearchField
        label="Search context"
        placeholder="Search articles, documents and tasks"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="cp-source-list">
        {error ? (
          <small role="alert">{error}</small>
        ) : !rows ? (
          <LoadingIndicator block label="Loading sources" />
        ) : !rows.length ? (
          <small role="status">No matching sources</small>
        ) : (
          rows.map(({ id, title, href }) => {
            const checked = selected.some((link) => link.href === href)
            return (
              <Field className="line cp-source-row" key={href}>
                <Checkbox
                  checked={checked}
                  disabled={!checked && selected.length >= 4}
                  onChange={() =>
                    select(
                      checked
                        ? selected.filter((link) => link.href !== href)
                        : [...selected, { id, title, href }],
                    )
                  }
                />
                <span className="clip">{title}</span>
                <small className="end">{id}</small>
              </Field>
            )
          })
        )}
      </div>
    </Modal>
  )
}

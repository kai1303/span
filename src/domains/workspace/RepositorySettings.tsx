import { LoadingIndicator } from '../../design-system/primitives'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Anchor, Button, Input, Modal, Notice, Tooltip } from '../../design-system'
import { endpoint } from './repository'
import { useWorkspacePulls } from './developmentSource'
import { checkoutNodeId } from './knowledgeMap'

type Checkout = { id: string; path: string; name: string; github: string | null }
type Catalog = { version: number; repositories: Checkout[]; tag: string }
const resource = endpoint + '/integrations/repositories'

export function RepositorySettings() {
  const [catalog, set] = useState<Catalog>()
  const [path, enter] = useState('')
  const [busy, lock] = useState(false)
  const [error, report] = useState('')
  const serial = useRef(0)
  const github = useWorkspacePulls()
  const selected = github.data?.selection?.repos ?? []
  const unmatched = selected.filter(
    (slug) => !catalog?.repositories.some((repo) => repo.github === slug.toLowerCase()),
  )
  const request = useCallback(
    async (method: 'GET' | 'POST' | 'DELETE' = 'GET', target?: string, current?: Catalog) => {
      const id = ++serial.current
      lock(true)
      report('')
      try {
        const response = await fetch(resource, {
          method,
          cache: 'no-store',
          ...(current && {
            headers: {
              'Content-Type': 'application/json',
              'If-Match': current.tag,
              'X-Factory-Version': String(current.version),
            },
            body: JSON.stringify({ path: target }),
          }),
        })
        const data = await response.json()
        if (id !== serial.current) return
        if (!response.ok || !Array.isArray(data?.repositories))
          throw Error(
            response.status === 412
              ? 'Repository list changed. Refresh and try again.'
              : data?.title || 'Could not load repositories.',
          )
        set({ ...data, tag: response.headers.get('ETag') ?? '' })
        if (method === 'POST') enter('')
      } catch (e) {
        if (id === serial.current) report(e instanceof Error ? e.message : 'Cannot reach Span.')
      } finally {
        if (id === serial.current) lock(false)
      }
    },
    [],
  )
  useEffect(() => {
    void request()
    return () => {
      serial.current++
    }
  }, [request])
  return (
    <Modal
      title="Repositories"
      busy={busy && !!catalog}
      onClose={() => {
        location.hash = '/integrations'
      }}
    >
      <div className="em-integrations ic-repositories">
        <div className="line">
          <h2>Local checkouts</h2>
          <Tooltip
            variant="quiet"
            className="end"
            hint="Refresh repositories"
            aria-label="Refresh repositories"
            disabled={busy}
            onClick={() => void request()}
          >
            <RefreshCw />
          </Tooltip>
        </div>
        <p>
          Add a trusted Git checkout with a commit. Software Factory works from the latest local commit.
          Knowledge uses the GitHub origin or local folder name.
        </p>
        <form
          className="line"
          onSubmit={(e) => {
            e.preventDefault()
            if (catalog && path.trim() && !busy) void request('POST', path.trim(), catalog)
          }}
        >
          <Input
            aria-label="Repository path"
            disabled={busy}
            maxLength={2048}
            placeholder="/Users/you/projects/repository"
            value={path}
            onChange={(e) => enter(e.target.value)}
          />
          <Button variant="primary" type="submit" disabled={!catalog || busy || !path.trim()}>
            <Plus /> Add repository
          </Button>
        </form>
        {error && <Notice role="alert">{error}</Notice>}
        {busy && !catalog && <LoadingIndicator block label="Loading repositories" />}
        {catalog?.repositories.map((repo) => {
          const linked = repo.github && selected.some((name) => name.toLowerCase() === repo.github)
          const node = checkoutNodeId(repo)
          return (
            <div key={repo.id} className="ic-checkout">
              <div className="line">
                <TwoToneIcon {...workspaceGlyphs.folder} size="auto" />
                <h3>{repo.github || repo.name}</h3>
                <small>{linked ? 'GitHub integration' : repo.github ? 'GitHub origin' : 'Local'}</small>
                <Tooltip
                  variant="quiet"
                  className="end"
                  hint="Remove from Span"
                  aria-label={'Remove ' + repo.path}
                  disabled={busy}
                  onClick={() => void request('DELETE', repo.path, catalog)}
                >
                  <Trash2 />
                </Tooltip>
              </div>
              <small>{repo.path}</small>
              <div className="line">
                <Anchor className="quiet" href={'#/knowledge?node=' + encodeURIComponent(node)}>
                  <TwoToneIcon {...workspaceGlyphs.knowledge} size="auto" /> View in Knowledge
                </Anchor>
                <Anchor className="quiet" href={'#/code-intelligence?repo=' + encodeURIComponent(repo.id)}>
                  <TwoToneIcon {...workspaceGlyphs.code} size="auto" /> Code intelligence
                </Anchor>
                <Anchor className="quiet" href="#/factory">
                  <TwoToneIcon {...workspaceGlyphs.factory} size="auto" /> Software factory
                </Anchor>
              </div>
            </div>
          )
        })}
        {catalog && !!unmatched.length && (
          <div className="ic-checkout">
            <h3>GitHub repositories</h3>
            <small>{unmatched.join(' · ')}</small>
            <small>
              {github.data?.paused
                ? 'Resume GitHub sync to enable automatic cloning.'
                : 'Software Factory clones the selected repository on first use. Add an existing checkout above to reuse it.'}
            </small>
          </div>
        )}
        {!!catalog?.repositories.length && (
          <p>Removing a checkout keeps your files, branches and GitHub connection intact.</p>
        )}
      </div>
    </Modal>
  )
}

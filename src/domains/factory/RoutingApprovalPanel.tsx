import { useMemo, useState } from 'react'
import { Button, Modal, Notice, Switcher, Toggle } from '../../design-system'
import { example } from '../workspace/repository'
import { useFactoryScope } from './FactoryScope'
import { labels } from './factoryProfiles'
import { checks, type Board } from './model'
import { compact, duration } from './metrics'
import { modelLabel } from './modelTrends'
import { routingPreview, type Recommendation } from './modelRecommendations'
import { approvalOptions, matchesSettings, scopeKey, type RoutingRule, type Share } from './routingApproval'

export type RoutingProps = {
  board: Board
  demo: RoutingRule[]
  setDemo: (rules: RoutingRule[]) => void
  repos: Map<string, string>
  stale: boolean
}
type Option = ReturnType<typeof approvalOptions>[number]
type Decision = { version: number; share: Share; options: Option[]; remove?: RoutingRule; skipped: string[] }

function describe(rule: RoutingRule, name?: string) {
  const { role, repository, profile, check, specKit } = rule
  return [
    role[0].toUpperCase() + role.slice(1),
    labels[profile],
    name ?? repository,
    checks[check],
    specKit ? 'Spec Kit' : 'Direct task',
  ].join(' · ')
}
export function routeText({ route: { from, to } }: RoutingRule) {
  return modelLabel(from.model) + ' · ' + from.effort + ' → ' + modelLabel(to.model) + ' · ' + to.effort
}

export function RoutingApprovalPanel({
  board,
  demo,
  setDemo,
  repos,
  stale,
  items,
  share,
  rollback,
}: RoutingProps & {
  items: Recommendation[]
  share: Share
  rollback?: { rule: RoutingRule; version: number; close: () => void }
}) {
  const scope = useFactoryScope()!
  const active = example ? demo : (board.factoryProfiles?.routing ?? [])
  const options = useMemo(() => approvalOptions(items, board, active, share), [items, board, active, share])
  const [local, setDecision] = useState<Decision>()
  const decision: Decision | undefined = rollback
    ? { version: rollback.version, share, options: [], remove: rollback.rule, skipped: [] }
    : local
  const [message, announce] = useState('')
  const [failed, fail] = useState(false)
  function close() {
    fail(false)
    setDecision(undefined)
    rollback?.close()
  }
  const [excluded, exclude] = useState<string[]>([])
  const selected = decision?.options.filter((o) => !excluded.includes(scopeKey(o.rule))) ?? []
  const remove = decision?.remove
  const preview = routingPreview(
    selected.map((o) => o.comparison),
    decision?.share ?? share,
  )
  const changed = decision && board.version !== decision.version
  const blocked = !example && (scope.busy || !!scope.live.length)
  const limit = Math.min(32, 128 - active.length)
  const invalid = !remove && (selected.length === 0 || selected.length > limit || stale)
  const suggestions = items.filter((i) => !i.reason)
  const skipped = suggestions
    .filter((i) => !options.some((o) => o.rule.role === i.role))
    .map((i) =>
      i.role === 'delivery'
        ? 'Delivery uses approved evidence directly.'
        : i.stage + ' has no eligible change for the current settings.',
    )
  function review(rule?: RoutingRule) {
    fail(false)
    exclude([])
    setDecision({ version: board.version, share, options, remove: rule, skipped })
  }
  async function confirm() {
    if (!decision || changed || blocked || invalid) return
    const rules = remove ? [remove] : selected.map((o) => ({ ...o.rule, share: decision.share }))
    const action = remove ? 'remove' : 'apply'
    if (example)
      setDemo(remove ? active.filter((r) => scopeKey(r) !== scopeKey(remove)) : [...active, ...rules])
    else {
      const response = await scope.request('/agents', { routingApproval: { action, rules } }, 'PUT')
      if (!response) {
        fail(true)
        return
      }
    }
    announce(
      example
        ? remove
          ? 'Example route removed.'
          : 'Example applied for this preview only.'
        : remove
          ? 'Route removed for new tasks.'
          : 'Routing approved for new tasks.',
    )
    close()
  }
  if (!suggestions.length && !active.length && !decision && !message) return null
  return (
    <div className="fm-approval">
      {suggestions.length > 0 && (
        <div className="line sf-wrap">
          <small>
            {options.length
              ? options.length +
                ' eligible ' +
                (options.length === 1 ? 'change' : 'changes') +
                ' for new tasks'
              : skipped.join(' ') || 'No new changes to apply.'}
          </small>
          {options.length > 0 && (
            <Button variant="pill" disabled={stale} onClick={() => review()}>
              Apply recommendations
            </Button>
          )}
        </div>
      )}
      {active.length > 0 && (
        <strong>{example ? 'Simulated routes' : 'Approved routes'} · All profiles</strong>
      )}
      {active.map((rule) => (
        <div className="line sf-wrap" key={scopeKey(rule)}>
          <div>
            {describe(rule, repos.get(rule.repository))}
            <small>
              {routeText(rule)} · {rule.share}%
              {!matchesSettings(rule, board) ? ' · Inactive after settings change' : ''}
            </small>
          </div>
          <Button variant="quiet" onClick={() => review(rule)}>
            Remove
          </Button>
        </div>
      ))}
      {message && <small role="status">{message}</small>}
      {decision && (
        <Modal
          title={
            rollback ? 'Roll back this route?' : remove ? 'Remove approved route?' : 'Review routing changes'
          }
          busy={scope.busy}
          onClose={close}
          footer={
            <>
              <Button variant="quiet" disabled={scope.busy} onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" disabled={blocked || changed || invalid} onClick={confirm}>
                {rollback
                  ? 'Confirm rollback'
                  : remove
                    ? 'Confirm removal'
                    : example
                      ? 'Approve simulation'
                      : 'Approve & apply'}
              </Button>
            </>
          }
        >
          <div className="sf fm-approval fm-approval-dialog">
            {example && <Notice>Offline example. No workspace settings will change.</Notice>}
            {remove ? (
              <div>
                {describe(remove, repos.get(remove.repository))}
                <small>
                  {routeText(remove)} · {remove.share}%{rollback ? ' · Historical results will be kept.' : ''}
                </small>
              </div>
            ) : (
              <>
                <div className="line sf-wrap">
                  <strong>Share of matching new tasks</strong>
                  <Switcher
                    fit
                    label="Approved routing share"
                    options={[25, 50, 100] as const}
                    optionLabel={(p) => p + '%'}
                    value={decision.share}
                    onChange={(share) => setDecision({ ...decision, share })}
                  />
                </div>
                {decision.options.map(({ rule, comparison, label }) => {
                  const key = scopeKey(rule)
                  const title = describe(rule, label)
                  const m = comparison.match!
                  return (
                    <div key={key} className="line fm-approval-item">
                      <div>
                        <strong>{title}</strong>
                        <div>{routeText(rule)}</div>
                        <small>
                          {m.n} baseline · {m.peerCount} alternative · {m.confidence}
                          {!example ? ' · ' + rule.repository : ''}
                        </small>
                      </div>
                      <Toggle
                        aria-label={title}
                        checked={!excluded.includes(key)}
                        onChange={(e) =>
                          exclude(e.target.checked ? excluded.filter((k) => k !== key) : [...excluded, key])
                        }
                      />
                    </div>
                  )
                })}
                <div role="status">
                  <strong>
                    {compact(preview.observed.tokens - preview.projected.tokens)} fewer tokens ·{' '}
                    {duration(Math.max(0, preview.observed.ms - preview.projected.ms))} saved
                  </strong>
                  <small>
                    Estimated for the selected routes only. Each repository and profile must pass the checks
                    independently.
                  </small>
                </div>
                {decision.skipped.map((note) => (
                  <small key={note}>{note}</small>
                ))}
                <div>
                  <strong>Automatic fallback</strong>
                  <small>
                    Factory uses the original model and effort if the suggested choice is unavailable, checks
                    need diagnosis, or a stage needs repair or another review. Shared Coding and Testing turns
                    keep their original settings.
                  </small>
                </div>
              </>
            )}
            <small>
              Queued and existing tasks keep their settings.{' '}
              {remove
                ? 'New tasks return to the profile defaults.'
                : 'You can remove approved routes here at any time.'}
            </small>
            {!remove && selected.length > limit && (
              <Notice role="alert">
                {limit
                  ? 'Select up to ' + limit + ' changes at a time.'
                  : 'Remove an approved route before adding more.'}
              </Notice>
            )}
            {changed ? (
              <Notice role="alert">Factory changed. Close this dialog and review the latest settings.</Notice>
            ) : scope.live.length > 0 && !example ? (
              <Notice>Wait for active runs to finish.</Notice>
            ) : failed ? (
              <Notice role="alert">{scope.error || 'Could not save routing. Refresh and try again.'}</Notice>
            ) : null}
          </div>
        </Modal>
      )}
    </div>
  )
}

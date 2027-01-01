import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog, Select, Switcher } from '../../design-system'
import type { Board } from './Automations'
import { AutomationEditor } from './AutomationEditor'
import { ExecutionInspector } from './ExecutionInspector'

const modes = ['Overview', 'Edit', 'Inspect'] as const
type Mode = (typeof modes)[number]
export function AutomationModes({ board, children }: { board: Board; children: ReactNode }) {
  const { dialog, data, open, busy, pending } = board
  const editing = dialog?.type === 'edit' ? dialog : undefined
  const inspecting = dialog?.type === 'inspect'
  const mode: Mode = editing ? 'Edit' : inspecting ? 'Inspect' : 'Overview'
  const [recent, remember] = useState('')
  const [discard, ask] = useState<{ go: () => void }>()
  const panel = useId()
  const bar = useRef<HTMLDivElement>(null)
  const id = editing?.id ?? (inspecting ? dialog.id : undefined)
  const last = data?.rules.find((r) => r.id === (id ?? recent))
  useLayoutEffect(() => {
    if (id) remember(id)
    if (mode !== 'Overview') bar.current?.scrollIntoView({ block: 'nearest' })
  }, [id, mode])
  if (!data) return <>{children}</>
  const dirty =
    editing?.history && JSON.stringify(editing.history.present) !== JSON.stringify(editing.initial)
  function navigate(next: Mode, target?: string) {
    const rule = target
      ? data?.rules.find((r) => r.id === target)
      : (last ??
        (next === 'Inspect'
          ? data?.rules.filter((r) => r.last).sort((a, b) => b.last!.at - a.last!.at)[0]
          : undefined) ??
        data?.rules[0])
    const go = () => {
      if (next === 'Overview') open()
      if (next === 'Edit') rule ? board.edit(rule) : board.create()
      if (next === 'Inspect') open({ type: 'inspect', id: rule?.id })
    }
    if (dirty) ask({ go })
    else go()
  }
  const current = data.rules.find((r) => r.id === id)
  return (
    <div className="auto-modes">
      <div ref={bar} className="line auto-mode-bar">
        <Switcher
          fit
          label="Automation canvas"
          options={modes}
          value={mode}
          onChange={(next) => navigate(next)}
          panelId={panel}
          disabled={pending}
        />
        {mode !== 'Overview' && !!data.rules.length && (
          <Select
            label="Workflow"
            value={current?.id ?? ''}
            triggerLabel={current?.config.name ?? (editing ? 'New automation' : 'Select workflow')}
            options={data.rules.map((r) => ({ value: r.id, label: r.config.name }))}
            onChange={(key) => {
              if (key !== id) navigate(mode, key)
            }}
            disabled={pending}
          />
        )}
      </div>
      <div id={panel} role="tabpanel" aria-label={mode}>
        {editing ? (
          <AutomationEditor
            key={editing.id ?? ''}
            id={editing.id}
            stale={!!editing.id && JSON.stringify(current?.config) !== JSON.stringify(editing.initial)}
            config={editing.history?.present ?? editing.initial}
            canUndo={!!editing.history?.past.length}
            canRedo={!!editing.history?.future.length}
            set={board.setDraft}
            profiles={data.profiles ?? {}}
            waiting={!!current?.approval}
            offset={data.offset}
            available={data.available}
            busy={pending || busy}
            error={board.error}
            close={() => open()}
            save={(c) => board.submit(editing.id ? 'PUT' : 'POST', editing.id ? '/' + editing.id : '', c)}
          />
        ) : inspecting ? (
          <ExecutionInspector
            key={id}
            rule={current}
            running={!!current && data.active === id}
            stage={data.stage}
            error={board.error}
          />
        ) : (
          children
        )}
      </div>
      {discard && (
        <ConfirmDialog
          title="Discard workflow changes?"
          action="Discard changes"
          onCancel={() => ask(undefined)}
          onConfirm={() => {
            ask(undefined)
            discard.go()
          }}
        >
          Switching away will discard your unsaved edits.
        </ConfirmDialog>
      )}
    </div>
  )
}

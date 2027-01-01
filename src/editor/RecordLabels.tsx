import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../design-system/workspaceGlyphs'
import { Plus, X } from 'lucide-react'
import { useControlMotion } from '../design-system/motion'
import { MenuList, Popover, Tooltip } from '../design-system/primitives'
import type { FieldProps } from '../domains/contracts'

export function RecordLabels({ item, items, update }: FieldProps) {
  const labels = item.labels ?? []
  const { interactive } = useControlMotion()
  return (
    <div className="line ed-labels">
      {labels.map((label) => (
        <Tooltip
          {...interactive}
          key={label}
          variant="property"
          aria-label={'Remove label ' + label}
          hint={label}
          onClick={(event) => {
            const next = event.currentTarget.nextElementSibling
            if (next instanceof HTMLButtonElement) next.focus()
            update({ labels: labels.filter((name) => name !== label) })
          }}
        >
          <TwoToneIcon {...workspaceGlyphs.tag} size={16} />
          <span className="clip">{label}</span>
          <X />
        </Tooltip>
      ))}
      <Popover
        kind="listbox"
        label={labels.length >= 50 ? 'Maximum of 50 labels reached' : 'Add label'}
        disabled={labels.length >= 50}
        surface="ds-single"
        trigger={
          labels.length ? (
            <Plus />
          ) : (
            <>
              <TwoToneIcon {...workspaceGlyphs.tag} size={16} />
              Add label
            </>
          )
        }
      >
        {(close) => (
          <LabelPicker
            labels={labels}
            items={items}
            add={(name) => {
              close()
              update({ labels: [...labels, name] })
            }}
          />
        )}
      </Popover>
    </div>
  )
}

type PickerProps = Pick<FieldProps, 'items'> & { labels: string[]; add: (name: string) => void }

function LabelPicker({ labels, items, add }: PickerProps) {
  const selected = new Set(labels.map((label) => label.toLowerCase()))
  const choices = new Map<string, string>()
  for (const item of items) {
    for (const label of item.labels ?? []) {
      const key = label.toLowerCase()
      if (label.trim() && !selected.has(key)) choices.set(key, label)
    }
  }
  return (
    <MenuList
      mode="single"
      label="Label"
      placeholder="Find or create a label…"
      selected={labels}
      allowCreate
      options={Array.from(choices.values(), (label) => ({
        value: label,
        label,
        icon: <TwoToneIcon {...workspaceGlyphs.tag} size={16} />,
      }))}
      choose={add}
    />
  )
}

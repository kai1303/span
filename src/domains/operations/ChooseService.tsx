import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { EmptyState, Modal, MotionButton, SearchField } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { RecordItem } from '../../workspace'
import './service.css'

type Props = { items: RecordItem[]; close: () => void; choose: (service: RecordItem) => void }

export function ChooseService({ items, close, choose }: Props) {
  const [search, setSearch] = useState('')
  const { interactiveRow } = useControlMotion()
  const services = items
    .filter(
      (row) =>
        row.service &&
        [row.title, row.service.teamName, row.service.repository]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => a.title.localeCompare(b.title))
  return (
    <Modal title="Choose a service for this deployment" size="compact" onClose={close}>
      <div className="service-picker">
        <SearchField
          data-initial
          label="Search services"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {services.map((row) => (
          <MotionButton key={row.id} {...interactiveRow} className="line" onClick={() => choose(row)}>
            <TwoToneIcon {...workspaceGlyphs.services} size={16} />
            <span className="clip">{row.title}</span>
            <small className="end clip">{row.service?.teamName}</small>
            <ChevronRight />
          </MotionButton>
        ))}
        {!services.length && <EmptyState variant="inline">No matching services</EmptyState>}
      </div>
    </Modal>
  )
}

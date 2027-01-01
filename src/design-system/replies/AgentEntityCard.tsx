import { TwoToneIcon, type TwoToneGlyph } from '../TwoToneIcon'
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { ArrowUpRight, ChevronDown, FileText, type LucideIcon } from 'lucide-react'
import { Button, Collapse, Initials, Pill, TooltipLink } from '../primitives'
import './entity-card.css'

// The host supplies display fields for this turn. Model output can only reference a key.
export type AgentEntity = {
  href: string
  title: string
  label: string
  fields?: [string, string][]
  icon?: LucideIcon
  glyph?: TwoToneGlyph
  avatar?: boolean
  status?: string
  tone?: ComponentProps<typeof Pill>['tone']
  openLabel?: string
}
export type EntityIndex = ReadonlyMap<string, AgentEntity>
export const EntityContext = createContext<EntityIndex | undefined>(undefined)

export function AgentEntityCard({ entity, children }: { entity: AgentEntity; children?: ReactNode }) {
  const Icon = entity.icon ?? FileText
  return (
    <TooltipLink
      className="ar-entity-inline"
      href={entity.href}
      aria-label={entity.openLabel}
      hint={entity.title}
      preview={
        <span className="ar-entity-preview">
          <span className="ar-entity-title">
            {entity.title}
            <ArrowUpRight aria-hidden />
          </span>
          <span className="ar-entity-label">
            {entity.label}
            {entity.status && <Pill tone={entity.tone}>{entity.status}</Pill>}
          </span>
          {!!entity.fields?.length && (
            <span className="ar-entity-fields">
              {entity.fields.map(([name, value]) => (
                <span key={name}>
                  <span>{name}</span>
                  <span>{value}</span>
                </span>
              ))}
            </span>
          )}
        </span>
      }
    >
      <span className="ar-entity-icon" aria-hidden>
        {entity.avatar ? (
          <Initials name={entity.title} />
        ) : entity.glyph ? (
          <TwoToneIcon {...entity.glyph} size={16} />
        ) : (
          <Icon />
        )}
      </span>
      {children ?? entity.title}
    </TooltipLink>
  )
}

export function AgentEntityList({ entities }: { entities: readonly AgentEntity[] }) {
  const [more, expand] = useState(false)
  const row = (entity: AgentEntity) => (
    <div key={entity.href} className="ar-entity-row">
      <AgentEntityCard entity={entity} />
      {entity.status && <Pill tone={entity.tone}>{entity.status}</Pill>}
    </div>
  )
  return (
    <div className="ar-entities" role="group" aria-label="Workspace records">
      {entities.slice(0, 3).map(row)}
      {entities.length > 3 && (
        <>
          <Collapse open={more}>
            <div className="ar-entities">{entities.slice(3).map(row)}</div>
          </Collapse>
          <Button variant="quiet" aria-expanded={more} onClick={() => expand(!more)}>
            {more ? 'Show fewer records' : 'Show ' + (entities.length - 3) + ' more'}{' '}
            <ChevronDown aria-hidden />
          </Button>
        </>
      )}
    </div>
  )
}

export function ReferencedEntities({ hrefs }: { hrefs: string[] }) {
  const records = useContext(EntityContext)
  const entities = hrefs.flatMap((href) => records?.get(href) ?? [])
  return (
    <>
      {!!entities.length && <AgentEntityList entities={entities} />}
      {entities.length < hrefs.length && (
        <div className="ar-entity-missing">
          {entities.length
            ? 'Some records are unavailable in this reply.'
            : 'Record unavailable in this reply.'}
        </div>
      )}
    </>
  )
}

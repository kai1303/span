import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, Plus } from 'lucide-react'
import {
  Anchor,
  Button,
  EmptyState,
  Panel,
  Pill,
  SearchField,
  Switcher,
  useControlMotion,
} from '../design-system'
import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { isContributor } from '../domains/workspace/identity'
import { example } from '../domains/workspace/repository'
import { extensions, type ExtensionProps } from './extensions'
import { useExtensions } from './extensionPreferences'
import { navigationGlyphs } from './navigationGlyphs'
import './extensions.css'

const tabs = ['Discover', 'Installed', 'Updates'] as const
export default function ExtensionCatalog({ query }: ExtensionProps) {
  const { installed, setInstalled } = useExtensions()
  const { update } = useControlMotion()
  const [search, filter] = useState('')
  const [message, report] = useState('')
  const tab = tabs.find((t) => t.toLowerCase() === new URLSearchParams(query).get('view')) ?? 'Discover'
  const listings = extensions.flatMap(({ key, label, contributor, listing }) =>
    listing && (!isContributor || contributor) ? [{ key, label, ...listing }] : [],
  )
  const rows = listings.filter(
    (e) =>
      (tab !== 'Installed' || installed(e.key)) &&
      [e.label, e.summary, e.access, e.release].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <div className="ext-catalog">
      <div className="line ext-tools">
        <Switcher
          fit
          label="Extension catalog"
          options={tabs}
          value={tab}
          onChange={(next) => {
            location.hash = '/extensions?view=' + next.toLowerCase()
          }}
        />
        <SearchField
          label="Search extensions"
          value={search}
          onChange={(event) => filter(event.target.value)}
        />
      </div>
      <small role="status">
        {message ||
          (tab === 'Updates'
            ? 'These built-in features update with Span.'
            : 'Install adds a sidebar link in this workspace. Removing it keeps your settings, connections and running jobs.')}
      </small>
      <motion.div key={tab} {...update} className="ext-list">
        {rows.map((e) => {
          const active = installed(e.key)
          return (
            <Panel className="pane ext-entry" key={e.key} aria-label={e.label}>
              <div className="line">
                <TwoToneIcon {...navigationGlyphs[e.key]!} size={24} />
                <h2>{e.label}</h2>
                {active && <Pill tone="positive">Installed</Pill>}
              </div>
              <p>{tab === 'Updates' ? e.release : e.summary}</p>
              {tab !== 'Updates' && <small>{example ? 'Uses example data only.' : e.access}</small>}
              <div className="line ext-actions">
                {active && (
                  <Anchor className="pill primary" href={'#/' + e.key}>
                    Open <ArrowUpRight />
                  </Anchor>
                )}
                {tab !== 'Updates' && (
                  <Button
                    variant={active ? 'quiet' : 'primary'}
                    aria-label={(active ? 'Remove ' : 'Install ') + e.label}
                    onClick={() => {
                      const saved = setInstalled(e.key, !active)
                      report(
                        e.label +
                          (active ? ' removed from the sidebar.' : ' added to the sidebar.') +
                          (saved ? '' : ' Browser storage unavailable. This change lasts until reload.'),
                      )
                    }}
                  >
                    {!active && <Plus />}
                    {active ? 'Remove' : 'Install'}
                  </Button>
                )}
                {!example && tab !== 'Updates' && (
                  <Anchor className="quiet end" href={e.settings}>
                    {e.settings.includes('repositories') ? 'Repositories' : 'Settings'}
                  </Anchor>
                )}
              </div>
            </Panel>
          )
        })}
        {!rows.length && (
          <EmptyState>
            {search ? 'No matching extensions.' : 'No extensions installed. Find one in Discover.'}
          </EmptyState>
        )}
      </motion.div>
    </div>
  )
}

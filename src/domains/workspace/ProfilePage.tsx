import { useState, useSyncExternalStore } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Button, Field, Initials, Input, Panel, Switcher, toast } from '../../design-system/primitives'
import type { WorkspaceRole } from '../../shell/entry'
import { getThemePreference, setThemePreference, subscribeTheme, type ThemePreference } from '../../theme'
import type { RecordItem } from '../../workspace'
import { useGitHubResource } from './githubClient'
import { LearningSummary } from './LearningSummary'
import type { BriefingModel } from './home/useBriefing'
import { displayName, nameLimit, workspaceIdentity } from './profile'
import { readProfileName, writeProfileName } from './profileStorage'
import { endpoint, example } from './repository'
import { useSavedSearches } from './search/SavedSearches'
import './profile.css'

const themes = {
  light: { label: 'Light', icon: <Sun aria-hidden /> },
  dark: { label: 'Dark', icon: <Moon aria-hidden /> },
  system: { label: 'System', icon: <Monitor aria-hidden /> },
}

export function ProfilePage({
  role,
  items,
  briefing,
}: {
  role: WorkspaceRole
  items: RecordItem[]
  briefing: BriefingModel
}) {
  const theme = useSyncExternalStore(subscribeTheme, getThemePreference, () => 'dark' as ThemePreference)
  const { me } = useSavedSearches()
  const { data, offline } = useGitHubResource('')
  const identity = workspaceIdentity(items, me, offline ? undefined : data)
  const [saved, setSaved] = useState(() => readProfileName(endpoint))
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState('')
  const roleName = role === 'ic' ? 'Individual contributor' : 'Engineering manager'
  const name = saved || identity.name
  const value = draft ?? name
  const next = displayName(value)
  const invalid = draft !== undefined && !next

  function cancel() {
    setDraft(undefined)
    setError('')
  }

  function commit(value: string | null) {
    if (!writeProfileName(endpoint, value)) {
      setError('Could not ' + (value === null ? 'reset' : 'save') + ' your name in this browser.')
      return
    }
    setSaved(value ?? '')
    cancel()
    toast.success(value === null ? 'Display name reset' : 'Display name saved')
  }

  return (
    <div className="profile-page">
      <h1>Profile</h1>
      <Panel aria-labelledby="profile-identity">
        <h2 id="profile-identity">Identity</h2>
        <div className="line profile-summary">
          <Initials name={name || identity.username || roleName} />
          <div>
            <strong>{name || identity.username || 'No display name'}</strong>
            <small>
              {roleName} · {role.toUpperCase()}
              {example && ' · Example'}
            </small>
          </div>
        </div>
        <div className="profile-row">
          <span>GitHub username</span>
          {identity.username ? <span>@{identity.username}</span> : <small>Not available</small>}
        </div>
        <form
          className="profile-row"
          onSubmit={(event) => {
            event.preventDefault()
            if (next && next !== name) commit(next)
          }}
        >
          <Field htmlFor="profile-name">Display name</Field>
          <div className="profile-editor">
            <Input
              id="profile-name"
              aria-describedby="profile-hint"
              aria-invalid={invalid}
              autoComplete="off"
              maxLength={nameLimit}
              placeholder="Enter your name"
              value={value}
              onChange={(event) => {
                setDraft(event.target.value)
                setError('')
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) cancel()
              }}
            />
            <small id="profile-hint" role={error || invalid ? 'alert' : undefined}>
              {error || (invalid ? 'Enter a nonblank name.' : 'Only for this workspace in this browser.')}
            </small>
            <div className="line">
              <Button variant="quiet" disabled={!saved} onClick={() => commit(null)}>
                Reset
              </Button>
              <Button
                variant="pill"
                className="end"
                disabled={draft === undefined && !error}
                onClick={cancel}
              >
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={!next || next === name}>
                Save
              </Button>
            </div>
          </div>
        </form>
      </Panel>
      <Panel aria-labelledby="profile-appearance">
        <h2 id="profile-appearance">Appearance</h2>
        <div className="profile-row">
          <span>Theme</span>
          <Switcher
            label="Theme"
            options={['light', 'dark', 'system'] as const}
            value={theme}
            optionLabel={(option) => themes[option].label}
            icon={(option) => themes[option].icon}
            onChange={setThemePreference}
          />
        </div>
      </Panel>
      {!example && <LearningSummary briefing={briefing} />}
    </div>
  )
}

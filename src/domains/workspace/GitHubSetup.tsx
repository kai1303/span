import { useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { motion } from 'motion/react'
import {
  Button,
  Checkbox,
  Field,
  SearchField,
  MotionButton,
  Pill,
  useControlMotion,
} from '../../design-system'
import { defaults, repositoryChoices, type Selection } from './github'
import { isContributor } from './identity'
import type { Status } from './githubClient'

const groups = [
  [
    'Data to sync',
    [
      ['requests', 'Review requests'],
      ['firstReview', 'Time to first review'],
      ['mergeTime', 'Merge time'],
      ['flow', 'Flow intelligence · PR timelines and merge commits'],
    ],
  ],
  [
    'Show in Span',
    [
      ['delivery', 'Delivery'],
      ['insights', 'Insights'],
    ],
  ],
] as const

type Props = {
  data: Status
  disabled: boolean
  save: (settings: Selection) => void
  refresh: () => void
  cancel: () => void
}
export function GitHubSetup({ data, disabled, save, refresh, cancel }: Props) {
  const [choice, choose] = useState(data.selection ?? defaults)
  const [input, search] = useState('')
  const {
    interactive: { whileTap, transition },
    reveal,
    update,
  } = useControlMotion()
  const { repos } = choice
  const matches = repositoryChoices(data.discovery?.repos ?? [], repos, input)
  const valid =
    (!choice.engineering || choice.flow) &&
    (!choice.flow || choice.insights) &&
    (choice.personal || choice.people || groups.every(([, fields]) => fields.some(([key]) => choice[key])))
  return (
    <motion.div {...reveal} className="gh-editor">
      {choice.flow && !choice.insights && (
        <small role="alert">Enable Insights to show Flow intelligence.</small>
      )}
      <div className="line">
        <h3>Repositories</h3>
        <motion.span role="status" {...update} key={repos.length}>
          <Pill tone={repos.length ? 'accent' : 'neutral'}>{repos.length} of 10</Pill>
        </motion.span>
        <Button variant="action" className="end gh-secondary" disabled={disabled} onClick={refresh}>
          <RefreshCw />
          {data.discovery ? 'Refresh list' : 'Load repositories'}
        </Button>
      </div>
      {!!repos.length && (
        <div className="line gh-chosen">
          {repos.map((repo) => (
            <MotionButton
              whileTap={whileTap}
              transition={transition}
              variant="pill"
              className="gh-link"
              key={repo}
              aria-label={'Remove ' + repo}
              disabled={disabled}
              onClick={() => choose({ ...choice, repos: repos.filter((r) => r !== repo) })}
            >
              <span className="clip">{repo}</span>
              <X />
            </MotionButton>
          ))}
        </div>
      )}
      {repos.length < 10 && (
        <>
          <SearchField
            className="gh-query"
            data-initial
            label="Search repositories"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search recent repositories or paste a GitHub URL"
            disabled={disabled}
            value={input}
            onChange={(e) => search(e.target.value)}
          />
          <div className="gh-matches" role="group" aria-label="Available repositories">
            {matches.map((repo) => (
              <Field className="line ic-setup-option" key={repo}>
                <Checkbox
                  checked={false}
                  disabled={disabled}
                  onChange={() => {
                    choose({ ...choice, repos: [...repos, repo] })
                    search('')
                  }}
                />
                <span className="clip">{repo}</span>
              </Field>
            ))}
            {!matches.length && (
              <small>
                {input
                  ? 'No match. Enter the full owner/repository name or GitHub URL.'
                  : 'Enter owner/repository or paste a GitHub URL.'}
              </small>
            )}
          </div>
        </>
      )}
      <div className="gh-options">
        {groups.map(([title, fields]) => (
          <div role="group" aria-label={title} className="ic-setup-group" key={title}>
            <h3>{title}</h3>
            {fields.map(([key, label]) => (
              <Field key={key} className="line ic-setup-option">
                <Checkbox
                  checked={!!choice[key]}
                  disabled={disabled}
                  onChange={(e) => choose({ ...choice, [key]: e.target.checked })}
                />
                {label}
              </Field>
            ))}
          </div>
        ))}
      </div>
      {isContributor && (
        <>
          <Field className="line ic-setup-option">
            <Checkbox
              checked={!!choice.personal}
              disabled={disabled}
              onChange={(e) => choose({ ...choice, personal: e.target.checked })}
            />
            My pull requests and review inbox
          </Field>
          <small>
            Show your open PRs and direct review requests in Pull requests and Home. Save titles, authors,
            request times, checks and merge status locally from the 50 most recently updated open PRs per
            repository. Enable Flow intelligence and Insights for linked tasks in Knowledge.
          </small>
          <Field className="line ic-setup-option">
            <Checkbox
              checked={!!choice.engineering}
              disabled={disabled}
              onChange={(e) => choose({ ...choice, engineering: e.target.checked })}
            />
            CI checks and my review activity
          </Field>
          <small>
            Save the latest PR commit, check names and results, review decision, authorship flag and dates of
            your submitted reviews. Used in task traces and standups. Requires Flow intelligence and Insights.
          </small>
          {choice.engineering && !choice.flow && (
            <small role="alert">Enable Flow intelligence to sync checks and reviews.</small>
          )}
        </>
      )}
      {choice.flow && (
        <small>
          Save PR numbers, titles, merge commits and review timing locally. Deployment timelines use this
          sample to link releases with PRs and tasks. The Knowledge graph and Agent can trace linked PR
          numbers, review activity and merge commits. Insights samples up to 50 recent open PRs and 50 recent
          merges per repository on each sync. It retains up to 250 merges for 180 days. Review text stays on
          GitHub.
        </small>
      )}
      {!isContributor && (
        <>
          <Field className="line ic-setup-option">
            <Checkbox
              checked={!!choice.people}
              disabled={disabled}
              onChange={(e) => choose({ ...choice, people: e.target.checked })}
            />
            Contribution history for People
          </Field>
          <small>
            Save author and reviewer IDs, usernames, pull request titles and dates locally. Each sync samples
            the latest 50 updated merges per repository and their first 30 reviews. History covers up to 180
            days and 250 merges per repository.
          </small>
        </>
      )}
      {!valid && <p role="alert">Choose at least one data type and one destination.</p>}
      <div className="line gh-submit">
        <small>
          {repos.length ? 'Only selected repositories will sync.' : 'Choose a repository to continue.'}
        </small>
        {data.connected && (
          <Button variant="action" className="gh-secondary" disabled={disabled} onClick={cancel}>
            Cancel
          </Button>
        )}
        <MotionButton
          whileTap={whileTap}
          transition={transition}
          variant="primary"
          disabled={
            !valid || !repos.length || disabled || JSON.stringify(choice) === JSON.stringify(data.selection)
          }
          onClick={() => save(choice)}
        >
          {data.activity === 'sync' ? 'Syncing…' : data.connected ? 'Save and sync' : 'Connect GitHub'}
        </MotionButton>
      </div>
    </motion.div>
  )
}

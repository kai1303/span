import { createHash } from 'node:crypto'
import { draftItem, emptyWorkspace } from '../src/workspace.ts'

// Fixed clock, synthetic identities, no workspace reads or writes. Simulate already reviewed
// claims within the sync ledger's 300-entry bound. Grow the structured history independently.
export function scaleData(count) {
  if (!Number.isInteger(count) || count < 1 || count > 10000) throw Error('Expected 1–10000 changes')
  const today = '2026-12-26'
  const now = Date.parse(today + 'T09:00:00Z')
  const items = [],
    pulls = [],
    claims = [],
    cases = []
  const add = (kind, id, title, fields = {}) =>
    items.push({ ...draftItem(kind), id, title, updated: now, status: 'In Progress', ...fields })
  const repos = [
    'payments',
    'checkout',
    'ledger',
    'orders',
    'catalog',
    'identity',
    'events',
    'search',
    'billing',
    'notifications',
  ].slice(0, count)
  add('objective', 'goal', 'Synthetic checkout reliability')
  for (const name of repos) {
    add('person', 'owner-' + name, name + ' lead')
    add('project', 'project-' + name, name + ' reliability', { objectiveId: 'goal', owner: 'owner-' + name })
    add('service', 'service-' + name, name, {
      service: {
        teamName: 'Synthetic',
        tier: 'Standard',
        repository: 'https://github.com/span-fixture/' + name,
        dependencies: name !== 'ledger' && repos.includes('ledger') ? ['service-ledger'] : [],
      },
    })
  }
  add('document', 'notes', 'Synthetic release notes')
  const sample = Math.min(count, 50)
  const detailed = new Set(
    Array.from({ length: sample }, (_, i) => 1 + Math.round((i * (count - 1)) / Math.max(1, sample - 1))),
  )
  for (let i = 1; i <= count; i++) {
    const name = repos[(i - 1) % repos.length]
    const repo = 'span-fixture/' + name
    const number = 1000 + i
    const ref = repo + '#' + number
    const suffix = String(i).padStart(5, '0')
    const sha = createHash('sha256').update(ref).digest('hex').slice(0, 40)
    const merged = now / 1000 - 7200 - (count - i) * 600
    const failed = i % 7 === 0
    const environment = i % 5 === 0 ? 'Staging' : 'Production'
    const outcome = failed ? 'Pipeline failed' : 'Deployed'
    const title = name + ' retry policy ' + suffix
    add('issue', 'task-' + i, title, { projectId: 'project-' + name, owner: 'owner-' + name, labels: [ref] })
    add('deployment', 'deploy-' + i, name + ' rollout ' + suffix, {
      deployment: {
        serviceId: 'service-' + name,
        at: (merged + 3600) * 1000,
        environment,
        outcome,
        revision: i % 2 ? sha : sha.slice(0, 10),
      },
    })
    pulls.push({
      repo,
      number,
      title,
      created: merged - 86400,
      merged,
      sha,
      requested: merged - 10800,
      first: merged - 7200,
      approved: merged - 3600,
      partial: false,
      changes: 0,
      draft: false,
      waiting: false,
      pending: null,
    })
    if (!detailed.has(i)) continue
    const requirement = 'REQ-' + suffix
    const build = 'Build ' + suffix
    const run = 'QA ' + suffix
    const artifact = 'image-' + suffix
    const fact = (app, from, subject, builtin, verb, to, object) => {
      claims.push({
        id: builtin + '-' + i,
        app,
        title: 'Synthetic change ' + suffix,
        url: app === 'documents' ? '#/documents/notes' : '',
        approved: true,
        automatic: false,
        relation: 'custom',
        subject,
        object,
        pattern: { from, verb, to },
        definition: { status: 'certified', builtin, aliases: [], version: 1 },
        quote: subject + ' ' + verb + ' ' + object + '.',
      })
    }
    fact('googlemeet', 'pull request', ref, 'implements', 'implements', 'requirement', requirement)
    fact('slack', 'build', build, 'builtFrom', 'was built from', 'commit', sha)
    fact('slack', 'test run', run, 'testsBuild', 'tests', 'build', build)
    fact(
      'slack',
      'test run',
      run,
      failed ? 'failedTest' : 'passedTest',
      failed ? 'failed' : 'passed',
      'test case',
      name + ' retry check',
    )
    fact('documents', 'build', build, 'producesArtifact', 'produces', 'artifact', artifact)
    fact('documents', 'release', 'Release ' + suffix, 'packagesArtifact', 'packages', 'artifact', artifact)
    cases.push({ requirement, ref, sha, run, failed, environment })
  }
  return {
    synthetic: true,
    today,
    data: { ...emptyWorkspace, items },
    development: { now, pulls },
    claims,
    cases,
  }
}

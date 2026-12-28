import { draftItem } from '../src/workspace.ts'
import { readRoute } from '../src/shell/navigation.ts'
const item = (kind, id, title, extra = {}) => ({ ...draftItem(kind), id, title, ...extra })
const proof = (id, subject, from, verb, object, to, extra = {}) => ({
  id,
  subject,
  object,
  approved: true,
  automatic: true,
  app: 'slack',
  title: 'Slack · engineering',
  url: 'https://example.slack.com/archives/C123/p12345',
  revision: 'one-shared-message',
  quote: [subject, verb, object].join(' ') + '.',
  observedAt: 1,
  relation: 'custom',
  pattern: { from, verb, to },
  definition: { status: 'certified', description: verb, version: 1, aliases: [] },
  ...extra,
})
const api = proof('first', 'Checkout API', 'api', 'calls', 'Billing API', 'api')
const storefront = proof('second', 'Storefront', 'component', 'calls', 'Checkout API', 'api', {
  app: 'googlemeet',
  revision: 'meeting',
  title: 'Reliability review',
  url: 'https://meet.google.com/example',
  quote: 'During the retry storm, Storefront calls Checkout API.',
})
const team = proof('third', 'Commerce Team', 'team', 'maintains', 'Storefront', 'component', {
  app: 'documents',
  url: '#/documents/catalog',
  title: 'Team responsibilities',
})
const other = proof('other', 'Archive Team', 'team', 'maintains', 'Archive API', 'api')
const upstream = proof('provider', 'Billing API', 'api', 'calls', 'Archive API', 'api')
const claims = [other, upstream, team, storefront, api]
const source = {
  page: readRoute('#/knowledge').page,
  claims,
  items: [item('document', 'catalog', 'Team responsibilities', { body: 'DO NOT SEND FULL DOCUMENT' })],
  today: '2026-12-27',
}

export { item, proof, storefront, claims, source }

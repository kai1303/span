import type { Claim } from './knowledge.ts'

type Reference = { key: string; label: string }
type Origin = Reference & {
  type: 'message' | 'transcript'
  channel?: Reference
  conversation?: Reference
}

// Project only accepted source revisions. A Slack message can be assigned
// to a thread only if its permalink provides the thread timestamp.
export function communicationSource(claim: Claim): Origin | undefined {
  const { revision, title, url } = claim
  if (!revision || (claim.app !== 'slack' && claim.app !== 'googlemeet')) return
  if (claim.app === 'googlemeet') {
    return {
      type: 'transcript',
      label: title,
      key: revision,
      conversation: { key: 'meet:' + revision, label: title + ' conversation' },
    }
  }
  const message: Origin = { type: 'message', key: revision, label: title }
  if (!url || !URL.canParse(url)) return message
  const link = new URL(url)
  if (link.protocol !== 'https:' || !/(^|\.)slack\.com$/.test(link.hostname)) return message
  const channel = link.pathname.match(/^\/archives\/([CG][A-Z0-9]+)\/p\d+/)?.[1]
  if (!channel) return message
  const key = link.hostname + '/' + channel
  const name = title.match(/^(?:Mention|Message|Reply) · ([\w.-]+) · /)?.[1]
  const label = name ? '#' + name : channel
  message.channel = { key, label }
  const thread = link.searchParams.get('thread_ts')
  if (thread && /^\d+\.\d+$/.test(thread))
    message.conversation = { key: key + '/' + thread, label: label + ' thread' }
  return message
}

export type SlackHistory = { channels: string[]; threads: string[] }

const id = /^[CG][A-Z0-9]{1,31}$/
const split = (s: string) =>
  s
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
function rootLink(value: string) {
  if (!URL.canParse(value)) return ''
  const url = new URL(value)
  const path = /^\/archives\/([CG][A-Z0-9]{1,31})\/p(\d{16})\/?$/.exec(url.pathname)
  if (
    !path ||
    url.protocol !== 'https:' ||
    !url.hostname.endsWith('.slack.com') ||
    url.username ||
    url.password ||
    url.port
  )
    return ''
  const root = url.searchParams.get('thread_ts')
  if (root !== null && !/^\d{10}\.\d{6}$/.test(root)) return ''
  return url.origin + '/archives/' + path[1] + '/p' + (root?.replace('.', '') ?? path[2])
}

export function slackSelection(channels: string, threads: string): SlackHistory {
  return {
    channels: [...new Set(split(channels.toUpperCase()))].sort(),
    threads: [...new Set(split(threads).map(rootLink))].sort(),
  }
}

export function historyError({ channels, threads }: SlackHistory) {
  if (channels.length > 5 || threads.length > 5) return 'Choose up to five channels and five threads.'
  if (channels.some((c) => !id.test(c)))
    return 'Enter channel IDs beginning with C or G. Direct messages are excluded.'
  if (threads.some((t) => !t || t.length > 256 || rootLink(t) !== t))
    return 'Paste a Slack message link from the channel. Direct messages are excluded.'
  if (!channels.length && !threads.length) return 'Add a channel ID or thread link to start.'
  return ''
}

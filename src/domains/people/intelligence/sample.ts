import { moveDay, parseDay } from '../../../design-system/dates.ts'
import type { GitHubUser } from '../../workspace/github.ts'

export function sampleHistory(today: string) {
  const maya = { id: 'example-maya', login: 'maya-example' },
    leo = { id: 'example-leo', login: 'leo-example' }
  const guest = { id: 'example-guest', login: 'guest-example' }
  const at = (n: number) => parseDay(moveDay(today, -n)).getTime() / 1000 + 3600 * 10
  function pull(number: number, title: string, author: GitHubUser, reviewer: GitHubUser, n: number) {
    return { number, title, author, merged: at(n), reviews: [{ user: reviewer, at: at(n) - 3600 }] }
  }
  return [
    {
      repo: 'example/platform',
      history: [
        pull(41, 'Add queue saturation alerts', maya, leo, 2),
        pull(39, 'Tune database failover', maya, leo, 4),
        pull(36, 'Trace cache misses', maya, leo, 9),
        pull(29, 'Rotate logs', leo, maya, 36),
      ],
    },
    {
      repo: 'example/checkout',
      history: [
        pull(88, 'Retry payment callbacks', leo, maya, 3),
        pull(84, 'Improve checkout accessibility', leo, maya, 6),
        pull(83, 'Add localized receipts', guest, maya, 7),
        pull(77, 'Check request timeouts', maya, leo, 16),
      ],
    },
  ]
}

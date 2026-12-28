import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { query } from '../server/clickhouse.ts'

export async function isolatedWorkspace(run) {
  const database = 'workspace_test_' + randomBytes(12).toString('hex')
  let child
  async function stop() {
    if (child?.pid && child.exitCode == null && child.signalCode == null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  }
  async function start() {
    await stop()
    child = spawn('./backend/target/release/workspace-api', [], {
      env: { ...process.env, WORKSPACE_TEST_DB: database },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const ready = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) }).then(([line]) => line.toString()),
      once(child, 'exit').then(() => null),
    ])
    if (!ready?.includes('Workspace API ready at http://127.0.0.1:5188'))
      throw Error('Test API failed to start')
  }
  try {
    await start()
    await run(start, database, stop)
  } finally {
    await stop()
    await query('DROP DATABASE IF EXISTS ' + database + '_ic SYNC')
    await query('DROP DATABASE IF EXISTS ' + database + ' SYNC')
  }
}

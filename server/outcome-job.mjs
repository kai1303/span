// launchd runs this job separately from the UI and API. Only stop a server this job started.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access } from 'node:fs/promises'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

function listening(port) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    socket.on('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('error', (error) => (error.code === 'ECONNREFUSED' ? resolve(false) : reject(error)))
  })
}

export async function withDatabase(cwd, port, check) {
  let database
  let stopped
  try {
    if (!(await listening(port))) {
      if (process.env.WORKSPACE_TEST_DB) throw Error('Start the test database.')
      await Promise.all(['password', 'config.xml', 'db'].map((name) => access(join(cwd, name))))
      database = spawn('clickhouse', ['server', '--config-file=config.xml'], {
        cwd,
        stdio: 'ignore',
        env: { ...process.env, CLICKHOUSE_WATCHDOG_ENABLE: '0' },
      })
      stopped = once(database, 'exit').catch(() => [])
      for (let tries = 0; !(await listening(port)); tries++) {
        if (!database.pid || database.exitCode !== null || database.signalCode || tries >= 200)
          throw Error('Database unavailable.')
        await wait(100)
      }
    }
    return await check()
  } finally {
    if (database?.pid && database.exitCode === null && !database.signalCode) database.kill('SIGTERM')
    await stopped
  }
}

async function run() {
  const args = ['--check-outcomes']
  // The running API already owns imports and knowledge extraction.
  if (!process.env.WORKSPACE_TEST_DB && !(await listening(5187))) args.push('--refresh-knowledge')
  const worker = spawn('./backend/target/release/workspace-api', args, {
    stdio: 'ignore',
    env: { ...process.env, SPAN_NODE: process.execPath },
  })
  const [code] = await once(worker, 'exit')
  if (code !== 0) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cwd = join(homedir(), 'Library/Application Support/Workspace-EM')
  try {
    await withDatabase(cwd, 18123, run)
  } catch {
    process.exitCode = 1
  }
}

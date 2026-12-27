import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { query } from '../clickhouse.ts'
import { pipeline, batchSize } from './pipeline.ts'
import { normalize, validateRaw } from './model.ts'
import { personalRecords, mappedSource } from './connectors.ts'

const [command, source, stream] = process.argv.slice(2)
const db = pipeline(query)
const print = (value) => console.log(JSON.stringify(value))
async function exclusive(action) {
  // The OS releases this loopback-only writer guard even after an abrupt exit.
  const lock = createServer((socket) => socket.destroy())
  await new Promise((resolve, reject) => {
    lock.once('error', () => reject(Error('Ingestion writer busy on 127.0.0.1:18124')))
    lock.listen(18124, '127.0.0.1', resolve)
  })
  try {
    return await action()
  } finally {
    lock.close()
  }
}
async function main() {
  const local = personalRecords(query)
  if (command === 'init') {
    await query('CREATE DATABASE IF NOT EXISTS workspace_em')
    const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
    for (const part of sql.replaceAll('{prefix}', 'workspace_em.ingest_').split(';')) {
      if (part.trim()) await query(part)
    }
    return print({ ready: true })
  }
  if (command === 'status') return print(await db.status())
  if (command === 'summary') return print(await db.summary())
  if (command === 'sync') return print(await db.sync(local))
  if (command === 'watch') {
    for (;;) {
      try {
        const result = await exclusive(() => db.sync(local))
        if (result.written) print(result)
      } catch {
        console.error('Sync failed. Check ingestion status. Retrying in one minute.')
      }
      await delay(60000)
    }
  }
  if (command === 'replay') {
    if (!!source !== !!stream) throw Error('Provide both source and stream')
    return print(await db.replay(source ? mappedSource(source, stream) : local))
  }
  if (command === 'import' && source && stream) {
    const adapter = mappedSource(source, stream)
    let batch = [],
      lineNo = 0,
      written = 0
    const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
    for await (const line of input) {
      lineNo++
      if (!line.trim()) continue
      try {
        const e = JSON.parse(line)
        validateRaw(e)
        normalize(e, adapter.map(e))
        batch.push(e)
      } catch {
        throw Error('Invalid import event at line ' + lineNo)
      }
      if (batch.length === batchSize) {
        written += (await db.push(adapter, batch)).written
        batch = []
      }
    }
    if (batch.length) written += (await db.push(adapter, batch)).written
    return print({ source, stream, written })
  }
  throw Error(
    'Usage: init | sync | watch | status | summary | import SOURCE STREAM < file.jsonl | replay [SOURCE STREAM]',
  )
}
try {
  if (['watch', 'status', 'summary'].includes(command)) await main()
  else await exclusive(main)
} catch (e) {
  console.error(e instanceof SyntaxError ? 'Invalid source JSON' : e.message)
  process.exitCode = 1
}

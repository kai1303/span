// Real local server, temporary root and ephemeral port. No personal config or data.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { withDatabase } from '../server/outcome-job.mjs'

const temp = await mkdtemp(join(tmpdir(), 'span-outcome-'))
const server = createServer().listen(0, '127.0.0.1')
await once(server, 'listening')
const { port } = server.address()
server.close()
await once(server, 'close')
const ping = async () => {
  const res = await fetch('http://127.0.0.1:' + port + '/ping', { signal: AbortSignal.timeout(2000) })
  assert.ok(res.ok)
}
try {
  await mkdir(join(temp, 'db'))
  await writeFile(join(temp, 'password'), 'test')
  await writeFile(
    join(temp, 'config.xml'),
    `<clickhouse>
    <logger><level>error</level><console>1</console></logger>
    <listen_host>127.0.0.1</listen_host><http_port>${port}</http_port>
    <path>./db/</path><tmp_path>./tmp/</tmp_path><user_files_path>./files/</user_files_path>
    <background_schedule_pool_size>8</background_schedule_pool_size>
    <background_message_broker_schedule_pool_size>2</background_message_broker_schedule_pool_size>
    <background_distributed_schedule_pool_size>2</background_distributed_schedule_pool_size>
    <profiles><default><max_threads>2</max_threads></default></profiles>
    <users><default><password>test</password><networks><ip>127.0.0.1</ip></networks><profile>default</profile><quota>default</quota></default></users>
    <quotas><default/></quotas></clickhouse>`,
  )
  await withDatabase(temp, port, async () => {
    await ping()
    await withDatabase(temp, port, ping)
    await ping()
  })
  await assert.rejects(ping)
  console.log(
    'Started a private test ClickHouse instance, reused its listener and stopped only the owned process.',
  )
} finally {
  await rm(temp, { recursive: true, force: true })
}

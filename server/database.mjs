import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
const root = homedir() + '/Library/Application Support/Workspace-EM/'
mkdirSync(root, { recursive: true, mode: 0o700 })
const token = root + 'password'
if (!existsSync(token)) writeFileSync(token, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
const password = readFileSync(token, 'utf8').trim()
if (!/^[a-f0-9]{64}$/.test(password)) throw Error('Invalid database credential')
const config = `<clickhouse>
<logger><level>warning</level><console>1</console></logger>
<listen_host>127.0.0.1</listen_host><http_port>18123</http_port>
<path>./db/</path><tmp_path>./tmp/</tmp_path><user_files_path>./files/</user_files_path>
<max_server_memory_usage>2147483648</max_server_memory_usage>
<background_schedule_pool_size>8</background_schedule_pool_size>
<background_message_broker_schedule_pool_size>2</background_message_broker_schedule_pool_size>
<background_distributed_schedule_pool_size>2</background_distributed_schedule_pool_size>
<background_buffer_flush_schedule_pool_size>2</background_buffer_flush_schedule_pool_size>
<profiles><default><max_threads>4</max_threads></default></profiles>
<users><default><password>${password}</password><networks><ip>127.0.0.1</ip></networks><profile>default</profile><quota>default</quota></default></users>
<quotas><default/></quotas></clickhouse>`
writeFileSync(root + 'config.xml', config, { mode: 0o600 })
const ch = spawn('clickhouse', ['server', '--config-file=config.xml'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, CLICKHOUSE_WATCHDOG_ENABLE: '0' },
})
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => ch.kill('SIGTERM'))
ch.on('exit', (code) => {
  process.exitCode = code ?? 1
})

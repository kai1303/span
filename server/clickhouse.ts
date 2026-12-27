import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
export async function query(sql: string, body = '') {
  const password = (
    await readFile(homedir() + '/Library/Application Support/Workspace-EM/password', 'utf8')
  ).trim()
  const url = new URL('http://127.0.0.1:18123/')
  url.searchParams.set('query', sql)
  url.searchParams.set('wait_end_of_query', '1')
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'X-ClickHouse-User': 'default', 'X-ClickHouse-Key': password },
    body,
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok)
    throw Error(
      'ClickHouse error ' +
        response.status +
        ' (' +
        response.headers.get('x-clickhouse-exception-code') +
        ')',
    )
  return response.text()
}

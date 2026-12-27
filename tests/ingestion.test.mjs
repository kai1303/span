import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { normalize, validateRaw } from '../server/ingestion/model.ts'
import { pipeline, batchSize } from '../server/ingestion/pipeline.ts'
import { mappedSource, personalRecords } from '../server/ingestion/connectors.ts'

const at = Date.UTC(2026, 0, 1, 1)
const event = (id, version, payload) => ({ id, version, at: at + version, payload })
const change = (id, kind, title, more = {}) => ({ id, type: 'record', data: { kind, title, ...more } })
const adapter = mappedSource('fixture', 'events')

test('records match the dashboard contract and retain typed relationships', () => {
  const p = change('T1', 'issue', '  Fix search  ', {
    owner: 'jordan',
    projectId: 'P1',
    people: ['maya', 'maya'],
    objectiveId: 'O1',
  })
  const row = normalize(event('e1', 1, p), p)
  assert.deepEqual(row.edges, [
    ['project', 'P1'],
    ['owner', 'jordan'],
    ['objective', 'O1'],
    ['participant', 'maya'],
  ])
  assert.deepEqual(JSON.parse(row.data), {
    ...p.data,
    title: 'Fix search',
    id: 'T1',
    body: '',
    status: 'Backlog',
    team: false,
    pinned: false,
    start: '',
    target: '',
    updated: at + 1,
  })
})
test('invalid source keys, timestamps and mapped records fail before normalization', async () => {
  assert.throws(() => validateRaw(event("id' OR 1", 1, {})))
  assert.throws(() => validateRaw({ ...event('id', 1, {}), at: NaN }))
  const raw = event('e', 1, {})
  for (const c of [
    change('bad', 'issue', ''),
    change('bad', 'meeting', 'Demo', { time: '28:00', minutes: 15, start: '2026-12-15' }),
    change('bad', 'project', 'Launch', { target: '2026-02-29' }),
    { type: 'identity', id: 'alias', data: { personId: '' } },
    { type: 'activity', id: 'm', data: { kind: 'measurement', title: 'p99' } },
  ])
    assert.throws(() => normalize(raw, c))
  assert.throws(() => mappedSource('personal', 'records'))
  assert.throws(() => pipeline(() => {}, 'db.bad; DROP TABLE'))
  await assert.rejects(
    pipeline(async () => {
      throw Error('Unexpected query')
    }).push(mappedSource("bad'", 'in'), []),
    /source key/,
  )
})
test('a connector cannot stall or loop its cursor', async () => {
  const db = pipeline(async () => '')
  await assert.rejects(
    db.sync({ ...adapter, readPage: async () => ({ events: [], cursor: '', done: false }) }),
    /cursor/,
  )
})
test(
  'ClickHouse sync, restart, replay, identities, aggregates and deletion',
  { skip: process.env.TEST_CLICKHOUSE !== '1' },
  async (t) => {
    const { query } = await import('../server/clickhouse.ts')
    const p = 'workspace_em.ingest_test_' + randomBytes(8).toString('hex') + '_'
    const schema = (
      await readFile(new URL('../server/ingestion/schema.sql', import.meta.url), 'utf8')
    ).replaceAll('{prefix}', p)
    const created = []
    t.after(async () => {
      for (const name of created.reverse()) await query('DROP TABLE IF EXISTS ' + name + ' SYNC')
    })
    async function create(sql) {
      const name = sql.match(/CREATE (?:TABLE|VIEW) IF NOT EXISTS (\S+)/)[1]
      assert.ok(name.startsWith(p))
      await query(sql)
      created.push(name)
    }
    for (const part of schema.split(';')) if (part.trim()) await create(part)
    const db = pipeline(query, p)
    const rows = async (sql) => JSON.parse(await query(sql + ' FORMAT JSON')).data
    const count = async (table) => Number(await query('SELECT count() FROM ' + p + table))
    await t.test('retry and restart use the last successful checkpoint only', async () => {
      let read = 0
      const first = event('e1', 1, change('p1', 'project', 'Alpha'))
      const second = event('e2', 2, change('p1', 'project', 'Beta'))
      const connector = {
        ...adapter,
        stream: 'pages',
        readPage: async (cursor) => {
          if (!read++) throw Object.assign(Error('Temporary'), { retryable: true })
          return cursor === 'a'
            ? { events: [second], cursor: 'b', done: true }
            : { events: [first], cursor: 'a', done: false }
        },
      }
      await assert.rejects(
        db.sync({
          ...connector,
          map: (e) => {
            if (e.id === 'e2') throw Error('Mapping')
            return e.payload
          },
        }),
        /Mapping/,
      )
      assert.equal(await count('raw'), 2)
      assert.equal(await count('history'), 1)
      assert.equal((await db.status())[0].retries, 1)
      const next = pipeline(query, p)
      const result = await next.sync({
        ...connector,
        readPage: async (c) => {
          assert.equal(c, 'a')
          return connector.readPage(c)
        },
      })
      assert.equal(result.written, 1)
      assert.deepEqual(await rows('SELECT title FROM ' + p + 'records'), [{ title: 'Beta' }])
      assert.equal((await next.replay(connector)).written, 0)
      assert.equal(
        (
          await next.replay({
            ...connector,
            mapperVersion: 2,
            map: (r) => change('p1', 'project', 'Replayed ' + r.version),
          })
        ).written,
        2,
      )
      assert.deepEqual(await rows('SELECT title FROM ' + p + 'records'), [{ title: 'Replayed 2' }])
      await assert.rejects(next.push(connector, [{ ...second, at: at + 10 }]), /collision/)
    })
    await t.test(
      'mapping resolves identities retroactively and stale events cannot revive removed objects',
      async () => {
        const a = event('review1', 2, {
          type: 'activity',
          id: 'review1',
          data: { kind: 'review', title: 'Approved', actorId: 'gh42', projectId: 'p1' },
        })
        assert.equal((await db.push(adapter, [a, a])).written, 1)
        assert.equal((await db.push(adapter, [a])).written, 0)
        assert.deepEqual(await rows('SELECT person_id FROM ' + p + 'activities'), [{ person_id: 'gh42' }])
        await db.push(adapter, [
          event('link1', 1, { type: 'identity', id: 'gh42', data: { personId: 'maya' } }),
          event('maya1', 1, change('maya', 'person', 'Maya')),
          event('risk1', 1, change('r1', 'risk', 'Delivery', { projectId: 'p1', owner: 'maya' })),
        ])
        assert.deepEqual(await rows('SELECT day,person_id,project_id,events FROM ' + p + 'daily'), [
          { day: '2026-01-01', person_id: 'maya', project_id: 'p1', events: '1' },
        ])
        assert.equal(await count('attention'), 1)
        assert.equal(await count("relationships WHERE target_id='maya'"), 2)
        await db.push(adapter, [event('delete', 3, { id: 'review1', type: 'activity', data: null })])
        await db.push(adapter, [{ ...a, id: 'late', version: 1 }])
        assert.equal(await count('daily'), 0)
        await db.push(adapter, [event('risk2', 2, change('r1', 'risk', 'Delivery', { status: 'Completed' }))])
        assert.equal(await count('attention'), 0)
      },
    )
    await t.test('a lost acknowledgement after durable insert is safe to retry', async () => {
      let failed = false
      const unstable = pipeline(async (sql, body) => {
        const result = await query(sql, body)
        if (!failed && sql.startsWith('INSERT INTO ' + p + 'history ')) {
          failed = true
          throw Error('Lost response')
        }
        return result
      }, p)
      const connector = {
        ...adapter,
        stream: 'resend',
        readPage: async (cursor) => ({
          events: cursor ? [] : [event('tap', 1, change('t', 'issue', 'One task'))],
          cursor: '1',
          done: true,
        }),
      }
      await assert.rejects(unstable.sync(connector), /Lost response/)
      assert.equal((await db.sync(connector)).written, 0)
      assert.equal(await count("records WHERE id='t'"), 1)
      assert.equal((await db.sync(connector)).written, 0)
    })
    await t.test(
      'local record feed checkpoints a shared revision across page boundaries and respects deletes',
      async () => {
        await create(
          'CREATE TABLE IF NOT EXISTS ' +
            p +
            'changes (revision UInt64,id String,deleted UInt8,payload String,recorded_at DateTime64(3) DEFAULT now64(3)) ENGINE=MergeTree ORDER BY (revision,id)',
        )
        const records = Array.from({ length: batchSize + 3 }, (_, i) => ({
          revision: 1,
          id: 'private' + i,
          deleted: 0,
          payload: JSON.stringify({ title: 'Task ' + i, kind: 'issue' }),
        }))
        const insert = (list) =>
          query(
            'INSERT INTO ' + p + 'changes FORMAT JSONEachRow',
            list.map((r) => JSON.stringify(r)).join('\n') + '\n',
          )
        await insert([...records, { revision: 1, id: '@meta', deleted: 0, payload: '{}' }])
        const local = personalRecords(query, p + 'changes')
        assert.equal((await db.sync(local)).written, records.length)
        assert.equal((await db.sync(local)).written, 0)
        await insert([{ revision: 2, id: 'private0', deleted: 1, payload: '' }])
        assert.equal((await db.sync(local)).written, 1)
        assert.equal(await count("records WHERE source='personal'"), records.length - 1)
        assert.equal((await db.replay(local)).written, 0)
      },
    )
  },
)

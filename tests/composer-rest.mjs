import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedWorkspace } from './rest-fixture.mjs'

const dir = await mkdtemp(join(tmpdir(), 'span-composer-'))
const path = process.env.PATH
const sources = [{ title: 'Article', href: '#/blogs?article=one', text: 'Sample evidence', partial: true }]
const image =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
try {
  // A synthetic app server checks the actual stdio request without invoking a provider.
  await writeFile(
    join(dir, 'codex'),
    `#!/usr/bin/env node
const assert = require('node:assert/strict')
const send = data => console.log(JSON.stringify(data))
require('node:readline').createInterface({ input:process.stdin }).on('line', line => {
  const {id,method,params} = JSON.parse(line)
  if(!id) return
  let result = {}
  if(method==='account/read') result={account:{type:'chatgpt'}}
  if(method==='model/list') result={data:[{isDefault:true,model:'fixture'},{model:'small',displayName:'Small',
    defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium'},{reasoningEffort:'high'}]},
    {hidden:true,model:'hidden'}]}
  if(method==='thread/start') {
    assert.equal(params.model,'small')
    assert.equal(params.sandbox,'read-only')
    assert(params.ephemeral)
    result={thread:{id:'thread'},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}
  }
  if(method==='mcpServerStatus/list') result={data:[],nextCursor:null}
  if(method==='turn/start') {
    assert.equal(params.model,'small')
    assert.equal(params.effort,'high')
    assert.equal(params.input.length,2)
    assert.deepEqual(JSON.parse(params.input[0].text),{question:'Explain this',quote:'Sample passage',sources:${JSON.stringify(sources)}})
    assert.deepEqual(params.input[1],{type:'image',url:'${image}'})
    send({id,result:{turn:{id:'t'}}})
    send({method:'item/completed',params:{turnId:'t',item:{type:'agentMessage',id:'a',text:'Image verified'}}})
    send({method:'turn/completed',params:{turn:{id:'t',status:'completed'}}})
    return
  }
  send({id,result})
})
`,
    { mode: 0o700 },
  )
  process.env.PATH = dir + ':' + path
  await isolatedWorkspace(async () => {
    const root = 'http://127.0.0.1:5188/api/v1/workspaces/ic'
    const path = root + '/agents/codex/models'
    assert.equal((await fetch(path + '?unknown=true')).status, 422)
    assert.equal((await fetch(path, { method: 'POST' })).status, 405)
    assert.equal((await fetch(root + '/agents/unknown/models')).status, 404)
    assert.equal((await fetch(path)).status, 202)
    let catalog
    for (let i = 0; i < 60; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      const reply = await fetch(path)
      if (reply.status === 202) continue
      assert.equal(reply.status, 200)
      catalog = await reply.json()
      break
    }
    assert.deepEqual(catalog, [
      { id: 'fixture', label: 'fixture', default: true },
      { id: 'small', label: 'Small', default: false, efforts: ['medium', 'high'], defaultEffort: 'medium' },
    ])
    for (const [agent, model] of [
      ['codex', '--unsafe'],
      ['claude', 'flash'],
      ['gemini', 'sonnet'],
      ['opencode', 'other/gpt-5.4'],
      ['codex', null],
    ]) {
      const r = await fetch(root + '/answers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agent, model, question: 'Test' }),
      })
      assert.equal(r.status, 422)
    }
    for (const body of [
      { agent: 'claude', effort: 'high' },
      { agent: 'codex', effort: '--invalid' },
    ]) {
      const response = await fetch(root + '/answers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, question: 'Test' }),
      })
      assert.equal(response.status, 422)
    }
    const samples = []
    for (let n = 0; n < 20; n++) {
      const start = performance.now()
      const response = await fetch('http://127.0.0.1:5188/api/v1/workspaces/ic-example/answers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agent: 'codex',
          model: 'small',
          effort: 'high',
          question: 'Explain this',
          quote: 'Sample passage',
          images: [image],
          sources,
        }),
      })
      const body = await response.text()
      samples.push(performance.now() - start)
      assert.equal(response.status, 200)
      assert.match(body, /Image verified/)
      assert.doesNotMatch(body, /data:image|Sample passage/)
    }
    samples.sort((a, b) => a - b)
    console.log(
      'POST answers · fixture CLI · p50/p95/max ms',
      [9, 18, 19].map((i) => samples[i].toFixed(1)),
      'misses',
      samples.filter((t) => t >= 200).length,
    )
  })
} finally {
  process.env.PATH = path
  await rm(dir, { recursive: true, force: true })
}

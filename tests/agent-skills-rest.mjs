import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedWorkspace } from './rest-fixture.mjs'

const root = await mkdtemp(join(tmpdir(), 'span-skills-'))
const api = 'http://127.0.0.1:5188/api/v1/workspaces/'
const path = '/installed/review/SKILL.md'
const skills = [
  { name: 'review', path, scope: 'user', description: 'Review the design', enabled: true },
  { name: 'disabled', path: '/disabled/SKILL.md', scope: 'user', enabled: false },
  { name: 'local', path: '/project/SKILL.md', scope: 'repo', enabled: true },
  {
    name: 'summary',
    path: '/system/SKILL.md',
    scope: 'system',
    description: 'Summarize a discussion',
    enabled: true,
  },
]
const old = { ...process.env }
const timings = new Map()
async function request(route, body, status = 200, workspace = 'ic') {
  const start = performance.now()
  const response = await fetch(api + workspace + route, {
    method: body ? 'POST' : 'GET',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
  const result = await response.text()
  assert.equal(response.status, status, result.slice(0, 180))
  if (status === 200) {
    const label = body ? 'POST answers ' + body.agent : 'GET ' + route
    if (!timings.has(label)) timings.set(label, [])
    timings.get(label).push(performance.now() - start)
  }
  return result
}
try {
  await writeFile(
    join(root, 'codex'),
    `#!/usr/bin/env node
const assert=require('node:assert/strict')
const send=e=>console.log(JSON.stringify(e))
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const {method,id,params}=JSON.parse(line)
  if(!id)return
  let result={}
  if(method==='skills/list') result={data:[{skills:${JSON.stringify(skills)}}]}
  if(method==='account/read')result={account:{type:'chatgpt'}}
  if(method==='model/list')result={data:[{isDefault:true,model:'fixture'}]}
  if(method==='thread/start'){
    assert.deepEqual(params.config.skills.config.map(s=>s.enabled),[true,false,false,false])
    assert.equal(params.sandbox,'read-only')
    result={thread:{id:'thread'},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}
  }
  if(method==='mcpServerStatus/list')result={data:[],nextCursor:null}
  if(method==='turn/start'){
    assert.deepEqual(params.input[1],{type:'skill',name:'review',path:'${path}'})
    assert.equal(JSON.parse(params.input[0].text).question,'Test')
    send({id,result:{turn:{id:'t'}}})
    send({method:'item/completed',params:{turnId:'t',item:{type:'agentMessage',id:'a',text:'Skill verified'}}})
    send({method:'turn/completed',params:{turn:{id:'t',status:'completed'}}})
    return
  }
  send({id,result})
})
`,
    { mode: 0o700 },
  )
  await writeFile(
    join(root, 'claude'),
    `#!/usr/bin/env node
const assert=require('node:assert/strict')
const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'))
assert.equal(input.request.selectedSkill.instructions,'Synthetic private body')
assert.equal(process.argv[process.argv.indexOf('--tools')+1],'')
console.log(JSON.stringify({type:'result',subtype:'success',result:'Skill verified'}))
`,
    { mode: 0o700 },
  )
  const dir = join(root, 'skills', 'review')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'SKILL.md')
  await writeFile(file, '---\nname: review\ndescription: Test fixture\n---\nSynthetic private body')
  process.env.PATH = root + ':' + old.PATH
  process.env.CLAUDE_CONFIG_DIR = root
  await isolatedWorkspace(async () => {
    for (const agent of ['codex', 'claude']) {
      const route = '/agents/' + agent + '/skills'
      await request(route, undefined, 404, 'ic-example')
      await request(route + '?path=invalid', undefined, 422)
      for (let n = 0; n < 20; n++) {
        const data = await request(route)
        assert.doesNotMatch(data, /\/installed|Synthetic private body|SKILL.md|disabled/)
        const items = JSON.parse(data)
        assert.deepEqual(
          items.map((s) => s.name),
          agent === 'codex' ? ['review', 'summary'] : ['review'],
        )
        const { id, name } = items[0]
        const skill = { agent, id, name }
        const body = { agent, question: 'Test', skill }
        if (!n) {
          await request('/answers', body, 422, 'ic-example')
          await request('/answers', { ...body, agent: 'gemini' }, 422)
          await request('/answers', { ...body, skill: { ...skill, path } }, 422)
        }
        const result = await request('/answers', body)
        assert.match(result, /Skill verified/)
        assert.match(result, /"done":true/)
        if (n === 19) {
          if (agent === 'claude') await unlink(file)
          const stale = await request('/answers', {
            ...body,
            skill: agent === 'claude' ? skill : { ...skill, id: '0'.repeat(64) },
          })
          assert.match(stale, /no longer available/)
          timings.get('POST answers ' + agent).pop()
        }
      }
    }
  })
  for (const [label, values] of timings) {
    values.sort((a, b) => a - b)
    console.log(
      label,
      values.length,
      'p50/p95/max ms',
      [9, 18, 19].map((i) => values[i].toFixed(1)).join('/'),
      'misses',
      values.filter((t) => t >= 200).length,
    )
  }
} finally {
  process.env.PATH = old.PATH
  if (old.CLAUDE_CONFIG_DIR) process.env.CLAUDE_CONFIG_DIR = old.CLAUDE_CONFIG_DIR
  else delete process.env.CLAUDE_CONFIG_DIR
  await rm(root, { recursive: true, force: true })
}

// Disposable Git checkout, ClickHouse database and App Server protocol fixture. No account needed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, mkdir, realpath, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { query } from '../server/clickhouse.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { promptVersion, scoreFactoryRun } from './factory-evals.mjs'
import { draftItem } from '../src/workspace.ts'

const tmp = await realpath(await mkdtemp(join(tmpdir(), 'span-factory-')))
const path = join(tmp, 'demo')
const original = process.env.PATH
const git = (...args) => execFileSync('git', args, { cwd: path, encoding: 'utf8' }).trim()
const root = 'http://127.0.0.1:5188/api/v1/workspaces/'
const url = root + 'ic/factory'
const repositories = root + 'ic/integrations/repositories'
const retryDelivery = process.env.SPAN_QA_429 === '1'
const times = new Map()
const evaluations = []
const shot = async (page, name) => {
  if (process.env.SPAN_QA_DIR)
    await page.screenshot({
      path: join(process.env.SPAN_QA_DIR, 'factory-' + name + '.png'),
      animations: 'disabled',
    })
}
let version = 0
const call = async (method = 'GET', suffix = '', body, expected = 200, tag = '"1"') => {
  const start = performance.now()
  const registry = suffix.startsWith('/repositories')
  const r = await fetch((registry ? root + 'ic/integrations' : url) + suffix, {
    method,
    headers: { 'Content-Type': 'application/json', 'If-Match': tag, 'X-Factory-Version': String(version) },
    body: JSON.stringify(body),
  })
  const data = await r.json()
  assert.equal(r.status, expected, JSON.stringify(data).slice(0, 350))
  if (r.ok) {
    const key = method + ' ' + suffix.replace(/runs\/[^/]+/, 'runs/{id}')
    const list = times.get(key) ?? []
    list.push(performance.now() - start)
    times.set(key, list)
    version = data.version
  }
  return data
}
async function waitFor(stage, polls = 100) {
  for (let i = 0; i < polls; i++) {
    const {
      runs: [run],
    } = await call()
    if (run.stage === stage) {
      if (stage !== 'review' || run.turns.at(-1)?.elapsedMs != null) return run
      await new Promise((r) => setTimeout(r, 100))
      continue
    }
    if (!['planning', 'verifying', 'coding', 'preparing', 'checking', 'approving'].includes(run.stage))
      throw Error(JSON.stringify(run))
    await new Promise((r) => setTimeout(r, 100))
  }
  throw Error('Timeout waiting for ' + stage)
}
const archiveLog = join(tmp, 'archived-workers')
const archivedWorkers = async (ids) =>
  (await readFile(archiveLog, 'utf8'))
    .split('\n')
    .filter((id) => ids.includes(id))
    .sort()
const workerIds = (run) => [...new Set(run.turns.map((t) => t.threadId).filter(Boolean))].sort()
try {
  await writeFile(archiveLog, '')
  await mkdir(path)
  git('init', '-q')
  git('remote', 'add', 'origin', 'git@github.com:Demo/Widget.git')
  await writeFile(
    join(path, 'example.test.mjs'),
    "import assert from 'node:assert/strict'\nassert.equal(1, 1)\n",
  )
  await copyFile('tests/factory-preview.html', join(path, 'index.html'))
  git('add', '.')
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@localhost',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '-qm',
    'Base',
  )
  const base = git('rev-parse', 'HEAD')
  await writeFile(join(path, 'example.test.mjs'), 'uncommitted')
  await writeFile(join(path, 'local-only'), 'private')
  await writeFile(
    join(tmp, 'codex'),
    `#!/usr/bin/env node
const fs = require('fs')
const assert = require('assert')
let thread='thread',opening,continued,finishDraft
let worker,section=null,named=false
const savedThread=id=>JSON.parse(fs.readFileSync(__dirname+'/'+id,'utf8'))
const saveThread=(id,data)=>fs.writeFileSync(__dirname+'/'+id,JSON.stringify(data))
let root,question,implementation,nativeSkills,turns=0,role,testFail,instructions,preview,flow
const send = data=>{
 if(data.result?.thread && worker)data.result.thread.section=section
 if(role && data.method==='turn/completed'){
   const usage=(turnId,totalTokens)=>console.log(JSON.stringify({method:'thread/tokenUsage/updated',
     params:{threadId:thread,turnId,tokenUsage:{total:{totalTokens}}}}))
   usage('t',100*Math.max(1,turns))
   usage('unrelated-turn',9999)
 }
 console.log(JSON.stringify(data))
}
const tool=(id,name,args)=>send({id,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'factory_'+name,arguments:args}})
const verify=(summary)=>send({id:82,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'run_checks',arguments:{summary}}})
const answer=(text)=>{send({method:'item/completed',params:{turnId:'t',item:{type:'agentMessage',id:'3',text}}});send({method:'turn/completed',params:{turn:{id:'t',status:'completed'}}})}
require('readline').createInterface({input:process.stdin}).on('line',line=>{
 let {id,method,params:p}=JSON.parse(line)
 if(method==='thread/archive'||method==='thread/unarchive'){
   const saved=savedThread(p.threadId)
   assert(saved.worker)
   saved.archived=method==='thread/archive'
   saveThread(p.threadId,saved)
   if(saved.archived)fs.appendFileSync(__dirname+'/archived-workers',p.threadId+'\\n')
   return send({id,result:saved.archived?{}:{thread:{id:p.threadId}}})
 }
 if(method==='thread/name/set'){
   assert(worker && p.threadId===thread && p.name.startsWith('Factory · Add a test case · '+worker))
   named=true
   return send({id,result:{}})
 }
 if(method==='threadSection/list'){
   assert(named && section===null)
   assert.deepEqual(p,{})
   return send({id,result:{data:[{id:'fixture',name:'Software Factory'}]}})
 }
 if(method==='thread/section/move'){
   assert(named && section===null)
   assert.deepEqual(p,{threadId:thread,sectionId:'fixture'})
   section={id:p.sectionId}
   saveThread(thread,{...savedThread(thread),section})
   return send({id,result:{}})
 }
 if(method==='turn/interrupt'){
   send({id,result:{}})
   const turn={id:p.turnId,status:'interrupted'}
   return setTimeout(()=>send({method:'turn/completed',params:{turn}}),200)
 }
 if(method==='turn/steer'){
   assert.equal(p.threadId,thread)
   assert.equal(p.expectedTurnId,'t')
   assert.equal(p.input[0].text,'Keep the note short.')
   assert(continued)
   send({method:'item/completed',params:{turnId:'t',item:{type:'agentMessage',phase:'commentary',id:'steering',text:'Updating the note.'}}})
   send({id,result:{turnId:'t'}})
   return verify('Updated the note.')
 }
 if(method==='thread/resume'||method==='thread/fork'||(method==='thread/start' && (p.dynamicTools?.some(t=>t.name==='handoff' || t.name==='factory_generate_spec') || p.baseInstructions?.includes('Intake agent in Span answering a follow-up') || p.baseInstructions?.includes('You are the Review agent')))){
   opening=method
   const phase=/You are the ([A-Za-z]+) agent/.exec(p.baseInstructions)[1]
   const stage=['Coding','Testing'].includes(phase)?'Implementation':phase
   if(phase==='Testing')assert.equal(method,'thread/resume')
   if(stage==='Implementation')assert.equal(p.model,'gpt-6.3-astra')
   if(method==='thread/start')assert.equal(p.ephemeral,false)
   else {
     assert(p.excludeTurns && !p.dynamicTools && !p.ephemeral)
     const saved=savedThread(p.threadId)
     assert.equal(saved.stage,stage)
     if(saved.archived)return send({id,error:{code:-32602,message:'Archived thread'}})
     if(method==='thread/resume')section=saved.section
     p.dynamicTools=saved.tools
   }
   thread=method==='thread/resume'?p.threadId:require('crypto').randomUUID()
   worker=p.dynamicTools.some(t=>t.name==='factory_generate_spec')?null:stage
   saveThread(thread,{stage,tools:p.dynamicTools,worker,section})
   method='thread/start'
 }
 if(!id)return
 if(!method && id===77){
   assert.equal(JSON.parse(line).result.success,false)
   return finishDraft()
 }
 if(!method && id===88){
   const reply=JSON.parse(line).result
   assert.equal(reply.success,true)
   const data=JSON.parse(reply.contentItems[0].text)
   assert(data.patch.includes('+fixture') && data.checks)
   return setTimeout(()=>answer('The note contains the fixture.'),900)
 }
 if(!method && id===90){
   assert.equal(JSON.parse(line).result.success,true)
   return answer('I will rerun the check.')
 }
 if(!method && id===89){
   assert.equal(JSON.parse(line).result.success,true)
   return answer('I will update the checked note.')
 }
 if(!method && id===84){
   assert.equal(JSON.parse(line).result.success,true)
   return answer(JSON.stringify({verdict:'blocked',report:'See the requested decision.'}))
 }
 if(!method && id===83){
   const reply=JSON.parse(line).result
   assert.equal(reply.success,false)
   assert(reply.contentItems[0].text.includes('unavailable'))
   return answer('This session is in '+question+'.')
 }
 if(!method && id===82){
   const reply=JSON.parse(line).result
   assert(reply.success)
   const data=JSON.parse(reply.contentItems[0].text)
   if(data.status==='failed'){
     assert.match(data.diagnostic,/ERR_ASSERTION|AssertionError|not ok|fail 1/)
     assert.equal(fs.readFileSync(root+'/answer.txt','utf8'),'1')
     fs.writeFileSync(root+'/answer.txt','2')
     return verify('Applied repair 1')
   }
   if(data.status==='unchanged')return answer('Already set to fixture.')
   assert.equal(data.status,'passed')
   if(!data.browserRequired){
     const corrected=fs.readFileSync(root+'/note.txt','utf8').trim()==='corrected'
     return answer(corrected?'Checked the corrected label.':'Checked the selected evidence.')
   }
   preview=true
   return send({id:85,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'read_file',arguments:{path:'example.test.mjs'}}})
 }
 if(!method && id===87){
   const reply=JSON.parse(line).result
   const data=JSON.parse(reply.contentItems[0].text)
   assert(!reply.success && data.failure==='invalid_assertion' && data.retryAllowed)
   assert.deepEqual(data.allowedActions,['expect_enabled'])
   assert.equal(data.failedStep,2)
   flow.steps[1]={action:'expect_enabled',selector:'button',value:''}
   return send({id:86,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'run_playwright',arguments:flow}})
 }
 if(!method && id===86){
   const reply=JSON.parse(line).result
   const data=JSON.parse(reply.contentItems[0].text)
   assert(reply.success && data.passed && data.completed===data.total && data.recording.endsWith('.webm'))
   const report='Checked the selected evidence. Playwright verified the release checklist.'
   return answer(role==='Coding'?report:JSON.stringify({verdict:'pass',report}))
 }
 if(!method && id===85){
   const reply=JSON.parse(line).result
   assert(reply.success)
   assert(JSON.parse(reply.contentItems[0].text).text.includes('assert.equal'))
   if(preview){
     const steps=[
       ['expect_text','output','0 of 0 complete'],['expect_value','button','enabled'],
       ['fill','#task','   '],['click','button'],['expect_text','output','0 of 0 complete'],
       ['fill','#task','Verify release notes'],['click','button'],['expect_value','#task',''],
       ['fill','#task','Review the candidate patch'],['press','#task','Enter'],
       ['expect_text','output','0 of 2 complete'],['click','label:first-child input'],
       ['expect_text','output','1 of 2 complete'],['click','label:last-child input'],
       ['expect_text','output','2 of 2 complete'],['click','label:last-child input'],
       ['expect_text','output','1 of 2 complete'],['click','label:last-child input'],
       ['expect_text','output','2 of 2 complete']
     ].map(([action,selector,value=''])=>({action,selector,value}))
     flow={entry:'index.html',steps}
     return send({id:87,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'run_playwright',arguments:flow}})
   }
   return answer(JSON.stringify({verdict:testFail?'repair':'pass',requirement:testFail?'FR-001 Test a second value':'',report:testFail?'The test failed. Fix answer.txt to return 2.':'Checked the selected evidence.'}))
 }
 if(!method && id>=91){
   const reply=JSON.parse(line).result
   const data=JSON.parse(reply.contentItems[0].text)
   assert(!JSON.stringify(data).includes('span-factory-'))
   if(!reply.success)return answer(data.error)
   if(id===91){
     assert.equal(data.tickets[0].id,'ticket')
     assert.equal(data.repositories[0].github,'demo/widget')
     if(question==='That sounds right.'){
       return tool(92,'generate_spec',{ticket:'ticket',repository:data.repositories[0].repository,version:data.version,intake:'Use two test inputs and keep the original assertion.',designAgreed:true})
     }
     if(question==='What should we change for @ticket in @demo/widget?'){
        return tool(96,'inspect_repository',{version:data.version,repository:data.repositories[0].repository,path:'example.test.mjs'})
     }
     if(question==='Write up the second case we just discussed'){
       assert.equal(opening,'thread/resume')
       assert.equal(thread,fs.readFileSync(__dirname+'/first-triage','utf8'))
     }
     if(question==='Please prepare a new spec in demo/remote'){
       assert.equal(data.repositories[1].repository,'demo/remote')
       assert.equal(data.repositories[1].cloneIfMissing,true)
       return tool(92,'generate_spec',{ticket:'ticket',repository:data.repositories[1].repository,version:data.version,intake:question})
     }
     return tool(92,'generate_spec',{ticket:'ticket',repository:data.repositories[0].repository,version:data.version,intake:question})
   }
   if(id===96){
        assert(data.text.includes('assert.equal') && data.base)
        fs.writeFileSync(__dirname+'/first-triage',thread)
        const note={id:'progress',type:'agentMessage',phase:'commentary'}
        send({method:'item/started',params:{turnId:'t',item:note}})
        send({method:'item/agentMessage/delta',params:{turnId:'t',itemId:'progress',delta:'Inspecting the checkout'}})
        return setTimeout(()=>{
          send({method:'item/completed',params:{turnId:'t',item:{...note,text:'Inspected the checkout.'}}})
          answer('I would extend the existing assertion with a second input. Which value should we cover?')
        },1200)
     }
   if(id===93){
     if(question==='I agree with the design, including the third case.'){
       return tool(94,'revise_spec',{session:data.id,revision:data.revision,feedback:'Add the third case.',designAgreed:true})
     }
     if(question==='What stage is this in?')return answer('This session is in '+data.stage+'.')
     const args={session:data.id,revision:data.revision}
     if(question==='That design works for me.' || question==='Prepare a checklist'){
       assert.equal(data.tasksReady,false)
       assert.equal(data.questions,'')
       if(question==='That design works for me.')assert.equal(thread,fs.readFileSync(__dirname+'/first-triage','utf8'))
       return tool(97,'generate_tasks',args)
     }
     if(question==='Use 2')return tool(94,'revise_spec',{...args,feedback:question})
     return tool(95,'start_coding',args)
   }
   return answer('Requested '+data.stage+'.')
 }
 let result={}
 if(method==='account/read')result={account:{type:'chatgpt'}}
 if(method==='model/list')result={data:[
   {isDefault:true,model:'fixture',defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium'},{reasoningEffort:'high'}]},
   {model:'gpt-6.3-astra',displayName:'GPT-6.3-Astra',defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'high'}]},
   {model:'focused',displayName:'Focused',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'xhigh'}]}
 ]}
 if(method==='skills/list'){
   const dir=p.cwds[0]+'/.agents/skills/'
   const path=dir+'speckit-implement/SKILL.md'
   if(fs.existsSync(dir) && !fs.existsSync(path)){
     assert(p.forceReload)
     nativeSkills=fs.readdirSync(dir).map(name=>({name,path:dir+name+'/SKILL.md',scope:'repo',enabled:true}))
     result={data:[{cwd:p.cwds[0],skills:[...nativeSkills,{name:nativeSkills[0].name,path:'/other/SKILL.md',scope:'user',enabled:true}]}]}
   }
   if(fs.existsSync(path)){
     assert(p.forceReload)
     implementation=path
     result={data:[{cwd:p.cwds[0],skills:[
       {name:'speckit-implement',path,scope:'repo',enabled:true},
       {name:'speckit-implement',path:'/unrelated/SKILL.md',scope:'user',enabled:true}
     ]}]}
   }
 }
 if(method==='thread/start' && /You are the (Coding|Testing) agent in Span discussing/.test(p.baseInstructions)){
   assert.equal(opening,'thread/resume')
   assert(p.baseInstructions.includes('handoff') && p.dynamicTools.some(t=>t.name==='handoff'))
   assert.equal(p.sandbox,'read-only')
   assert(!fs.existsSync(p.cwd+'/note.txt'))
   return send({id,result:{thread:{id:thread},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}})
 }
 if(method==='thread/start' && p.baseInstructions.includes('agent in Span answering a follow-up')){
    const intake=p.baseInstructions.includes('Intake agent')
    assert(intake || p.baseInstructions.includes('Review agent'))
    if(intake)assert(p.dynamicTools.every(t=>['get_spec','get_session'].includes(t.name)))
    assert(p.baseInstructions.includes('${promptVersion}') && !p.baseInstructions.includes('Use repair only'))
    assert(p.sandbox==='read-only')
    if(!intake)assert.equal(opening,'thread/resume')
    return send({id,result:{thread:{id:thread},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}})
 }
 if(method==='thread/start' && (p.dynamicTools?.some(t=>t.name==='handoff') || p.baseInstructions?.includes('You are the Review agent'))){
   root=p.cwd
   role=/You are the ([A-Za-z]+) agent/.exec(p.baseInstructions)[1]
   instructions=p.baseInstructions
   assert(instructions.includes('${promptVersion}'))
   assert.equal(instructions.includes('$speckit-implement'),!!implementation)
   assert(!instructions.includes('Add a test case'))
   if(nativeSkills){
     const selected=p.config.skills.config.filter(s=>s.enabled)
     assert.equal(selected.length,1)
     assert(selected[0].path.startsWith(root+'/.agents/skills/'))
     assert(!fs.existsSync(root+'/.specify/scripts'))
   }
   const names=p.dynamicTools.map(t=>t.name)
   assert.equal(names.includes('request_human_input'),role!=='Review')
   assert.equal(names.includes('run_playwright'),['Coding','Testing'].includes(role))
   assert(!names.includes('request_changes'))
   if(role==='Coding'){
     assert(names.includes('run_checks'))
     assert(p.baseInstructions.includes('MUST call run_checks'))
   }
   if(role==='Testing')assert(p.baseInstructions.includes('Check the acceptance criteria'))
   if(role!=='Coding'){
     assert(p.sandbox==='read-only' && !p.ephemeral && p.approvalPolicy==='never')
     assert.equal(names.includes('read_file'),role!=='Delivery')
     return send({id,result:{thread:{id:thread},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}})
   }
 }else if(method==='thread/start' && p.dynamicTools){
   assert(p.baseInstructions.includes('Acceptance of the whole design is enough'))
   assert(p.baseInstructions.includes('Agreement to the design alone never authorizes implementation'))
   for(const t of p.dynamicTools.filter(t=>['factory_generate_spec','factory_revise_spec'].includes(t.name))){
     assert.equal(t.inputSchema.properties.designAgreed.type,'boolean')
   }
   assert.deepEqual(p.dynamicTools.filter(t=>t.name.startsWith('factory_')).map(t=>t.name).sort(),['factory_discover_context','factory_generate_spec','factory_generate_tasks','factory_get_session','factory_inspect_repository','factory_revise_spec','factory_start_coding'])
   assert.equal(p.sandbox,'read-only')
   return send({id,result:{thread:{id:thread},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}})
 }
 if(method==='thread/start'){
 root=p.cwd
 if(implementation)assert.deepEqual(p.config.skills.config,[{path:implementation,enabled:true},{path:'/unrelated/SKILL.md',enabled:false}])
 assert(fs.statSync(root+'/.git').isFile() && !fs.existsSync(root+'/local-only'))
 const metadata=fs.readFileSync(root+'/.git','utf8').trim().slice(8)
 assert(fs.readFileSync(metadata+'/HEAD','utf8').startsWith('ref: refs/heads/span/'))
 assert(fs.readFileSync(root+'/example.test.mjs','utf8').includes('assert.equal'))
 assert(!p.ephemeral && p.approvalPolicy==='never' && p.permissions==='workspace-chat')
 result={thread:{id:thread},cwd:root,activePermissionProfile:{id:p.permissions,extends:null},runtimeWorkspaceRoots:[root],sandbox:{type:'workspaceWrite',writableRoots:[],excludeTmpdirEnvVar:true,excludeSlashTmp:true,networkAccess:false},approvalPolicy:'never',modelProvider:'openai'}
 }
 if(method==='mcpServerStatus/list')result={data:[],nextCursor:null}
 if(method==='turn/start'){
 if(worker)assert(named && section?.id==='fixture')
 if(worker==='Implementation')assert.equal(p.effort,'high')
 let input=p.input[0].text
 if(nativeSkills){
   const {name,path}=p.input[1]
   assert.equal(role,'Intake')
   assert(instructions.includes('$'+name))
   assert(fs.readFileSync(path,'utf8').includes('name: "'+name+'"'))
   assert(fs.readFileSync(path,'utf8').includes('version: "1.5.1"'))
   assert(input.startsWith('$'+name+'\\n'))
   assert.equal(p.input.length,2)
   assert(nativeSkills.some(s=>s.name===name && s.path===path))
   assert.equal(p.input[1].type,'skill')
   input=input.slice(name.length+1)
   assert.equal(JSON.parse(input).specKit.skill,name)
 }else if(implementation && !turns){
   assert(input.startsWith('$speckit-implement\\n'))
   assert.deepEqual(p.input[1],{type:'skill',name:'speckit-implement',path:implementation})
   input=input.slice('$speckit-implement'.length)
 }else assert.equal(p.input.length,1)
 const task=JSON.parse(input)
 if(role==='Testing' || task.phase==='repair')assert(!task.knowledge)
 else if(role && task.phase!=='followup' && !task.context){
   assert.equal(task.knowledge?.revision,1)
   assert(Array.isArray(task.knowledge.links))
   assert(!JSON.stringify(task.knowledge).includes('span-factory-'))
 }
 if(task.question==='What stage is this in?'){
   assert.equal(p.model,'focused')
   assert.equal(p.effort,'xhigh')
 }
 if(role==='Delivery'){
   assert(p.outputSchema.required.includes('lesson'))
   assert.deepEqual(p.outputSchema.properties.verdict.enum,['pass','blocked'])
   assert(task.testingReport && task.review && task.checks)
 }
 if(role==='Review' && task.phase==='review'){
   assert(instructions.includes('original ticket'))
   assert(task.intake.includes('example.test.mjs'))
   assert(!instructions.includes('specKit.approved'))
 }
 if(task.phase==='discussion'){
   assert.equal(p.threadId,thread)
   if(['Why this label?','Set the label to fixture.','Use a provisional label.','Change the label to corrected.'].includes(task.question)){
     assert.equal(task.currentStage,'failed')
     send({id,result:{turn:{id:'t'}}})
     if(task.question==='Why this label?')return answer('The fixture label is a placeholder.')
     return send({id:89,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'handoff',arguments:{summary:'Set the requested label.'}}})
   }
   if(task.question==='Which edit did you keep?'){
     assert.equal(task.currentStage,'failed')
     assert.deepEqual(task.scope.protectedPaths,['note.txt'])
     send({id,result:{turn:{id:'t'}}})
     return answer('The updated note is still in the patch.')
   }
   if(task.question==='Use a shorter label.'){
     assert.equal(task.currentStage,'failed')
     send({id,result:{turn:{id:'t'}}})
     return send({id:89,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'handoff',arguments:{summary:'Update the label.'}}})
   }
   if(task.question==='What ran?'){
     send({id,result:{turn:{id:'t'}}})
     return answer('I checked the patch.')
   }
   if(task.question==='Check again.'){
     send({id,result:{turn:{id:'t'}}})
     return send({id:90,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'handoff',arguments:{summary:'Repeat verification.'}}})
   }
   assert.equal(p.effort,'high')
   assert.equal(task.currentStage,'review')
   send({id,result:{turn:{id:'t'}}})
   if(task.question==='Explain the note.'){
     return send({id:88,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'get_artifact',arguments:{}}})
   }
   assert.equal(task.question,'Update the note.')
   return send({id:89,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'handoff',arguments:{summary:'An edit was requested.'}}})
 }
 if(task.phase==='followup'){
    assert.equal(p.threadId,thread)
    assert(!task.visit && !task.history)
    send({id,result:{turn:{id:'t'}}})
    question=task.currentStage
    return send({id:83,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'handoff',arguments:{summary:'must not advance'}}})
 }
 if(task.phase==='continue'){
   if(task.question==='Use a shorter label.'){
     assert.equal(fs.readFileSync(root+'/note.txt','utf8'),'updated')
     fs.writeFileSync(root+'/note.txt','short')
     send({id,result:{turn:{id:'t'}}})
     return verify('Shortened the label.')
   }
   if(task.question==='Explain the note.' || task.question==='Update the note.')assert.equal(p.effort,'high')
   assert.equal(opening,'thread/resume')
   assert.equal(role,'Coding')
   assert.equal(p.threadId,thread)
   assert.equal(fs.readFileSync(root+'/note.txt','utf8').trim(),'fixture')
   send({id,result:{turn:{id:'t'}}})
   if(task.question==='Set the label to fixture.')return verify('Already set to fixture.')
   if(task.question==='Use a provisional label.'){
     fs.writeFileSync(root+'/note.txt','provisional \\n')
     return verify('Tried the provisional label.')
   }
   if(task.question==='Change the label to corrected.'){
     fs.writeFileSync(root+'/note.txt','corrected\\n')
     return verify('Corrected the label.')
   }
   assert.equal(task.question,'Update the note.')
   fs.writeFileSync(root+'/note.txt','updated')
   continued=true
   return
 }
 if(task.question){
   question=task.question
   if(question.startsWith('What should we change'))assert.equal(p.effort,'high')
   assert.equal(task.context.page,'Software factory')
   send({id,result:{turn:{id:'t'}}})
    if(question==='What would you suggest for a second example?'){
      assert.equal(opening,'thread/start')
      fs.writeFileSync(__dirname+'/intake-origin',thread)
      return answer('Keep the original assertion and add a second input. Does that fit?')
    }
    if(fs.existsSync(__dirname+'/intake-origin')){
      assert.equal(opening,'thread/resume')
      assert.equal(thread,fs.readFileSync(__dirname+'/intake-origin','utf8'))
      if(question==='Why keep the first assertion?'){
        assert.equal(task.intake.currentStage,'specReview')
        return answer('It preserves coverage of the original input.')
      }
    }
    if(question==='Would that change the first assertion?')return answer('The first assertion stays unchanged.')
    if(question==='I agree with the design, including the third case.')return tool(93,'get_session',{session:task.intake.session})
    if(['What did we agree on?','Which value?'].includes(question)){
      assert.equal(task.intake.title,'Add a test case')
      assert(task.intake.spec.includes('FR-001'))
      assert.equal(task.intake.approvedRevision,3)
      assert(!task.intake.patch)
      if(task.question==='What did we agree on?'){
        assert.equal(opening,'thread/start')
        fs.writeFileSync(__dirname+'/triage-thread',thread)
        return answer('We agreed to test a second value.')
      }
      assert.equal(task.question,'Which value?')
      assert.equal(opening,'thread/resume')
      assert.equal(thread,fs.readFileSync(__dirname+'/triage-thread','utf8'))
      return answer('The agreed value was 2.')
    }
   if(question==='Trace links'){
     assert.equal(opening,'thread/resume')
     assert.equal(thread,fs.readFileSync(__dirname+'/first-triage','utf8'))
     return answer('The selected ticket points to the example test.')
   }
   if(question==='Why a second value?'){
     assert.equal(opening,'thread/resume')
     assert.equal(thread,fs.readFileSync(__dirname+'/first-triage','utf8'))
     assert.equal(task.intake.currentStage,'specReview')
     assert(task.intake.report.includes('assertion'))
     assert(!task.history)
     return answer('It checks another input without changing the first case.')
   }
   if(['That design works for me.','Prepare a checklist','Use 2'].includes(question) || question==='Start coding' || question==='What stage is this in?'){
     const session=task.intake.session
     return tool(93,'get_session',{session})
   }
   return tool(91,'discover_context',{query:'test'})
 }
 // Pause before the first in-turn check so the UI can verify that Testing waits.
 assert.notEqual(task.phase,'testPlan')
 if(task.specKit?.phase==='implement'){
   assert.equal(role,'Coding')
   send({id,result:{turn:{id:'t'}}})
   const itemId='2'
   send({method:'item/started',params:{turnId:'t',item:{type:'agentMessage',id:itemId,phase:'final_answer'}}})
   send({method:'item/agentMessage/delta',params:{turnId:'t',itemId,delta:'Added a test'}})
   fs.writeFileSync(__dirname+'/'+role+'.started',root)
   const until=Date.now()+20000
   while(!fs.existsSync(__dirname+'/release-'+role)){
     assert(Date.now()<until,'Coding fixture was not released')
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)
   }
 }
 if(task.phase){
    if(task.phase==='intake'||task.phase==='testing'||task.phase==='delivery'||task.phase==='review'){
      assert.equal(role.toLowerCase(),task.phase)
      send({id,result:{turn:{id:'t'}}})
      if(task.phase==='review' && fs.existsSync(__dirname+'/block-review')){
        fs.unlinkSync(__dirname+'/block-review')
        assert(task.checks && task.testingReport)
        return send({id:84,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'request_human_input',arguments:{question:'Which label should replace fixture?'}}})
      }
      const note=task.phase==='testing' && fs.existsSync(root+'/note.txt')?fs.readFileSync(root+'/note.txt','utf8').trim():''
      if(note==='corrected' || task.patch?.includes('+corrected')){
        assert.equal(task.check,'patch')
        assert(task.checks.includes('Git patch check passed'))
        if(task.phase==='testing'){
          assert.equal(opening,'thread/resume')
          assert.equal(fs.readFileSync(root+'/note.txt','utf8').trim(),'corrected')
          return answer(JSON.stringify({verdict:'pass',requirement:'',report:'Checked the corrected label.'}))
        }
        assert(task.testingReport.includes('Checked the corrected label.'))
        if(task.phase==='review'){
          assert.equal(opening,'thread/resume')
          return answer(JSON.stringify({verdict:'pass',requirement:'',report:'Corrected label verified.'}))
        }
        assert.equal(task.review,'Corrected label verified.')
      }
      if(task.intake && ['testing','review'].includes(task.phase) && (note==='updated'||task.patch?.includes('+updated'))){
        assert.deepEqual(task.scope.codingRequests,['Update the note.','Keep the note short.'])
        assert.deepEqual(task.scope.protectedPaths,['note.txt'])
        assert.equal(task.scope.title,'Add a test case')
        if(task.phase==='review' && fs.existsSync(__dirname+'/conflict')){
          fs.unlinkSync(__dirname+'/conflict')
          return answer(JSON.stringify({verdict:'repair',requirement:task.scope.description||task.scope.title,report:'Restore the previous note.'}))
        }
      }
      if(task.phase==='intake')return answer('Extend example.test.mjs with a second assertion. Preserve the first test and include the requested note.')
      if(task.phase==='testing'){
        assert(!task.testPlan)
        assert.equal(opening,'thread/resume')
        if(!task.patch)assert(task.changes.includes('get_artifact'))
        assert.equal(task.runner,'Span')
        assert(instructions.includes('direct chat reply'))
        if(task.verificationRequest){
          assert.equal(task.verificationRequest,'Check again.')
          assert.equal(task.check,'patch')
          return answer(JSON.stringify({verdict:'pass',report:'The patch still passes the whitespace check. Runtime tests did not run.'}))
        }
        assert(!task.implementation && task.candidate)
        testFail=task.failed
        preview=!testFail && task.check==='node' && (note==='fixture'||!!task.patch?.includes('+fixture'))
        send({method:'item/completed',params:{turnId:'t',item:{type:'agentMessage',phase:'commentary',id:'qa',text:'Checking the assertion against the patch.'}}})
        return send({id:85,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'read_file',arguments:{path:'example.test.mjs'}}})
      }
      if(task.phase==='delivery'){
        assert(task.review.includes('verified'))
        const flag=__dirname+'/simulate-429'
        if(fs.existsSync(flag)){
          fs.unlinkSync(flag)
          return send({method:'turn/completed',params:{turn:{id:'t',status:'failed',error:{codexErrorInfo:{httpConnectionFailed:{httpStatusCode:429}}}}}})
        }
      }
      return answer(JSON.stringify({verdict:'pass',...(task.phase==='delivery'?{lesson:'Check the second assertion while preserving the original assertion.'}:{}),report:task.phase==='delivery'?'Release notes for the local branch.':'Direct review verified.'}))
    }
 }
 if(task.phase==='repair'){
   assert.equal(p.threadId,thread)
   assert.equal(opening,'thread/resume')
   if(task.scope.protectedPaths.includes('note.txt')){
     assert.equal(task.scope.codingRequests.at(-1),'Keep the note short.')
     fs.writeFileSync(root+'/note.txt','fixture\\n')
     send({id,result:{turn:{id:'t'}}})
     return verify('Reverted the user edit.')
   }
   turns=1
   assert.equal(task.revision,3)
   assert.equal(task.previous.length,task.attempt-1)
   assert(task.patch.includes('answer.txt'))
   assert(!fs.existsSync(root+'/specs/001-span'))
   if(task.attempt===1){
     assert.equal(task.failure.from,'checking')
     assert.match(task.failure.feedback,/ERR_ASSERTION|AssertionError|not ok|fail 1/)
     assert.equal(fs.readFileSync(root+'/answer.txt','utf8'),'1')
     fs.writeFileSync(root+'/answer.txt','2')
   } else {
     assert.equal(task.attempt,2)
     assert.equal(task.failure.from,'verifying')
     assert(task.failure.feedback.includes('Correct the note'))
     assert.equal(fs.readFileSync(root+'/answer.txt','utf8'),'2')
     fs.writeFileSync(root+'/note.txt','fixture\\n')
   }
   send({id,result:{turn:{id:'t'}}})
   setTimeout(()=>verify('Applied repair '+task.attempt),550)
   return
 }
 turns++
 assert.equal(task.phase==='repair'||task.specKit?.phase==='implement'||task.specKit?.phase==='converge'?task.scope.title:task.title,'Add a test case')
 if(task.specKit?.phase!=='implement')send({id,result:{turn:{id:'t'}}})
 const kit=task.specKit
 const finish=(text)=>{send({method:'item/completed',params:{turnId:'t',item:{type:'agentMessage',id:'2',text}}});send({method:'turn/completed',params:{turn:{id:'t',status:'completed'}}})}
 if(kit){
  assert.equal(kit.version,'1.5.1')
  if(kit.phase==='triage'||kit.phase==='tasks'){
    assert.equal(kit.skill,'speckit-intake')
    assert.equal(nativeSkills.length,1)
    if(kit.previous){
      assert.equal(opening,'thread/resume')
      assert.equal(fs.readFileSync(root+'/specs/001-span/spec.md','utf8'),kit.previous.documents.spec)
    }
    const respond=fields=>{
      assert.deepEqual(Object.keys(fields).sort(),p.outputSchema.required.slice().sort())
      finish(JSON.stringify(fields))
    }
    const revised=!!kit.feedback
    const research='Found example.test.mjs'
    fs.writeFileSync(root+'/scratch','must never reach coding')
    if(kit.mode==='speckit-discussion'){
      assert(!kit.designAgreed)
      const deadline=Date.now()+20000
      while(!fs.existsSync(__dirname+'/release-draft')){
        assert(Date.now()<deadline,'Draft was not released')
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)
      }
      if(revised)assert(kit.previous.documents.questions.includes('value'))
      const delegated=kit.feedback.includes('Skipped')
      if(delegated){
        assert(kit.feedback.includes('## Assumptions'))
        assert(kit.feedback.includes('Which value should we test?'))
        assert(!kit.feedback.includes('Use 4'))
      }
      const spec='FR-001 Test a second value'+(delegated?'\\n\\n## Assumptions\\nTest 2 because it follows the existing case.':'')
      const explanation=revised?'I kept the first case and chose 2 for the second assertion.':'The proposed design adds one input while preserving the original assertion.'
      finishDraft=()=>respond({research,spec,plan:revised?'Use node --test':'',explanation,questions:revised?[]:[{question:'Which value should we test?',options:['Use 2','Use 3'],recommendFirst:true}]})
      if(!revised)return send({id:77,method:'item/tool/call',params:{threadId:thread,turnId:'t',tool:'read_file',arguments:{path:'AGENTS.md'}}})
      return finishDraft()
    }
    assert.equal(kit.mode,'speckit-package')
    assert(kit.designAgreed)
    if(revised)assert.equal(kit.feedback,'Add the third case.')
    if(kit.fromSummary)assert(kit.previous.summary)
    const spec=kit.fromSummary?kit.previous.documents.spec:'FR-001 Keep the first assertion and cover '+(revised?'three':'two')+' inputs.'
    const plan='Use node --test\\n\\n## Requirements checklist\\n\\n- [ ] Is the first case preserved?'
    const tasks=kit.fromSummary?'- [ ] T001 Extend example.test.mjs for FR-001':'- [ ] T001 Check FR-001 in example.test.mjs'+(revised?'\\n- [ ] T002 Verify the third case for FR-001 in example.test.mjs':'')
    return respond({research,spec,plan,tasks,policyCases:[],browserScenario:'',analysis:kit.fromSummary?'One requirement covered':'Existing assertion preserved',questions:[],explanation:kit.fromSummary?'T001 adds the second assertion and checks both values with the Node test runner. Review this before we start.':revised?'The checklist now covers three inputs.':'The first assertion stays. Review the second test below.'})
  }
  assert.equal(kit.phase==='converge'||kit.phase==='implement',true)
  assert.equal(kit.revision,3)
  assert(!fs.existsSync(root+'/scratch'))
  if(kit.phase==='converge'){
   assert(!implementation && !fs.existsSync(root+'/specs/001-span'))
   assert(kit.approved.documents.tasks.includes('T001'))
   assert(kit.approved.documents.spec.includes('FR-001'))
   assert(!task.patch.includes('specs/001-span') && !task.patch.includes('.agents/') && !task.patch.includes('.specify/'))
   assert(task.patch.includes('note.txt') && task.checks.includes('node --test passed'))
   assert(p.outputSchema.required.includes('verdict'))
   assert.equal(fs.readFileSync(root+'/answer.txt','utf8'),'2')
   const needsRepair=fs.readFileSync(root+'/note.txt','utf8')==='incorrect'
   fs.writeFileSync(root+'/review-only','never include reviewer edits')
   finish(JSON.stringify(needsRepair?{verdict:'repair',requirement:'FR-001 Test a second value',report:'Correct the note in note.txt for FR-001'}:{verdict:'pass',report:'FR-001 verified. Review the extra note.txt file.'}))
   return
  }
  assert(implementation)
  assert(!kit.approved && !kit.guidance)
  assert.equal(task.codingStart.taskId,'T001')
  assert(!JSON.stringify(task.codingStart).includes('uncommitted'))
  assert(fs.readFileSync(implementation,'utf8').includes('name: "speckit-implement"'))
  const {FEATURE_DIR,AVAILABLE_DOCS}=JSON.parse(require('child_process').execFileSync('.specify/scripts/bash/check-prerequisites.sh',['--json','--require-tasks','--include-tasks'],{cwd:root,encoding:'utf8'}))
  assert.equal(FEATURE_DIR,root+'/specs/001-span')
  assert(AVAILABLE_DOCS.includes('tasks.md'))
  for(const name of ['tasks.md','plan.md','research.md','spec.md']){
    assert.equal(kit.files[name],fs.readFileSync(FEATURE_DIR+'/'+name,'utf8'))
  }
  assert(fs.readFileSync(FEATURE_DIR+'/spec.md','utf8').includes('FR-001'))
  const list=FEATURE_DIR+'/tasks.md'
  fs.writeFileSync(list,fs.readFileSync(list,'utf8').replace('[ ]','[X]'))
 }
 send({method:'item/started',params:{turnId:'t',item:{type:'commandExecution',id:'1',command:'test'}}})
 send({method:'item/completed',params:{turnId:'t',item:{type:'commandExecution',id:'1',command:'test',status:'completed',exitCode:0,aggregatedOutput:'fixture proof'}}})
 send({method:'item/completed',params:{turnId:'t',item:{type:'fileChange',id:'4',status:'completed',changes:[{path:'note.txt',kind:{type:'add'},diff:'incorrect'}]}}})
 fs.appendFileSync(root+'/example.test.mjs','assert.equal(2, 2)\\n')
 fs.writeFileSync(root+'/note.txt',kit?'incorrect':'fixture\\n')
 if(kit){
   const html=root+'/index.html'
   fs.writeFileSync(html,fs.readFileSync(html,'utf8').replace('<title>Release checklist','<title>Test release checklist'))
   fs.writeFileSync(root+'/answer.txt','1')
   fs.appendFileSync(root+'/example.test.mjs', "import {readFileSync} from 'node:fs'\\nassert.equal(readFileSync('answer.txt','utf8'),'2')\\n")
 }
 setTimeout(()=>verify('Added a test and a note.'),650)
 return
 }
 send({id,result})
})
`,
    { mode: 0o700 },
  )
  process.env.PATH = tmp + ':' + original
  await isolatedWorkspace(async (restart, database) => {
    const task = { ...draftItem('issue'), title: 'Add a test case', id: 'ticket' }
    const input = { path, task: 'ticket', check: 'node' }
    assert.equal(
      (
        await fetch(root + 'ic/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'If-Match': '"0"' },
          body: JSON.stringify(task),
        })
      ).status,
      201,
    )
    assert.equal((await fetch(root + 'ic-example/factory')).status, 404)
    assert.equal((await fetch(repositories, { method: 'POST' })).status, 428)
    await call('POST', '/repositories', { path }, 412, '"0"')
    await call('POST', '/runs', input, 422)
    await call('POST', '/runs', { ...input, path: 'github:demo/unselected' }, 422)
    await call('POST', '/runs', { ...input, path: 'github:../escape' }, 422)
    assert.equal((await call()).runLimit, 4)
    for (const runLimit of [0, 11, -1, 2.5, '2', true, null]) {
      await call('PUT', '/limits', { runLimit }, 422)
    }
    const staleVersion = version
    assert.equal((await call('PUT', '/limits', { runLimit: 1 })).runLimit, 1)
    assert.equal((await (await fetch(root + 'personal/factory')).json()).runLimit, 4)
    version = staleVersion
    await call('PUT', '/limits', { runLimit: 10 }, 412)
    assert.equal((await call()).runLimit, 1)
    await call('PUT', '/limits', { runLimit: 10 }, 412, '"0"')
    assert.equal((await call('PUT', '/limits', { runLimit: 10 })).runLimit, 10)
    await call('PUT', '/limits', { runLimit: 4 })
    await call('POST', '/repositories', { path }, 201)
    await call('PUT', '/agents', { changes: { review: { disabled: ['shell'] } } }, 422)
    await call('PUT', '/agents', {
      changes: { review: { provider: 'codex' }, testing: { instructions: 'Check the acceptance criteria' } },
    })
    const catalog = await call('GET', '/repositories')
    assert.equal(catalog.repositories[0].github, 'demo/widget')
    assert.equal(catalog.runs, undefined)
    assert.equal((await fetch(root + 'ic-example/integrations/repositories')).status, 404)
    assert.deepEqual(
      (await (await fetch(root + 'personal/integrations/repositories')).json()).repositories,
      [],
    )
    await call('POST', '/runs', { ...input, intake: 'Do not bypass planning' }, 422)
    await call('POST', '/runs', { ...input, specKit: true, intake: 'x'.repeat(3001) }, 422)
    assert.deepEqual((await (await fetch(root + 'personal/factory')).json()).repositories, [])
    const server = await preview({
      configFile: false,
      build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
      preview: {
        host: '127.0.0.1',
        port: 5378,
        strictPort: true,
        proxy: {
          '/api': {
            target: 'http://127.0.0.1:5188',
            changeOrigin: true,
            headers: { Origin: 'http://127.0.0.1:5188' },
          },
        },
      },
    })
    let recordedPage
    const browser = await chromium.launch({
      executablePath:
        process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    })
    try {
      const viewport = { width: 1360, height: 870 }
      const page = await browser.newPage({
        viewport,
        reducedMotion: 'reduce',
        recordVideo: process.env.SPAN_QA_VIDEO ? { dir: tmp, size: viewport } : undefined,
      })
      recordedPage = page
      await page.route('**/agents', (route) =>
        route.request().method() === 'PUT'
          ? route.continue()
          : route.fulfill({ json: [{ id: 'codex', installed: true, connected: true, tools: true }] }),
      )
      const errors = []
      const measureChat = (request) => {
        const path = new URL(request.url()).pathname.split('/agent-chats')[1]
        if (path === undefined || !['GET', 'PUT'].includes(request.method())) return
        const key = request.method() + ' /agent-chats' + path.replace(/[a-f\d-]{36}/gi, '{id}')
        const list = times.get(key) ?? []
        list.push(request.timing().responseEnd)
        times.set(key, list)
      }
      page.on('requestfinished', measureChat)
      // The chat can close an answer stream after receiving the final tool result.
      // Record first byte when headers arrive, independent of how the stream ends.
      page.on('response', (response) => {
        if (!new URL(response.url()).pathname.endsWith('/answers') || !response.ok()) return
        const key = response.url().includes('/factory/runs/')
          ? 'POST /runs/{id}/answers first byte'
          : 'POST /answers first byte'
        const list = times.get(key) ?? []
        list.push(response.request().timing().responseStart)
        times.set(key, list)
      })
      page.on('requestfinished', (request) => {
        const path = new URL(request.url()).pathname
        const key = path.endsWith('/factory/agents')
          ? 'PUT /agents'
          : /\/(steering|continuation)$/.test(path)
            ? 'POST /runs/{id}/' + path.split('/').at(-1)
            : path.endsWith('/specification')
              ? 'POST /runs/{id}/specification'
              : path.endsWith('/tool-decisions')
                ? 'POST /tool-decisions'
                : undefined
        if (!key || !['POST', 'PUT'].includes(request.method())) return
        const list = times.get(key) ?? []
        list.push(request.timing().responseEnd)
        times.set(key, list)
      })
      page.on('pageerror', (e) => errors.push(e.message))
      const site = 'http://127.0.0.1:5378/?role=ic#/factory'
      await call('DELETE', '/repositories', { path })
      await page.goto(site)
      await expect(page.locator('.sf-flow .ds-radial-segment')).toHaveCount(5)
      const click = async (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 6500 })
      await expect(page.getByRole('tab', { name: /Runs|Repositories/ })).toHaveCount(0)
      await page.route('**/agents/codex/skills', (route) => route.fulfill({ json: [] }))
      const beforeGuidance = (await call()).profiles.testing
      await click('Agent settings')
      await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible()
      const settings = page.getByRole('dialog')
      await click('Review settings')
      await settings.getByRole('textbox',{name:'Additional instructions'}).fill('Verify the requirements.')
      await click('Stage models')
      await expect(settings.getByRole('button', { name: /Testing effort/ })).toBeEnabled()
      await expect(settings.getByRole('button', { name: /Testing model/ })).toBeEnabled()
      await expect(settings).toContainText('GPT-6.3-Astra')
      await expect(settings).toContainText('Coding and Testing share one turn')
      await click('Testing settings')
      await expect(page.getByRole('textbox', { name: 'Additional instructions' })).toHaveValue(
        'Check the acceptance criteria',
      )
      await page
        .getByRole('textbox', { name: 'Additional instructions' })
        .fill('Check the acceptance criteria and edge cases.')
      await expect(settings.getByRole('button', { name: 'Save changes' })).toBeEnabled()
      await click('Stage models')
      await shot(page, 'agent-settings')
      await page.setViewportSize({ width: 390, height: 844 })
      await shot(page, 'agent-settings-mobile')
      assert.ok(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await page.setViewportSize({ width: 1360, height: 870 })
      await click('Save changes')
      await expect(page.getByRole('dialog', { name: 'Factory profiles' })).toHaveCount(0)
      assert.equal(
        (await call()).profiles.testing.instructions,
        'Check the acceptance criteria and edge cases.',
      )
      assert.equal((await call()).profiles.review.instructions, 'Verify the requirements.')
      assert.deepEqual((await call()).profiles.testing, {
        ...beforeGuidance,
        instructions: 'Check the acceptance criteria and edge cases.',
      })
      await click('Agent')
      await page.goto(site.replace('#/factory', '#/integrations?view=repositories'))
      await expect(page.getByRole('dialog', { name: 'Repositories' })).toBeVisible()
      await page.getByRole('textbox', { name: 'Repository path' }).fill(path)
      await click('Add repository')
      await expect(page.locator('.ic-checkout')).toContainText('demo/widget')
      await shot(page, 'repositories')
      await page.setViewportSize({ width: 390, height: 844 })
      await shot(page, 'repositories-mobile')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.setViewportSize({ width: 1360, height: 870 })
      await page.getByRole('link', { name: 'View in Knowledge' }).click()
      await expect(page.locator('.kg-map-status')).toContainText('demo/widget')
      if (await page.getByRole('button', { name: 'Close chat', exact: true }).isVisible())
        await click('Close chat')
      await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
      await expect(page.locator('.kg-detail-body h2')).toHaveText('demo/widget')
      await shot(page, 'repository-node')
      await page.getByRole('link', { name: 'Manage repositories' }).click()
      await page.locator('.ic-checkout').getByRole('link', { name: 'Software factory' }).click()
      await expect(page.locator('.sf-map')).toBeVisible()
      if (await page.getByRole('button', { name: 'Close chat', exact: true }).isVisible())
        await click('Close chat')
      await click('Agent')
      const message = page.getByRole('textbox', { name: 'Message', exact: true })
      const triage = page.locator('.cp-window')
      await expect(triage.locator('.cp-head')).toHaveText('New chat')
      await expect(triage.getByRole('group', { name: 'Span Agent' })).toBeVisible()
      await expect(triage.locator('.wa-effort')).toBeVisible()
      await shot(triage, 'triage-start')
      await page.setViewportSize({ width: 320, height: 660 })
      const toolbar = triage.locator('.cp-actions')
      const sendButton = toolbar.getByRole('button', { name: 'Send message' })
      await expect(sendButton).toBeInViewport()
      const modelBox = await toolbar.locator('.wa-model').boundingBox()
      assert.ok(Math.abs((await sendButton.boundingBox()).y - modelBox.y) < 3)
      await shot(triage, 'triage-narrow')
      await page.setViewportSize({ width: 1360, height: 870 })
      const ask = async (text) => {
        await message.fill(text)
        await click('Send message')
      }
      // An isolated pass exercises accepting a conversational design before a draft exists.
      if (process.env.SPAN_QA_INTAKE_AGREEMENT === '1') {
        // Restore a draft saved before Intake made its page context permanent.
        const sendDetachedDraft = async (text, id = '') => {
          await page.evaluate(({ id, text }) => {
            const key = 'span.chat./api/v1/workspaces/ic'
            sessionStorage.setItem(key, JSON.stringify({ id, mode: 'open', context: false }))
            sessionStorage.setItem(key + '.draft.' + id, JSON.stringify({ text, context: false }))
          }, { id, text })
          await page.reload()
          await expect(message).toHaveText(text)
          await expect(triage.getByRole('button', { name: 'Toggle page context' })).toHaveCount(0)
          await expect(triage.locator('.cp-attachments')).toBeHidden()
          const sent = page.waitForRequest((r) => r.url().endsWith('/ic/answers') && r.method() === 'POST')
          await click('Send message')
          const body = (await sent).postDataJSON()
          assert.equal(body.context.page, 'Software factory')
          assert.equal(body.spanMcp, true)
          assert.ok(body.triage.chat)
          if (id) assert.equal(body.triage.chat, id)
        }
        await sendDetachedDraft('What would you suggest for a second example?')
        await expect(triage).toContainText('Does that fit?')
        await ask('Would that change the first assertion?')
        await expect(triage).toContainText('The first assertion stays unchanged.')
        assert.equal((await call()).runs.length, 0)
        await ask('That sounds right.')
        const reviewTasks = triage.getByRole('region', { name: 'Task review' })
        await expect(reviewTasks).toBeVisible({ timeout: 12000 })
        await expect(triage.getByText('The first assertion stays. Review the second test below.')).toHaveCount(1)
        const first = await waitFor('specReview')
        assert.equal(first.specKit.revisions.length, 1)
        assert.match(first.specKit.revisions[0].documents.tasks, /T001/)
        assert.equal(first.specKit.approved, null)
        assert.equal(first.turns.length, 1)
        assert(first.specKit.revisions[0].documents.plan.includes('Requirements checklist'))
        await shot(triage, 'intake-tasks-ready')
        await message.fill('Why keep the first assertion?')
        const inline = triage.locator('.cp-log > div').filter({ hasText: 'That sounds right.' })
        await expect(reviewTasks.locator('.task-list-item')).toHaveCount(1)
        await expect(inline.getByRole('region', { name: 'Plan', exact: true })).toBeVisible()
        await expect(inline.getByRole('region', { name: 'Task review' })).toContainText('T001')
        assert.deepEqual(first.turns[0].activity.flatMap(e=>e.intakeStep?[e.intakeStep]:[]),
          ['speckit-package'])
        await expect(triage.getByRole('button', { name: 'Approve & start coding' })).toBeDisabled()
        await expect(message).toHaveText('Why keep the first assertion?')
        await expect(triage.locator('.cp-compose')).toHaveCount(1)
        await click('Send message')
        await expect(triage).toContainText('It preserves coverage of the original input.')
        const transcript = await triage.getByRole('log').innerText()
        assert(transcript.includes('T001'))
        assert(transcript.indexOf('T001') < transcript.indexOf('Why keep the first assertion?'))
        await expect(triage.getByRole('button', { name: /View session/ })).toHaveCount(0)
        assert.equal((await call()).runs[0].specKit.revisions.length, 1)
        await ask('I agree with the design, including the third case.')
        await expect(triage.getByText('The checklist now covers three inputs.')).toHaveCount(1, { timeout: 12000 })
        const latest = await waitFor('specReview')
        assert.equal(latest.specKit.revisions.length, 2)
        assert.match(latest.specKit.revisions[1].documents.tasks, /T002/)
        assert.deepEqual(
          latest.turns.at(-1).activity.flatMap((event) => (event.intakeStep ? [event.intakeStep] : [])),
          ['speckit-package'],
        )
        assert.equal(latest.specKit.approved, null)
        assert.equal(latest.patch, '')
        assert(latest.turns.every(t=>t.role==='intake'))
        await restart()
        const restored = (await call('GET', '/metrics')).sessions.find((s) => s.id === latest.id)
        assert.equal(restored.turns.at(-1).role, 'intake')
        assert.equal(first.turns[0].threadId, latest.turns.at(-1).threadId)
        await page.reload()
        await expect(reviewTasks).toHaveCount(1)
        await expect(page.getByRole('button', { name: /Needs you/ })).toHaveCount(0)
        await expect(reviewTasks.locator('.task-list-item')).toHaveCount(2)
        await expect(triage.getByText('Draft v2')).toHaveCount(0)
        await expect(message).toHaveAttribute('aria-placeholder', 'Ask for changes or keep discussing…')
        await expect(triage.getByRole('region', {name:'Plan',exact:true})).toContainText('Use node --test')
        await shot(triage, 'intake-plan-restored')
        await shot(triage, 'intake-tasks-restored')
        await expect(triage.getByRole('button', { name: 'Approve & start coding' })).toBeVisible()
        await expect(triage.getByRole('group',{name:'Confirm factory action'})).toHaveCount(0)
        await expect(triage.getByRole('region', { name: 'Task review' })).toHaveCount(1)
        await expect(triage.getByText('It preserves coverage of the original input.')).toHaveCount(1)
        await sendDetachedDraft('Why keep the first assertion?', first.triageChat)
        await expect(triage.getByText('It preserves coverage of the original input.')).toHaveCount(2)
        await expect(triage.getByRole('button', { name: /View session/ })).toHaveCount(0)
        await click('Minimize chat')
        await page.locator('.sf-canvas').getByRole('button', { name: 'New task', exact: true }).click()
        await expect(triage.getByRole('group', { name: 'Span Agent' })).toBeVisible()
        await expect(triage.getByRole('log')).toHaveCount(0)
        await click('Close chat')
        await page.locator('.sf-flow [data-node]').first().click()
        await expect(triage).toContainText('What would you suggest for a second example?')
        await message.fill('What about another input?')
        await page.reload()
        await expect(message).toHaveText('What about another input?')
        await expect(triage.getByText('It preserves coverage of the original input.')).toHaveCount(2)
        await expect(reviewTasks).toHaveCount(1)
        const saved = await call()
        assert.equal(saved.runs.length, 1)
        assert.equal(saved.runs[0].triageChat, first.triageChat)
        assert.equal(saved.runs[0].specKit.approved, null)
        const history = await fetch(root + 'ic/agent-chats').then((r) => r.json())
        assert.deepEqual(history.map((row) => row.id), [first.triageChat])
        assert.deepEqual(errors, [])
        return
      }
      await page.locator('.cp-actions .wa-effort').click()
      await page.getByRole('slider', { name: 'Reasoning effort' }).press('End')
      await page.getByRole('slider', { name: 'Reasoning effort' }).press('Enter')
      await message.focus()
      await page.keyboard.insertText('What should we change for @ticket')
      await page.getByRole('option').filter({ hasText: task.title }).click()
      await page.keyboard.insertText('in @demo/widget')
      await page.getByRole('option').filter({ hasText: 'demo/widget' }).click()
      await page.keyboard.press('Shift+ArrowLeft')
      await page.keyboard.insertText('?')
      await click('Send message')
      await expect(page.locator('.cp-window')).toContainText('Inspecting the checkout')
      await expect(page.locator('.cp-window')).toContainText('Which value should we cover?')
      await expect(triage.locator('.cp-head .cp-title')).toContainText('What should we change')
      await triage.locator('.cp-head .cp-title').click()
      await expect(triage.getByRole('textbox', { name: 'Chat title' })).toBeFocused()
      await page.keyboard.press('Escape')
      // A phrase handled locally elsewhere must still reach the Intake thread.
      await ask('Trace links')
      await expect(page.locator('.cp-window')).toContainText('The selected ticket points to the example test.')
      assert.equal((await call()).runs.length, 0)
      const selection = {
        viewer: { id: 'example', login: 'tester' },
        selection: {
          repos: ['Demo/Widget', 'Demo/Remote'],
          requests: true,
          firstReview: false,
          mergeTime: false,
          delivery: true,
          insights: false,
        },
        paused: false,
        synced: 1,
        next: 1,
        samples: [],
        error: null,
      }
      await query(
        'INSERT INTO ' + database + '_ic.sync_log FORMAT JSONEachRow',
        JSON.stringify({
          stream: 'github/pull-requests',
          key: '',
          version: 1,
          payload: JSON.stringify([1, selection]),
        }),
      )
      assert.deepEqual((await call()).available, ['demo/remote'])
      assert.equal((await (await fetch(root + 'personal/factory')).json()).available, undefined)
      await ask('Please prepare a new spec in demo/remote')
      await expect(page.locator('.sf-intake')).toContainText('demo/remote · Clone from GitHub if missing')
      await expect(page.getByRole('button', { name: 'Clone and generate spec' })).toBeVisible()
      await shot(page, 'clone-review')
      const decision = page.waitForRequest((r) => r.url().endsWith('/tool-decisions'))
      await click('Decline')
      const rejected = await decision
      await expect(page.locator('.cp-window')).toContainText('User declined')
      assert.equal((await call()).runs.length, 0)
      const replay = await fetch(url + '/tool-decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...rejected.postDataJSON(), approve: true }),
      })
      assert.equal(replay.status, 409)
      await ask('Write up the second case we just discussed')
      const draftTurn = page.locator('.cp-message').filter({ hasText: 'Write up the second case' }).locator('..')
      const requestReply = draftTurn.locator('.ar-reply')
      await expect(triage.locator('.cp-head')).toContainText('Add a test case')
      await expect(triage.locator('.sf-triage')).toHaveCount(1)
      await expect(requestReply.getByRole('status')).toContainText('Considering your message')
      await requestReply.getByRole('button', {name:'Agent activity'}).click()
      await expect(requestReply.locator('.ar-response[data-section="activity"]')).toHaveCount(1)
      await expect(requestReply.locator('.ar-tool[data-group] > button').first()).toBeVisible()
      await expect(triage.locator('.sf-triage .ar-working, .sf-triage .ar-reply')).toHaveCount(0)
      await expect(requestReply).not.toContainText('Worked for')
      await expect(requestReply).not.toContainText('Requested planning.')
      await expect(requestReply.getByRole('button', { name: 'Copy response' })).toHaveCount(0)
      await expect(page.getByRole('group', { name: 'Confirm factory action' })).toHaveCount(0)
      await shot(page, 'agent-intake')
      await requestReply.locator('.ar-tool[data-group] > button').first().click()
      const group = requestReply.locator('.ar-tool-group').first()
      await expect(group.locator('[data-provider="span"]')).toHaveCount(2)
      const checkIntake = async (panel, ready) => {
        await panel.getByRole('button', { name: 'Checked tickets and repositories' }).click()
        const matches = panel.getByRole('region', { name: 'Ticket and repository matches' })
        await expect(matches).toContainText('Add a test case')
        await expect(matches).toContainText('demo/widget')
        await panel.getByRole('button', { name: ready ? 'Drafted specification v1' : 'Started drafting the spec' }).click()
        const draft = panel.getByRole('region', { name: 'Specification draft' })
        await expect(draft).toContainText('Add a test case')
        await expect(draft).toContainText('demo/widget')
        await expect(draft).not.toContainText('spec.md')
        await expect(panel).not.toContainText(/factory_generate_spec|factory_discover_context|Spec generation started/)
      }
      await checkIntake(group, false)
      await shot(page, 'tool-activity')
      await requestReply.getByRole('button',{name:'Agent activity'}).click()
      await writeFile(join(tmp, 'release-draft'), '')
      await expect(page.getByRole('radio', { name: /Use 2/ })).toBeVisible({ timeout: 12000 })
      const card = draftTurn.locator('.ar-changes')
      const initialReply = 'The proposed design adds one input while preserving the original assertion.'
      const revisedReply = 'I kept the first case and chose 2 for the second assertion.'
      const taskReply = 'T001 adds the second assertion and checks both values with the Node test runner.'
      await expect(page.getByText(initialReply)).toHaveCount(1)
      await expect(requestReply).toContainText(initialReply)
      await expect(requestReply).toContainText('Worked for')
      await expect(triage.locator('.cp-head')).toContainText('Add a test case')
      const copyReply = requestReply.getByRole('button', { name: 'Copy response' })
      await expect(copyReply).toHaveCount(1)
      await expect(page.locator('.cp-window')).not.toContainText('Requested planning.')
      await expect(card).toHaveCount(0)
      await expect(requestReply.locator('.sf-revision + .ar-tools')).toHaveCount(1)
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text) => {
              window.copiedReply = text
            },
          },
        })
      })
      await copyReply.click()
      assert.equal(await page.evaluate(() => window.copiedReply), initialReply)
      await page.evaluate(() => {
        delete navigator.clipboard
        delete window.copiedReply
      })
      const activity = requestReply.getByRole('button', { name: 'Agent activity' })
      if ((await activity.getAttribute('aria-expanded')) === 'false') await activity.click()
      await expect(activity).toHaveText(/^Worked for [^.]+$/)
      await expect(requestReply).not.toContainText('View activity')
      const tools = requestReply.getByRole('button', { name: 'Project context' })
      if ((await tools.getAttribute('aria-expanded')) === 'false') await tools.click()
      await expect(requestReply.getByText('Optional file unavailable · AGENTS.md')).toBeVisible()
      await expect(requestReply.locator('[data-failed]')).toHaveCount(0)
      await shot(triage, 'optional-guidance')
      await activity.click()
      await expect(page.getByRole('button', { name: /^View spec|^Review spec$/ })).toHaveCount(0)
      await expect(requestReply).not.toContainText('spec.md')
      await expect(requestReply).not.toContainText('tasks.md')
      await expect(message).toBeEditable()
      await ask('Why a second value?')
      await expect(page.locator('.cp-window')).toContainText('It checks another input')
      const plainReply = triage.locator('.ar-reply').filter({ hasText: 'It checks another input' })
      await expect(plainReply.getByRole('button', { name: 'Agent activity' })).toHaveCount(0)
      await expect(plainReply).not.toContainText('Worked for')
      await expect(plainReply.getByRole('button', { name: 'Copy response' })).toBeVisible()
      const collapsedAnswerGap = () =>
        page.locator('.cp-window .ar-activity').last().evaluate((activity) => {
          const button = activity.querySelector('button[aria-expanded="false"]')
          const answer = activity.nextElementSibling.querySelector('.ar-markdown')
          return answer.getBoundingClientRect().top - button.getBoundingClientRect().bottom
        })
      await expect.poll(collapsedAnswerGap).toBe(2)
      await expect(page.locator('.cp-message > small')).toHaveCount(0)
      await expect(triage.locator('.cp-attachments')).toBeHidden()
      await expect(card).toHaveCount(0)
      await expect(triage.locator('.cp-log > div').filter({ hasText: 'Why a second value?' }).locator('.ar-changes')).toHaveCount(0)
      await expect(triage.locator('.sf-triage .ar-changes')).toHaveCount(0)
      await shot(triage, 'followup-with-card')
      await shot(page, 'triage-chat')
      await shot(page.locator('.cp-window'), 'intake-followup')
      await expect(triage.locator('.cp-compose')).toHaveCount(1)
      await expect(triage.getByText(initialReply)).toHaveCount(1)
      await expect(triage).toContainText('Why a second value?')
      await expect(triage.getByRole('radiogroup')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Approve & start coding' })).toHaveCount(0)
      await shot(page, 'triage')
      const pending = (await call()).runs[0]
      assert.equal(pending.specKit.intake, 'Write up the second case we just discussed')
      const specPath = '/runs/' + pending.id + '/specification'
      await call('POST', specPath, { action: 'approve', revision: 1 }, 409)
      await call('POST', specPath, { action: 'tasks', revision: 1 }, 409)
      await call('POST', '/runs/' + pending.id + '/approval', {}, 409)
      await call('POST', specPath, { action: 'revise', revision: 1, feedback: '' }, 422)
      await call('POST', specPath, { action: 'approve', revision: 1, feedback: 'skip' }, 422)
      await call('DELETE', '/repositories', { path }, 409)
      assert.equal(git('branch', '--list', 'span/*'), '')
      const custom = page.getByRole('textbox', { name: 'Custom answer' })
      await expect(custom).toHaveCount(0)
      const composer = page.locator('.cp-window .sf-questions')
      await expect(triage.getByRole('textbox')).toHaveCount(1)
      await expect(composer.getByRole('radiogroup')).toBeVisible()
      await expect(triage.getByRole('group', { name: 'Planning files' })).toHaveCount(0)
      const chat = page.locator('.cp-window')
      const chatHeight = await chat.evaluate((node) => node.offsetHeight)
      await expect(chat.getByRole('log')).toHaveCount(1)
      const resize = chat.getByRole('separator', { name: 'Panel height' })
      await expect(resize).toHaveAttribute('aria-valuenow', String(chatHeight))
      await expect(page.getByText('Draft v1')).toBeHidden()
      const choice = page.getByRole('radio', { name: /Use 2/ })
      const updateSpec = page.getByRole('button', { name: 'Update spec' })
      await expect(choice).not.toBeChecked()
      await expect(updateSpec).toBeDisabled()
      await page.keyboard.press('1')
      await expect(choice).toBeChecked()
      const other = composer.getByRole('button', { name: 'Other…' })
      await other.click()
      await expect(custom).toBeFocused()
      await custom.fill('Use ')
      await custom.press('2')
      await expect(custom).toHaveValue('Use 2')
      await expect(choice).not.toBeChecked()
      await custom.fill('Use 4')
      const resumeQuestions = chat.getByRole('button', { name: 'Resume questions' })
      await composer.getByRole('button', { name: 'Close questions' }).click()
      await expect(resumeQuestions).toBeVisible()
      await expect(composer).toBeHidden()
      await resumeQuestions.click()
      await expect(custom).toHaveValue('Use 4')
      await custom.press('Escape')
      await expect(resumeQuestions).toBeVisible()
      await expect(page.locator('.sf-confirm')).toHaveCount(0)
      await expect(chat.getByRole('button', { name: 'Approve & start coding' })).toHaveCount(0)
      const waiting = (await call()).runs[0]
      assert.equal(waiting.stage, 'specReview')
      assert.equal(waiting.specKit.revisions.length, 1)
      assert.equal(waiting.specKit.revisions[0].documents.plan, '')
      evaluations.push(
        scoreFactoryRun(waiting, {
          name: 'Ambiguous ticket',
          stage: 'specReview',
          files: [],
          clarification: true,
        }),
      )
      await resumeQuestions.click()
      await expect(choice).not.toBeChecked()
      await custom.fill('Use 4')
      await expect(updateSpec).toBeEnabled()
      await page.locator('.sf-answer').filter({ hasText: 'Use 2' }).click()
      await expect(choice).toBeChecked()
      await expect(custom).toHaveCount(0)
      const planningFiles = chat.getByRole('group', { name: 'Planning files' })
      const planReader = page.locator('dialog:modal')
      await expect(planningFiles).toHaveCount(0)
      await click('Minimize chat')
      await expect(page.getByRole('button', { name: /Needs you/ })).toHaveCount(0)
      await click('Chat history')
      await page.locator('.sf-sessions [data-conversation]').filter({ hasText: 'Add a test case' }).first().click()
      await expect(choice).toBeChecked()
      await expect(page.locator('.sf-flow [data-flat]')).toHaveCount(0)
      await updateSpec.click()
      await expect(chat.locator('.sf-confirm')).toHaveCount(0)
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await expect(chat.getByText(revisedReply)).toHaveCount(1, { timeout: 9000 })
      const prepare = 'Prepare spec, plan and tasks'
      await expect(chat.getByRole('button', { name: prepare })).toBeVisible()
      await expect(chat.getByText(revisedReply)).toHaveCount(1)
      await shot(page, 'spec')
      await page.setViewportSize({ width: 390, height: 844 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await shot(page, 'spec-mobile')
      await page.setViewportSize({ width: 1360, height: 870 })
      await expect(message).toHaveText('')
      await ask('Why a second value?')
      await expect(chat.getByText('It checks another input without changing the first case.')).toHaveCount(2)
      await expect(chat.getByRole('button', { name: 'Request revised spec' })).toHaveCount(0)
      assert.equal((await call()).runs[0].specKit.revisions.length, 2)
      await expect(planningFiles).toHaveCount(0)
      await expect(chat.getByRole('button', { name: prepare })).toHaveCount(1)
      await click('Minimize chat')
      // Previously saved archive links should still resolve.
      await page.goto(site.replace('#/factory', '#/factory?history=sessions'))
      await page.getByRole('link', { name: /Add a test case|Write up the second case/ }).click()
      await expect(page.getByRole('button', { name: prepare })).toBeVisible()
      await expect(chat).toContainText('Why a second value?')
      await restart()
      const restored = await browser.newPage()
      restored.on('requestfinished', measureChat)
      await restored.goto(page.url())
      await expect(restored.getByRole('button', { name: prepare })).toBeVisible()
      await expect(restored.locator('.cp-window')).toContainText('It checks another input')
      await expect(restored.locator('.cp-window')).not.toContainText('One requirement covered')
      const history = restored.locator('.cp-window')
      for (const text of [initialReply, revisedReply]) await expect(history.getByText(text)).toHaveCount(1)
      await expect(history).not.toContainText('Requested planning.')
      const resultCard = (panel, reply) =>
        panel.locator('.cp-log > div').filter({ hasText: reply }).locator('.ar-changes, .sf-plan')
      await expect(resultCard(history, initialReply)).toHaveCount(0)
      await expect(resultCard(history, revisedReply)).toHaveCount(0)
      await expect(history.getByRole('button', { name: prepare })).toHaveCount(1)
      await expect(resultCard(history, 'Why a second value?')).toHaveCount(0)
      const transcript = await history.innerText()
      assert(transcript.indexOf(initialReply) < transcript.indexOf('Why a second value?'))
      assert(transcript.indexOf(revisedReply) < transcript.lastIndexOf('Why a second value?'))
      await restored.getByRole('button', { name: 'Agent activity', exact: true }).first().click()
      await expect(restored.locator('.ar-activity').first()).toContainText('Inspected the checkout.')
      await restored.locator('.ar-activity').first().getByRole('button', { name: 'Ticket and repository' }).click()
      await expect(restored.locator('.ar-activity').first()).toContainText('Checked tickets and repositories')
      await expect(restored.locator('.ar-activity').first()).toContainText('Read example.test.mjs')
      const inspected = restored.locator('.ar-activity').first()
      await inspected.getByRole('button', { name: 'Read example.test.mjs' }).click()
      const sourceDetails = inspected.getByRole('region', { name: 'Committed source' })
      await expect(sourceDetails).toContainText('example.test.mjs')
      await expect(sourceDetails).toContainText('demo/widget')
      await expect(sourceDetails).toContainText(/Commit [a-f0-9]{8}/)
      await expect(sourceDetails).not.toContainText('assert.equal')
      const original = history.locator('.cp-log > div').filter({ hasText: initialReply })
      await original.getByRole('button', { name: 'Agent activity', exact: true }).click()
      await original.getByRole('button', { name: 'Planning request' }).click()
      await checkIntake(original, true)
      const expandFactoryActivity = async (panel, reply) => {
        const turn = panel.locator('.cp-log > div').filter({ hasText: reply })
        const activity = turn.getByRole('button', { name: 'Agent activity', exact: true })
        if ((await activity.getAttribute('aria-expanded', { timeout: 4500 })) === 'false') await activity.click()
        const group = turn.locator('.ar-tool[data-group] > button').first()
        if ((await group.getAttribute('aria-expanded')) === 'false') await group.click()
        return turn
      }
      await expect(restored.getByRole('button', { name: 'Generate spec' })).toHaveCount(0)
      await restored.close()
      await click('Close chat')
      await page.locator('.ds-radial-point[data-node]').first().click()
      await expect(message).toBeEditable()
      await expect(chat).toContainText('Write up the second case we just discussed')
      await ask('Why a second value?')
      await expect(chat.getByText('It checks another input without changing the first case.')).toHaveCount(3)
      const draft = (await call()).runs[0]
      assert.equal(draft.specKit.revisions.length, 2)
      assert.equal(draft.specKit.revisions[1].feedback, 'Use 2')
      assert.equal(draft.specKit.revisions[1].documents.tasks, '')
      await call('POST', specPath, { action: 'approve', revision: 2 }, 409)
      await ask('That design works for me.')
      const taskCard = resultCard(chat, taskReply)
      await expect(taskCard).toContainText('Use node --test', { timeout: 15000 })
      await expect(chat.getByRole('group', { name: 'Plan approval' })).toContainText('1 task · 1 file · 1/1 requirement')
      await expect(chat.locator('.ar-changes, .sf-plan')).toHaveCount(1)
      await expect(chat.getByRole('button', { name: prepare })).toHaveCount(0)
      await expect(draftTurn.getByRole('button', { name: 'Approve & start coding' })).toHaveCount(0)
      await taskCard.scrollIntoViewIfNeeded()
      await expect(chat.getByText(taskReply)).toHaveCount(1)
      await expect(chat).not.toContainText('Requested planning.')
      const explanation = chat.locator('.ar-reply').filter({ hasText: taskReply })
      await expect(explanation.getByRole('button', { name: 'Copy response' })).toBeVisible()
      await expect(explanation.getByRole('button', { name: 'Agent activity' })).toBeVisible()
      const taskActivity = await expandFactoryActivity(chat, taskReply)
      await taskActivity.getByRole('button', { name: 'Prepared tasks for design v2' }).click()
      const breakdown = taskActivity.getByRole('region', { name: 'Task breakdown' })
      await expect(breakdown).not.toContainText('v3')
      await expect(breakdown).toContainText('tasks.md · analysis.md')
      await expect(breakdown).toContainText('1 task prepared for review')
      await taskActivity.getByRole('button', { name: 'Agent activity', exact: true }).click()
      await expect(chat.getByText(initialReply)).toHaveCount(1)
      await expect(chat.getByText(revisedReply)).toHaveCount(1)
      const prepared = (await waitFor('specReview')).specKit
      assert.equal(prepared.revisions.length, 3)
      assert.equal(prepared.revisions[2].documents.spec, prepared.revisions[1].documents.spec)
      assert.equal(prepared.approved, null)
      assert(!JSON.stringify(prepared.revisions).includes(taskReply))
      await call('POST', specPath, { action: 'approve', revision: 2 }, 409)
      await shot(page, 'tasks-prepared')
      await shot(page.locator('.cp-window'), 'tasks')
      await expect(taskCard).not.toContainText('Draft v2')
      await expect(taskCard.getByRole('region', { name: 'Plan', exact: true })).toContainText('Use node --test')
      await expect(taskCard).not.toContainText('Is the first case preserved?')
      await shot(chat, 'native-plan')
      const checklist = chat.getByRole('region', { name: 'Task review' })
      await expect(checklist).toContainText('T001 Extend example.test.mjs for FR-001')
      await taskCard.getByRole('button', { name: 'plan.md' }).click()
      await expect(planReader).toContainText('Is the first case preserved?')
      await expect(planReader).toContainText('Draft v2')
      await planReader.getByRole('button', { name: 'Requirement coverage' }).click()
      await expect(planReader).toContainText('FR-001 · T001')
      await planReader.getByRole('button', { name: 'Consistency analysis' }).click()
      await expect(planReader).toContainText('One requirement covered')
      await shot(page, 'task-review')
      assert.equal((await call()).runs[0].specKit.approved, null)
      await planReader.getByRole('button', { name: 'Run context' }).click()
      await expect(planReader.locator('.sf-evidence code')).toHaveText('example.test.mjs')
      await page.keyboard.press('Escape')
      await shot(page.locator('.cp-window'), 'tasks-open')
      await click('Approve & start coding')
      await expect(chat.getByRole('group', { name: 'Plan approval' })).toHaveCount(0)
      await expect(page.locator('.cp-window')).toContainText('Tasks approved', { timeout: 10000 })
      await shot(page.locator('.cp-window'), 'coding-start')
      await click('Minimize chat')
      const dot = page.locator('.ds-radial-point[data-node]')
      const started = async (role) => readFile(join(tmp, role + '.started'), 'utf8').catch(() => '')
      await expect.poll(async () => !!(await started('Coding')), { timeout: 10000 }).toBe(true)
      await expect(dot).toHaveCount(2)
      await click('Chat history')
      const conversations = page.getByRole('region', { name: 'Agent conversations' })
      await expect(conversations.locator('[data-activity="working"]')).toHaveCount(1)
      await expect(conversations).toContainText('Coding')
      await expect.poll(async () => (await call()).runs[0].turns.at(-1).preview).toEqual('Added a test')
      await shot(page, 'coding-implementation')
      const codingRun = (await call()).runs[0]
      assert.equal(codingRun.sharedImplementation, true)
      assert.equal(codingRun.stage, 'coding')
      assert.equal(codingRun.branch, 'span/' + codingRun.id)
      assert.equal(git('rev-parse', codingRun.branch), codingRun.base)
      assert(git('worktree', 'list', '--porcelain').includes('branch refs/heads/' + codingRun.branch))
      assert.equal(codingRun.checks, '')
      assert.equal(codingRun.turns.at(-1).elapsedMs, null)
      assert(!codingRun.turns.some((t) => t.role === 'testing'))
      await writeFile(join(tmp, 'release-Coding'), '')
      const review = dot.and(page.locator('[aria-label$="Ready for review"]'))
      // Check failures return to Coding in-turn. Only verified UI snapshots are recorded.
      await expect(review).toBeVisible({ timeout: 60000 })
      await expect(dot).toHaveCount(8)
      await expect(dot.and(page.locator('[aria-label*="Repair 2"]'))).toHaveCount(3)
      await shot(page, 'repair-ring')
      await expect(page.locator('.sf-flow .ds-radial-segment')).toHaveCount(5)
      await expect(page.locator('.sf-flow .ds-radial-links path')).toHaveCount(8)
      await expect(conversations.locator('[data-conversation]')).toHaveCount(1)
      await conversations.locator('[data-activity="approval"]').click()
      await expect(page.locator('.sf-flow [data-flat]')).toHaveCount(0)
      await expect(page.locator('.sf-flow [data-center]')).toHaveCount(0)
      await expect(review.locator('.ds-radial-unread')).toHaveCount(0)
      await expect(review).toHaveAttribute('data-activity', 'approval')
      const panel = page.locator('.cp-window')
      await expect(panel.locator('[data-stage="review"] .cp-question')).toHaveCount(0)
      await expect(panel.getByText(taskReply)).toHaveCount(1)
      await expect(panel.locator('[data-stage="coding"]')).toHaveCount(3)
      await expect(panel.locator('[data-stage="testing"]')).toHaveCount(3)
      await expect(panel.locator('.sf-review')).toContainText('Ready for review')
      await expect(message).toHaveAttribute('aria-placeholder', 'Ask about this review…')
      await expect(message).toBeEditable()
      await expect(panel.getByRole('button', { name: 'Review patch' })).toBeVisible()
      await shot(page, 'session-chat')
      await shot(page.locator('.cp-window'), 'review-ready')
      await click('Review patch')
      const diff = panel.getByLabel('Git diff')
      await expect(diff).toContainText('note.txt')
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      const patchSummary = panel.locator('.sf-patch').getByRole('button', { name: /4 files changed/ })
      await expect(patchSummary).toBeInViewport({ ratio: 1 })
      await expect(panel.getByRole('button', { name: 'Close details' })).toHaveCount(0)
      await shot(page, 'inline-diff')
      await patchSummary.click()
      await expect(patchSummary).toHaveAttribute('aria-expanded', 'false')
      await expect(diff).toHaveCount(0)
      await expect(panel.locator('.sf-patch')).not.toContainText(/Session context|Activity|automatic repairs/)
      await expect(panel).toContainText('FR-001 verified')
      const initialTest = panel.locator('[data-thread-anchor$=":2"]')
      const lastActivity = initialTest.locator('.ar-activity').last()
      const answerGap = () =>
        lastActivity.evaluate((activity) => {
          const answer = activity.nextElementSibling
          return answer.getBoundingClientRect().top - activity.getBoundingClientRect().bottom
        })
      // The review fixture returns only its verdict, with no tools or commentary.
      await expect(panel.locator('[data-stage="review"] .ar-activity')).toHaveCount(0)
      await expect(panel.locator('[data-stage="review"]').last()).not.toContainText('Worked for')
      const sessionHeight = () => panel.evaluate((node) => node.offsetHeight)
      const compactHeight = await sessionHeight()
      assert.ok(compactHeight < viewport.height, 'A long conversation stays within the window')
      await expect(resize).toHaveAttribute('aria-valuenow', String(compactHeight))
      await resize.press('ArrowDown')
      await expect.poll(sessionHeight).toBe(compactHeight - 16)
      await resize.dblclick()
      await expect.poll(sessionHeight).toBe(compactHeight)
      await click('Open full page')
      await expect.poll(sessionHeight).toBeGreaterThan(800)
      await click('Restore panel')
      await expect.poll(sessionHeight).toBe(compactHeight)
      await page.setViewportSize({ width: 1440, height: 1200 })
      await click('Expand composer')
      await expect(panel.getByRole('button', { name: 'Collapse composer' })).toBeVisible()
      await expect(panel.locator('.cp-editor')).toBeInViewport({ ratio: 1 })
      await expect(panel.locator('[data-stage="review"]').last().getByText(/FR-001 verified/)).toBeInViewport()
      await click('Collapse composer')
      await page.setViewportSize({ width: 1360, height: 870 })
      await panel.locator('.wa-model').click()
      await page.getByRole('option', { name: 'Focused', exact: true }).click()
      await expect(panel.locator('.wa-effort')).toHaveAccessibleName('Reasoning effort, Low')
      await panel.locator('.wa-effort').click()
      await page.getByRole('slider', { name: 'Reasoning effort' }).press('End')
      await page.getByRole('slider', { name: 'Reasoning effort' }).press('Enter')
      const followup = page.waitForRequest(
        (r) => r.url().includes('/factory/runs/') && r.url().endsWith('/answers'),
        { timeout: 5000 },
      )
      await ask('What stage is this in?')
      assert.equal((await followup).postDataJSON().attempt, 2)
      assert.equal((await followup).postDataJSON().effort, 'xhigh')
      await expect(panel).toContainText('This session is in review.', { timeout: 9000 })
      await expect(panel.getByRole('button', { name: /View session/ })).toHaveCount(0)
      await expect.poll(sessionHeight).toBeGreaterThanOrEqual(compactHeight)
      await expect(panel.locator('.cp-message small')).toHaveCount(0)
      await expect(panel.locator('.cp-log')).toHaveCSS('row-gap', '24px')
      await expect(panel.locator('.cp-question').first()).toHaveCSS('border-radius', '18px')
      await expect(panel.locator('.cp-editor')).toHaveCSS('border-radius', '22px')
      await shot(page, 'session-reply')
      await shot(page.locator('.cp-window'), 'review-reply')
      await shot(panel, 'session-panel')
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(message).toBeInViewport()
      assert.ok(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth))
      await shot(page, 'session-mobile')
      await page.setViewportSize({ width: 390, height: 420 })
      await expect(message).toBeInViewport()
      await expect(panel.getByRole('button', {name:'More', exact:true})).toBeVisible()
      await shot(panel, 'review-short')
      await panel.getByRole('button', {name:'More', exact:true}).click()
      await expect(panel.getByRole('button', {name:'Run history'})).toBeVisible()
      await panel.getByRole('button', {name:'Less', exact:true}).click()
      assert.ok(await panel.locator('.cp-thread').evaluate((node) => node.scrollHeight > node.clientHeight))
      await page.setViewportSize({ width: 1360, height: 870 })
      await message.fill('Keep this draft')
      await click('Minimize chat')
      const firstTest = dot.and(page.locator('[data-node$=":2"]'))
      await firstTest.click()
      const testPlan = panel.getByRole('button', { name: 'Run history' })
      await expect(testPlan).toHaveAttribute('aria-expanded', 'false')
      await expect(testPlan).toBeInViewport()
      await expect(panel.locator('.sf-testing')).toContainText('Earlier attempt')
      await expect(panel.getByRole('button', { name: 'Send message' })).toBeDisabled()
      await expect(panel.getByRole('button', { name: /Return to Review/ })).toBeVisible()
      await expect(panel.getByRole('button', { name: 'Request rerun' })).toHaveCount(0)
      await testPlan.click()
      await expect(panel.getByRole('region', { name: 'Test plan' })).toHaveCount(0)
      await testPlan.click()
      const testReplies = initialTest.locator('.ar-reply')
      await expect(initialTest.getByRole('region', { name: 'Test plan' })).toHaveCount(0)
      await expect(testReplies.last().locator('.ar-markdown').last()).toContainText('The test failed.')
      await expect(testReplies.last().locator('.sf-test-results + .ar-tools')).toHaveCount(1)
      await expect(panel).toContainText('failed')
      await initialTest.getByRole('button', { name: 'Agent activity', exact: true }).last().click()
      await expect(panel).toContainText('Checking the assertion against the patch.')
      await expect.poll(answerGap).toBe(2)
      const headerGap = await lastActivity.evaluate((activity) => {
        const header = activity.querySelector('button[aria-expanded="true"]')
        const steps = activity.querySelector('.ar-response')
        return steps.getBoundingClientRect().top - header.getBoundingClientRect().bottom
      })
      assert.equal(headerGap, 2, 'Keep the same gap above and below the expanded activity')
      const activityGap = await lastActivity.locator('.ar-markdown').evaluate((text) => {
        const { bottom } = text.getBoundingClientRect()
        const after = text.nextElementSibling.getBoundingClientRect()
        return after.top - bottom
      })
      assert.equal(activityGap, 4, 'Keep commentary close to the read tool')
      await page.mouse.move(0, 0)
      const readTool = initialTest.locator('.ar-tool-toggle[data-kind="read"]')
      await expect(readTool).toHaveCSS('column-gap', '6px')
      await expect(readTool.locator(':scope > svg')).toHaveCSS('width', '15px')
      await expect(readTool.locator(':scope > svg')).toHaveCSS('height', '15px')
      await expect(readTool).toHaveCSS('color', 'rgb(166, 166, 166)')
      await expect(initialTest.locator('.sf-test-row [data-failed]')).toHaveCSS('color', 'rgb(242, 130, 130)')
      const spaceBelow = await panel.evaluate((node) => {
        node.querySelector('.cp-thread').scrollTop = node.querySelector('.cp-thread').scrollHeight
        const bottom = node.querySelector('.cp-log').getBoundingClientRect().bottom
        return node.querySelector('.cp-composer-prompt').getBoundingClientRect().top - bottom
      })
      assert.ok(spaceBelow >= 19 && spaceBelow <= 24, `Unexpected transcript gap of ${spaceBelow}px`)
      await shot(page, 'testing-transcript')
      await shot(page.locator('.cp-window'), 'draft-protection')
      await shot(panel, 'testing-panel')
      await readTool.hover()
      await expect(readTool).toHaveCSS('color', 'rgb(223, 223, 223)')
      await readTool.click()
      const details = lastActivity.locator('.ar-tool-details')
      await expect(details).toBeVisible()
      const outputGap = await details.evaluate((node) => {
        const answer = node.closest('.ar-activity').nextElementSibling
        return answer.getBoundingClientRect().top - node.getBoundingClientRect().bottom
      })
      assert.equal(outputGap, 2, 'An open tool should not add a second gap before the answer')
      await shot(panel, 'testing-output')
      await readTool.click()
      await initialTest.getByRole('button', { name: 'Agent activity', exact: true }).last().click()
      await expect.poll(answerGap).toBe(2)
      await expect(panel).toContainText('This session is in review.')
      await expect(message).toHaveText('Keep this draft')
      await shot(page, 'testing-chat')
      await expect(panel.getByRole('button', { name: /^View (checks?|knowledge)$/i })).toHaveCount(0)
      await click('Minimize chat')
      await firstTest.click()
      await panel.getByRole('button', { name: 'Latest attempt' }).click()
      await expect(panel.getByRole('button', { name: 'Open Review' })).toBeVisible()
      await expect(panel.getByText('Browser passed on retry', { exact: true })).toBeVisible()
      // Recording previews load as they enter the conversation viewport.
      const clips = panel.locator('.sf-recording')
      await clips.first().scrollIntoViewIfNeeded()
      await expect(panel.getByRole('button', { name: /^Play recording.*First attempt.*Assertion error/ })).toBeVisible()
      await clips.last().scrollIntoViewIfNeeded()
      const recording = panel.getByRole('button', { name: /^Play recording.*Retry.*steps passed/ })
      const player = panel.getByLabel(/^Browser test recording.*Retry.*steps passed/)
      await expect(recording).toBeVisible()
      await expect.poll(() => player.evaluate((v) => v.readyState)).toBeGreaterThan(1)
      await expect(player).toHaveJSProperty('paused', true)
      await expect(recording).not.toHaveAttribute('aria-expanded')
      await recording.press('Enter')
      await expect(player).toHaveJSProperty('controls', true)
      await expect.poll(() => player.evaluate((v) => v.currentTime)).toBeGreaterThan(0)
      await shot(page, 'testing-replay')
      await shot(page.locator('.cp-window'), 'recordings')
      await click('Minimize chat')
      await review.click()
      await expect(message).toContainText('Keep this draft')
      await expect(panel).toContainText('This session is in review.')
      await message.press('ControlOrMeta+a')
      await message.press('Backspace')
      await click('Minimize chat')
      await review.click()
      await expect(diff).toHaveCount(0)
      await click('Review patch')
      await expect(diff).toContainText('note.txt')
      await click('Close chat')
      await click('Chat history')
      await conversations.getByRole('button', { name: /Add a test case|Write up the second case/ }).click()
      await click('Review patch')
      await expect(diff).toContainText('note.txt')
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await expect(page.getByText('2 automatic repairs', { exact: true })).toBeVisible()
      await click('Repair 1 · Test failure')
      await expect(panel).toContainText(/AssertionError|ERR_ASSERTION|fail 1/)
      await shot(page, 'repair-details')
      await click('Repair 1 · Test failure')
      await click('Repair 2 · Review findings')
      await expect(panel).toContainText('Correct the note')
      await click('Repair 2 · Review findings')
      await shot(page, 'review')
      await click('Approve & create PR')
      await expect(panel.getByRole('button', { name: 'Push & create PR' })).toBeVisible()
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await click('Go back')
      await expect(diff).toBeVisible()
      await expect(panel.getByRole('tablist', { name: 'Run details' })).toHaveCount(0)
      await click('Run history')
      await expect(panel.getByRole('log').last()).toContainText('Review the checked changes')
      await expect(page.getByText('Coding and test planning started')).toHaveCount(0)
      await expect(page.getByText('Test plan ready')).toHaveCount(0)
      await click('Coverage')
      await expect(page.locator('.sf-spec')).toContainText('FR-001 verified')
      await shot(page, 'coverage')
      await click('Review patch')
      await page.setViewportSize({ width: 390, height: 840 })
      await shot(page, 'mobile')
      await shot(page.locator('.cp-window'), 'review-mobile')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await expect(panel.getByRole('tablist', { name: 'Run details' })).toHaveCount(0)
      await click('Check output')
      await expect(panel.locator('.sf-detail pre').filter({ hasText: 'node --test passed' })).toBeVisible()
      await page.goto('about:blank')
      await restart()
      const [row] = (await call()).runs
      assert.equal(row.stage, 'review')
      assert.equal(row.specKit.approved, 3)
      const graph = await call('GET', '/repositories/graph')
      assert.equal(graph.repositories[0].sessions[0].approved, 3)
      assert.ok(row.events.some((text) => text.startsWith('Knowledge checked')))
      assert.equal(row.knowledge, undefined)
      assert.deepEqual(graph.repositories[0].sessions[0].requirements, [{id:'FR-001', inReview:true, inTestPlan:true}])
      assert(!JSON.stringify(graph).includes(path))
      assert(!JSON.stringify(graph).includes('note.txt'))
      assert.ok(!row.patch.includes('scratch'))
      assert.ok(row.events.some((event) => event.includes('Spec Kit implementation ready')))
      assert.ok(row.specKit.review.includes('verified'))
      assert.deepEqual(
        row.repairs.map((r) => r.from),
        ['checking', 'verifying'],
      )
      assert.equal(row.events.filter((e) => e === 'Inspecting changes and running checks').length, 3)
      assert(!row.patch.includes('review-only'))
      assert.equal(row.summary, 'Applied repair 2')
      assert.deepEqual(
        row.turns.map((t) => t.role),
        [
          'intake',
          'intake',
          'intake',
          'coding',
          'testing',
          'coding',
          'testing',
          'review',
          'coding',
          'testing',
          'review',
        ],
      )
      assert(row.turns.every((t) => t.threadId))
      assert.equal(row.turns[0].threadId, row.turns[1].threadId)
      assert.equal(row.turns[1].threadId, row.turns[2].threadId)
      assert.equal(row.turns[3].threadId, row.turns[4].threadId)
      const implementation = row.turns.filter((t) => ['coding', 'testing'].includes(t.role))
      assert.equal(new Set(implementation.map((t) => t.threadId)).size, 1)
      assert.deepEqual(implementation.map((t) => t.implementationVisit), [undefined, 3, 3, 3, undefined, 8])
      assert(row.turns.filter((t) => t.role === 'review').every((t) => t.threadId !== implementation[0].threadId))
      assert(row.turns.every((t) => t.elapsedMs >= 0 && t.output))
      assert.equal(row.turns.filter((t) => t.testPlan).length, 0)
      const videos = row.turns.at(-2).activity.filter((e) => e.tool?.name === 'run_playwright')
      assert.equal(videos.length, 2)
      const invalid = JSON.parse(videos[0].tool.result)
      assert.equal(invalid.failure, 'invalid_assertion')
      assert.equal(invalid.completed, 1)
      assert.equal(videos[0].tool.outcome, 'failed')
      const proof = videos[1].tool
      assert.equal(proof?.outcome, 'success')
      const { recording: video, completed } = JSON.parse(proof.result)
      assert.equal(completed, 19)
      assert.notEqual(video, invalid.recording)
      const proofIndex = row.turns.at(-2).activity.indexOf(videos[1])
      const recordingUrl = url + '/runs/' + row.id + '/recordings/' + row.turns.at(-2).started + '/' + proofIndex
      const replayTimes = []
      for (let i = 0; i < 5; i++) {
        const start = performance.now()
        const response = await fetch(recordingUrl)
        const bytes = await response.arrayBuffer()
        replayTimes.push(performance.now() - start)
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('content-type'), 'video/webm')
        assert.match(response.headers.get('cache-control'), /no-store/)
        assert.deepEqual(Buffer.from(bytes), await readFile(video))
      }
      times.set('GET /runs/{id}/recordings/{started}/{index}', replayTimes)
      assert.equal((await fetch(recordingUrl.replace('/ic/', '/personal/'))).status, 404)
      assert.ok((await readFile(invalid.recording)).length > 512)
      await rm(invalid.recording)
      assert.ok((await readFile(video)).length > 1024)
      if (process.env.SPAN_QA_DIR) await copyFile(video, join(process.env.SPAN_QA_DIR, 'testing.webm'))
      await rm(video)
      assert.equal((await fetch(recordingUrl)).status, 404)
      assert(row.turns[3].activity.some((e) => e.tool?.result?.includes('fixture proof')))
      assert(row.turns[3].activity.some((e) => e.tool?.name === 'fileChange'))
      assert(row.turns[6].activity.some((e) => e.tool?.name === 'read_file' && e.tool.outcome === 'success'))
      await page.setViewportSize({ width: 1360, height: 870 })
      await page.goto(site)
      await review.click()
      await expect(panel).toContainText('This session is in review.')
      await expect(panel.locator('.wa-model')).toHaveText('Focused')
      await expect(panel.locator('.wa-effort')).toHaveAccessibleName('Reasoning effort, Extra high')
      await expect(panel.locator('.cp-question').filter({ hasText: 'What stage is this in?' })).toHaveCount(1)
      await expect(panel.getByText(taskReply)).toHaveCount(1)
      await click('Minimize chat')
      await firstTest.click()
      await expect(message).toHaveText('')
      await expect(panel.locator('.wa-effort')).toHaveAccessibleName('Reasoning effort, High')
      await expect(panel).toContainText('This session is in review.')
      await click('Close chat')
      await page.goto('about:blank')
      await page.goto(site.replace('#/factory', '#/integrations'))
      await page.getByRole('link', { name: 'Repositories', exact: true }).click()
      await page.getByRole('link', { name: 'View in Knowledge' }).click()
      await expect(page.locator('.kg-map-status')).toContainText('demo/widget')
      await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
      await page.locator('.kg-neighbor').filter({ hasText: 'Factory session' }).click()
      await expect(page.locator('.kg-neighbor').filter({ hasText: 'Spec v2' })).toBeVisible()
      await shot(page, 'knowledge-session')
      await page.locator('.kg-neighbor').filter({ hasText: 'Spec v2' }).click()
      await page.getByRole('link', { name: 'Open in Factory' }).click()
      await expect(panel.locator('.sf-spec')).toBeVisible()
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await expect(panel).toHaveAttribute('aria-label', row.title)
      await expect(panel.locator('.cp-title')).toHaveCount(0)
      await expect(panel.getByRole('button', { name: 'Close details' })).toBeInViewport({ ratio: 1 })
      await shot(page, 'inline-spec')
      await expect(page.getByRole('tab', { name: 'Spec', exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      await page.goto('about:blank')
      await call('DELETE', '/repositories', { path }, 409)
      if (retryDelivery) await writeFile(join(tmp, 'simulate-429'), '')
      await call('POST', '/runs/' + row.id + '/approval', {}, 202)
      if (retryDelivery) {
        await expect
          .poll(async () => (await call()).runs[0].events.at(-1))
          .toContain('Automatic retry 1 of 2 in 60 seconds')
        assert.equal(git('rev-parse', row.branch), row.featureHead)
        assert.equal((await call()).runs[0].stage, 'approving')
        await new Promise((resolve) => setTimeout(resolve, 59000))
      }
      const approved = await waitFor('approved', 150)
      const deliveredIds = workerIds(approved)
      await expect.poll(() => archivedWorkers(deliveredIds)).toEqual(deliveredIds)
      assert.equal(approved.turns.filter((t) => t.role === 'delivery').length, retryDelivery ? 2 : 1)
      assert.equal(approved.tree, row.tree)
      assert.equal(approved.patch, row.patch)
      assert.deepEqual(approved.repairs, row.repairs)
      assert.deepEqual(
        approved.turns.filter((t) => t.role === 'coding').map((t) => t.threadTokens),
        [100, undefined, 100],
      )
      evaluations.push(
        scoreFactoryRun(approved, {
          name: 'Spec Kit with test and review repairs',
          stage: 'approved',
          files: ['answer.txt', 'example.test.mjs', 'index.html', 'note.txt'],
          repairs: ['checking', 'verifying'],
          clarification: true,
        }),
      )
      const receipts = approved.usage.filter((entry) => entry.role === 'coding' || entry.role === 'testing')
      assert.deepEqual(receipts.map((entry) => entry.visit), [3, 8])
      assert.equal(evaluations.at(-1).tokens, approved.usage.reduce((sum, entry) => sum + entry.tokens, 0))
      assert.equal(approved.turns.at(-1).role, 'delivery')
      assert.match(approved.turns.at(-1).output, /Release notes/)
      assert.equal(git('show', approved.branch + ':note.txt'), 'fixture')
      assert.equal(approved.commit, git('rev-parse', approved.branch))
      const delivered = (await call('GET', '/repositories/graph')).repositories[0]
      assert.equal(delivered.sessions[0].commit, approved.commit)
      assert.equal(delivered.lessons[0].session, approved.id)
      assert.match(delivered.lessons[0].lesson.observation, /second assertion/)
      assert.equal(delivered.lessons[0].lesson.repairs.length, 2)
      assert.equal(git('rev-parse', 'HEAD'), base)
      assert.equal(git('diff', '--cached'), '')
      assert.equal(await readFile(join(path, 'example.test.mjs'), 'utf8'), 'uncommitted')
      await call('POST', '/runs/' + row.id + '/approval', {}, 409)
      const second = (await call('POST', '/runs', input, 202)).runs[0]
      await call('POST', '/runs', input, 409)
      const before = performance.now()
      const response = await fetch(url + '/runs/' + second.id + '/events')
      assert.equal(response.status, 200)
      const reader = response.body.getReader()
      await reader.read()
      times.set('GET events first byte', [performance.now() - before])
      await reader.cancel()
      await call('POST', '/runs/' + second.id + '/cancellation', {}, 202)
      await waitFor('cancelled')
      const third = (await call('POST', '/runs', { ...input, check: 'patch' }, 202)).runs[0]
      evaluations.push(
        scoreFactoryRun(await waitFor('review'), {
          name: 'Direct patch-only run',
          stage: 'review',
          files: ['example.test.mjs', 'note.txt'],
        }),
      )
      const checked = (await call()).runs[0]
      const resume = '/runs/' + third.id + '/continuation'
      await call('POST', resume, { attempt: 1, question: 'Invalid attempt' }, 409)
      await restart()
      await page.goto(site)
      // Direct runs have no archived Intake chat to restore the task after reload.
      await dot.and(page.locator('[data-node="' + third.id + ':3"]')).click()
      await message.fill('Check this before approving.')
      await page.reload()
      await expect(panel).toHaveAttribute('aria-label', checked.title)
      await expect(message).toHaveText('Check this before approving.')
      await expect(panel.getByRole('log')).toHaveCount(1)
      await message.fill('')
      await click('Minimize chat')
      await dot.and(page.locator('[data-node="' + third.id + ':1"]')).click()
      await expect(panel.locator('.wa-effort')).toHaveAccessibleName('Reasoning effort, Medium')
      await panel.locator('.wa-effort').click()
      await page.getByRole('slider', { name: 'Reasoning effort' }).press('End')
      await page.getByRole('slider', { name: 'Reasoning effort' }).press('Enter')
      const conversation = page.waitForResponse((r) => r.url().endsWith(resume) && r.request().method() === 'POST')
      await ask('Explain the note.')
      const responseToQuestion = await conversation
      assert.equal(responseToQuestion.status(), 202)
      const discussing = (await responseToQuestion.json()).runs[0]
      assert.equal(discussing.stage, 'review')
      assert.equal(discussing.turns.at(-1).role, 'coding')
      assert.equal(discussing.turns.at(-1).elapsedMs, null)
      await expect(panel).toContainText('The note contains the fixture.', { timeout: 9000 })
      const explained = await waitFor('review')
      for (const key of ['tree', 'patch', 'checks', 'summary', 'events', 'repairs'])
        assert.deepEqual(explained[key], checked[key])
      assert(explained.turns.at(-1).activity.some((e) => e.tool?.name === 'get_artifact'))
      const codingTurns = panel.locator('[data-stage="coding"]')
      await expect(codingTurns.first().locator('.sf-coding-files').getByRole('button', { name: 'Edited 2 files' })).toBeVisible()
      await expect(codingTurns.last().locator('.sf-coding-files')).toHaveCount(0)
      await expect(panel.getByRole('button', { name: 'Open Review' })).toBeVisible()
      await shot(page, 'coding-discussion')
      await shot(page.locator('.cp-window'), 'coding-question')
      assert.equal(explained.turns.length, checked.turns.length + 1)
      assert.equal(explained.turns.at(-1).threadId, checked.turns[1].threadId)
      await ask('Update the note.')
      await expect.poll(async () => (await call()).runs[0].stage).toBe('coding')
      await expect(panel.locator('.cp-question').last()).toHaveText('Update the note.')
      await expect(panel.locator('.wa-effort')).toBeDisabled()
      await ask('Keep the note short.')
      await expect(panel).toContainText('Updated the note.', { timeout: 9000 })
      const edited = await waitFor('review')
      await expect(panel.locator('.cp-question').last()).toHaveText('Keep the note short.')
      await expect(panel.getByText('Sent to the active Codex turn.')).toHaveCount(0)
      await expect(panel.locator('.sf-agent-turn > .cp-message + .cp-message')).toHaveCSS('margin-top', '6px')
      await page.setViewportSize({ width: 1470, height: 1080 })
      await shot(page, 'coding-resumed')
      await shot(page.locator('.cp-window'), 'review-progress')
      await page.setViewportSize(viewport)
      assert.equal(edited.turns.length, explained.turns.length + 3)
      assert(edited.turns.at(-3).activity.some((e) => e.tool?.name === 'handoff'))
      assert.equal(await panel.getByText('Update the note.', { exact: true }).count(), 1)
      assert.deepEqual(edited.turns.at(-3).changedFiles, { count: 1, paths: ['note.txt'] })
      await expect(codingTurns.last().locator('.sf-coding-files')).toContainText('note.txt')
      assert.notEqual(edited.tree, checked.tree)
      assert(edited.patch.includes('+updated'))
      assert.deepEqual(
        edited.turns.slice(-3).map((t) => t.threadId),
        checked.turns.slice(-3).map((t) => t.threadId),
      )
      assert(edited.turns.at(-3).activity.some((e) => e.commentary?.text === 'Updating the note.'))
      assert.equal(git('rev-parse', 'HEAD'), base)
      await click('Minimize chat')
      // The API can finish before the graph receives the review event and enables continuations.
      await expect(review.and(page.locator('[data-node^="' + third.id + ':"]'))).toBeVisible()
      await dot.and(page.locator('[data-node="' + third.id + ':2"]')).click()
      await expect(panel.locator('.cp-question').filter({ hasText: 'Keep the note short.' })).toHaveCount(1)
      await expect(panel.getByRole('button', { name: /^Show test output/ }).last()).toBeVisible()
      const askTesting = async (text) => {
        const accepted = page.waitForResponse(
          (r) => r.url().endsWith(resume) && r.request().method() === 'POST',
        )
        await ask(text)
        assert.equal((await accepted).status(), 202)
        const result = await waitFor('review')
        assert.equal(result.tree, edited.tree)
        assert.equal(result.patch, edited.patch)
        await expect(panel.locator('.cp-question').last()).toHaveText(text)
        return result
      }
      const laterTests = panel.locator('[data-stage="testing"] .ar-reply')
      const discussed = await askTesting('What ran?')
      await expect(panel).toContainText('I checked the patch.')
      await expect(laterTests.last().locator('.sf-test-results')).toHaveCount(0)
      assert.equal(discussed.turns.at(-1).threadId, edited.turns.at(-2).threadId)
      assert.equal(discussed.turns.at(-1).discussion, true)
      assert.equal(discussed.turns.length, edited.turns.length + 1)
      const retested = await askTesting('Check again.')
      assert.equal(retested.turns.length, discussed.turns.length + 2)
      assert.deepEqual(
        retested.turns.slice(-2).map((t) => t.threadId),
        edited.turns.slice(-2).map((t) => t.threadId),
      )
      assert(retested.turns.at(-2).activity.some((e) => e.tool?.name === 'handoff'))
      await expect(panel.getByRole('button', { name: /^Show test output/ })).toHaveCount(3)
      await expect(laterTests.last().locator('.ar-markdown').last()).toContainText('Runtime tests did not run.')
      await expect(laterTests.last().locator('.sf-test-results')).toContainText('Patch check passed')
      await shot(page, 'testing-rerun')
      await shot(page.locator('.cp-window'), 'rerun')
      await page.goto('about:blank')
      const savedThread = await readFile(join(tmp, checked.turns[1].threadId))
      await rm(join(tmp, checked.turns[1].threadId))
      await call('POST', resume, { attempt: 0, question: 'Reopen missing thread' }, 202)
      const unavailable = await waitFor('review')
      assert.match(unavailable.turns.at(-1).output, /could not reopen this thread/)
      assert.equal(unavailable.tree, edited.tree)
      assert.equal(unavailable.turns.at(-1).threadId, checked.turns[1].threadId)
      await writeFile(join(tmp, checked.turns[1].threadId), savedThread)
      await restart()
      // Even a finding quoting the real ticket cannot replace the requested edit.
      await writeFile(join(tmp, 'conflict'), '')
      await call('POST', resume, { role: 'testing', attempt: 0, question: 'Check again.' }, 202)
      await expect.poll(async () => (await call()).runs[0].stage, { timeout: 15000 }).toBe('failed')
      const paused = (await call()).runs[0]
      assert.equal(paused.repairPaused, true)
      assert.match(paused.error, /preserve your requested changes/)
      assert.equal(paused.patch, edited.patch)
      assert.equal(paused.tree, edited.tree)
      assert.equal(paused.summary, edited.summary)
      await call('POST', '/runs/' + third.id + '/approval', {}, 409)
      await page.goto(site)
      await dot.and(page.locator('[data-node="' + third.id + ':4"]')).click()
      await expect(panel).toContainText('Repair paused to preserve your requested changes.')
      await expect(panel.locator('.cp-question').filter({ hasText: 'Keep the note short.' })).toHaveCount(1)
      await ask('Which edit did you keep?')
      await expect(panel).toContainText('The updated note is still in the patch.')
      const clarified = (await call()).runs[0]
      assert.equal(clarified.stage, 'failed')
      assert.equal(clarified.tree, edited.tree)
      assert.equal(clarified.turns.at(-1).threadId, paused.turns.at(-1).threadId)
      assert.equal(clarified.turns.at(-1).discussion, true)
      const codingFollowup = page.waitForResponse(
        (r) => r.url().endsWith(resume) && r.request().method() === 'POST',
      )
      await ask('Use a shorter label.')
      assert.equal((await codingFollowup).status(), 202)
      await expect.poll(async () => (await call()).runs[0].stage, { timeout: 15000 }).toBe('review')
      const resolved = (await call()).runs[0]
      assert(!resolved.repairPaused && resolved.patch.includes('+short'))
      assert.deepEqual(resolved.turns.slice(-3).map((turn) => turn.role), ['coding', 'testing', 'review'])
      assert.equal(resolved.turns.at(-3).threadId, paused.turns.at(-1).threadId)
      await expect(panel).toContainText('Shortened the label.')
      await page.goto('about:blank')
      await call('POST', '/runs/' + third.id + '/discard', {})
      assert.equal((await call()).runs[0].patch, '')

      // One-shot direct run: only this Review requests help. Reopen the stored
      // board, not the transient App Server stream, for every recovery action.
      await writeFile(join(tmp, 'block-review'), '')
      const recovery = (await call('POST', '/runs', { ...input, check: 'patch' }, 202)).runs[0]
      const recoveryPath = '/runs/' + recovery.id
      const blocked = await waitFor('failed')
      assert.equal(blocked.id, recovery.id)
      assert.equal(blocked.stoppedAt, 'verifying')
      const feedback = 'Which label should replace fixture?'
      assert.equal(blocked.turns.at(-1).output, feedback)
      assert.equal(blocked.turns[blocked.reviewBlock].role, 'review')
      const attempt = blocked.turns.at(-1).attempt
      const recoveryUrl = site + '?run=' + blocked.id
      await call('POST', recoveryPath + '/approval', {}, 409)
      await call('POST', recoveryPath + '/continuation', { attempt: attempt + 1, question: 'Stale' }, 409)
      await restart()
      await page.goto(recoveryUrl)
      await expect(panel).toContainText('Awaiting input')
      await page.reload()
      await expect(panel).toContainText(feedback)
      await expect(diff).toContainText('+fixture')
      await expect(panel.getByRole('button', { name: 'Approve & create PR' })).toHaveCount(0)
      await page.setViewportSize({ width: 390, height: 844 })
      const backToCoding = panel.getByRole('button', { name: 'Answer in Coding' })
      await expect(backToCoding).toBeVisible()
      await shot(page, 'blocked-review-mobile')
      await backToCoding.press('Enter')
      await expect(panel.locator('.sf-question-context')).toContainText(feedback)
      await expect(panel.locator('.sf-question-context')).toBeInViewport()
      await shot(page.locator('.cp-window'), 'repair-question')
      await expect(panel).toHaveAttribute('aria-label', blocked.title)
      await expect(panel).toContainText(feedback)
      await expect(panel).toContainText('Added a test and a note.')
      await page.setViewportSize(viewport)
      const askRecovery = async (question) => {
        const accepted = page.waitForResponse(
          (r) => r.url().endsWith(recoveryPath + '/continuation') && r.request().method() === 'POST',
        )
        await ask(question)
        const response = await accepted
        assert.equal(response.status(), 202)
        assert.equal(response.request().postDataJSON().attempt, attempt)
        assert.equal(response.request().postDataJSON().role, 'coding')
      }
      for (const [question, reply] of [
        ['Why this label?', 'The fixture label is a placeholder.'],
        ['Set the label to fixture.', 'Already set to fixture.'],
        ['Use a provisional label.', 'Git found whitespace errors'],
      ]) {
        await askRecovery(question)
        await expect(panel).toContainText(reply, { timeout: 10000 })
        if (question === 'Use a provisional label.') {
          // A failed check hands the saved patch back to the original Review.
          await expect(panel.locator('.sf-review-finding')).toContainText(feedback)
          await expect(panel.locator('[data-stage="testing"]').last()).toContainText(reply)
          await expect(backToCoding).toBeVisible()
        } else {
          await expect(panel.locator('.sf-question-context')).toContainText(feedback)
          await expect(panel.locator('.sf-reply-target')).toContainText('Replying to Coding')
        }
        const stillBlocked = (await call()).runs[0]
        for (const key of ['id', 'stage', 'stoppedAt', 'reviewBlock', 'tree', 'patch', 'checks', 'summary'])
          assert.equal(stillBlocked[key], blocked[key])
        const codingTurn = stillBlocked.turns.filter((t) => t.role === 'coding').at(-1)
        assert.equal(codingTurn.threadId, blocked.turns[1].threadId)
        assert.equal(codingTurn.attempt, attempt)
        await call('POST', recoveryPath + '/approval', {}, 409)
      }
      await page.reload()
      await expect(panel.getByRole('button', { name: 'Show summary' })).toHaveCount(0)
      await expect(panel).toContainText(feedback)
      await expect(panel).toContainText('Awaiting input')
      await expect(backToCoding).toBeVisible()
      await backToCoding.click()
      await expect(panel).toContainText('The fixture label is a placeholder.')
      await askRecovery('Change the label to corrected.')
      await expect(review.and(page.locator('[data-node^="' + recovery.id + ':"]'))).toBeVisible({
        timeout: 15000,
      })
      const corrected = await waitFor('review')
      assert.equal(corrected.id, blocked.id)
      assert.deepEqual(corrected.repairs, blocked.repairs)
      assert.equal(corrected.reviewBlock, undefined)
      assert.notEqual(corrected.tree, blocked.tree)
      assert.match(corrected.patch, /\+corrected/)
      assert.deepEqual(corrected.turns.slice(0, blocked.turns.length), blocked.turns)
      assert.deepEqual(
        corrected.turns.slice(-3).map((t) => [t.role, t.attempt, t.threadId]),
        blocked.turns.slice(-3).map((t) => [t.role, t.attempt, t.threadId]),
      )
      const fresh = corrected.turns.at(-2)
      assert(fresh.activity.some((e) => e.tool?.name === 'git_diff_check' && e.tool.status === 'completed'))
      assert.match(fresh.output, /Git patch check passed[\s\S]+Checked the corrected label\./)
      assert.equal(corrected.turns.at(-1).output, 'Corrected label verified.')
      assert.equal(corrected.branch, 'span/' + corrected.id)
      assert.equal(git('rev-parse', corrected.branch), corrected.featureHead)
      assert.equal(git('rev-parse', corrected.branch + '^{tree}'), corrected.tree)
      assert.equal(corrected.commit, undefined)
      assert.equal(git('worktree', 'list', '--porcelain').split('worktree ').length, 2)
      await call('POST', recoveryPath + '/pull-requests', {
        github: corrected.github, baseBranch: corrected.baseBranch, head: corrected.featureHead, tree: corrected.tree,
      }, 422)
      await page.reload()
      await expect(panel).toContainText(feedback)
      await expect(panel).toContainText('Corrected label verified.')
      await expect(panel.locator('.sf-question-context')).toHaveCount(0)
      await expect(diff).toContainText('+corrected')
      await click('Approve & create PR')
      await shot(panel, 'branch-decision')
      await click('Approve locally')
      await expect.poll(async () => (await call()).runs[0].stage, { timeout: 15000 }).toBe('approved')
      const recovered = (await call()).runs[0]
      assert.equal(recovered.id, blocked.id)
      assert.equal(recovered.tree, corrected.tree)
      assert.equal(recovered.turns.at(-1).role, 'delivery')
      await expect(panel.getByRole('button', { name: 'Copy branch' })).toBeVisible()
      await shot(page.locator('.cp-window'), 'delivery-summary')
      await panel.getByRole('button', { name: /PR draft/ }).click()
      await expect(panel).toContainText(recovered.commit)
      await expect(panel).toContainText('Corrected label verified.')
      await expect(panel.getByRole('log')).toHaveCount(1)
      await expect(panel.locator('[data-stage="delivery"]')).toContainText('Release notes')
      await expect(panel.locator('.sf-review')).toHaveCount(0)
      await shot(panel, 'continuous-delivery')
      await page.goto('about:blank')

      // Skip delegates the unanswered decision to planning. Only approval can start coding.
      await call('POST', '/runs', { ...input, specKit: true }, 202)
      const delegated = await waitFor('specReview')
      await page.goto(site)
      await click('Chat history')
      await page.locator('[data-conversation="' + delegated.id + ':0"]').click()
      await expect(other).toBeVisible()
      await other.click()
      await custom.fill('Use 4')
      await composer.getByRole('button', { name: 'Skip', exact: true }).click()
      await expect(chat.getByText(revisedReply)).toHaveCount(1, { timeout: 9000 })
      await expect(chat.getByRole('button', { name: prepare })).toBeVisible()
      await expect(page.locator('.sf-confirm')).toHaveCount(0)
      await message.fill('Unsent change')
      await expect(page.getByRole('button', { name: prepare })).toBeDisabled()
      await message.fill('')
      const revised = (await call()).runs[0]
      assert.match(revised.specKit.revisions[1].documents.spec, /Test 2 because it follows the existing case/)
      assert.equal(revised.id, delegated.id)
      assert.equal(revised.stage, 'specReview')
      assert.equal(revised.specKit.revisions.length, 2)
      assert.match(revised.specKit.revisions[1].feedback, /Skipped/)
      assert.equal(revised.specKit.approved, null)
      assert.equal(revised.patch, '')
      await click(prepare)
      await expect(checklist).toContainText('T001 Extend example.test.mjs', { timeout: 15000 })
      await page.goto('about:blank')
      // Cancel before the first Testing visit and archive the one implementation thread.
      await rm(join(tmp, 'release-Coding'))
      await rm(join(tmp, 'Coding.started'))
      const delegatedPath = '/runs/' + delegated.id
      await waitFor('specReview')
      await call('POST', delegatedPath + '/specification', { action: 'approve', revision: 3 }, 202)
      await expect.poll(async () => !!(await started('Coding'))).toBe(true)
      const pendingCoding = (await call()).runs[0]
      assert.equal(pendingCoding.stage, 'coding')
      assert.equal(pendingCoding.turns.at(-1).elapsedMs, null)
      assert.equal(pendingCoding.checks, '')
      await call('POST', delegatedPath + '/cancellation', {}, 202)
      const cancelled = await waitFor('cancelled')
      assert.equal(cancelled.turns.at(-1).output, 'Cancelled')
      assert(cancelled.turns.every((turn) => turn.elapsedMs != null))
      assert.equal(cancelled.turns.filter((t) => t.role === 'testing').length, 0)
      const cancelledIds = workerIds(cancelled)
      assert.deepEqual(await archivedWorkers(cancelledIds), [])
      await call('POST', delegatedPath + '/discard', {})
      await expect.poll(() => archivedWorkers(cancelledIds), { timeout: 6000 }).toEqual(cancelledIds)
      await page.setViewportSize({ width: 1360, height: 870 })
      await page.goto(site)
      // The agent resumes the original thread. Start a separate discussion explicitly.
      await page.locator('.sf-canvas').getByRole('button', { name: 'New task', exact: true }).click()
      await expect(chat.getByRole('group', { name: 'Span Agent' })).toBeVisible()
      await expect(chat.getByRole('log')).toHaveCount(0)
      await ask('Draft a new test spec')
      const ready = page.getByRole('radio', { name: /Use 2/ })
      await expect(ready).toHaveCount(1, { timeout: 9000 })
      const planning = await waitFor('specReview')
      assert.notEqual(planning.triageChat, pending.triageChat)
      await ask('Use 2')
      await expect(page.getByRole('button', { name: prepare })).toBeVisible({ timeout: 12000 })
      assert.equal((await waitFor('specReview')).specKit.revisions.length, 2)
      const revision = await expandFactoryActivity(chat, revisedReply)
      await revision.getByRole('button', { name: 'Checked Factory progress' }).click()
      const progress = revision.getByRole('region', { name: 'Session status' })
      await expect(progress).toContainText('Draft v1 · Open design questions')
      await expect(progress).not.toContainText('Which value should we test?')
      await revision.getByRole('button', { name: 'Updated the design discussion' }).click()
      const revisionDetails = revision.getByRole('region', { name: 'Specification revision' })
      await expect(revisionDetails).not.toContainText('plan.md')
      await expect(revisionDetails).toContainText('demo/widget')
      await expect(revision.locator('.ar-tool-name')).toHaveCount(0)
      await revision.getByRole('button', { name: 'Agent activity', exact: true }).click()
      await ask('Prepare a checklist')
      await expect(resultCard(chat, taskReply)).toContainText('Use node --test', { timeout: 15000 })
      await expect(page.locator('.cp-window')).not.toContainText('Requested planning.')
      git(
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@localhost',
        '-c',
        'commit.gpgSign=false',
        'commit',
        '--allow-empty',
        '-qm',
        'Advance',
      )
      await ask('Start coding')
      const startPrompt = chat.getByRole('group', { name: 'Confirm factory action' })
      await expect(startPrompt).toContainText('Start Coding and Testing?')
      await expect(startPrompt).toContainText('demo/widget')
      await expect(
        chat.locator('.cp-composer-prompt').getByRole('group', { name: 'Confirm factory action' }),
      ).toHaveCount(1)
      await expect(chat.getByRole('log').getByRole('group', { name: 'Confirm factory action' })).toHaveCount(0)
      await expect(startPrompt.getByRole('button', { name: 'Keep discussing' })).toBeInViewport()
      await expect(startPrompt.getByRole('button', { name: 'Approve & start' })).toBeInViewport()
      const previewTasks = startPrompt.getByRole('region', { name: 'Task review' })
      await expect(previewTasks).toHaveCount(0)
      await shot(chat, 'approval-prompt')
      await startPrompt.getByRole('button', { name: '1 task' }).click()
      await expect(previewTasks).toContainText('T001 Extend example.test.mjs')
      await startPrompt.getByRole('button', { name: 'Design v2', exact: true }).click()
      await expect(previewTasks).toHaveCount(0)
      await expect(startPrompt.locator('.sf-evidence')).toContainText('FR-001')
      await click('Approve & start')
      await expect(page.locator('.cp-window')).toContainText('Requested preparing.')
      const approval = await expandFactoryActivity(chat, 'Requested preparing.')
      await approval.getByRole('button', { name: 'Started Coding and Testing' }).click()
      const codingDetails = approval.getByRole('region', { name: 'Coding and Testing' })
      await expect(codingDetails).toContainText('Approved draft v2')
      await expect(codingDetails).toContainText('Git + node --test')
      await expect(codingDetails.getByRole('button')).toHaveCount(0)
      const stale = await waitFor('failed')
      assert.match(stale.error, /HEAD changed/)
      assert.equal(stale.patch, '')
      await call('POST', '/runs/' + planning.id + '/discard', {})
      assert.equal((await call()).runs[0].specKit, undefined)
      await page.goto(site.replace('#/factory', '#/integrations?view=repositories'))
      await page.getByRole('button', { name: 'Remove ' + path, exact: true }).click()
      await expect(page.locator('.ic-checkout').filter({ hasText: path })).toHaveCount(0)
      await expect(page.locator('.ic-repositories [role=alert]')).toHaveCount(0)
      assert.deepEqual(
        git('branch', '--list', 'span/*').split(/\s+/).sort(),
        [approved.branch, recovered.branch].sort(),
      )
      assert.deepEqual((await call('GET', '/repositories/graph')).repositories, [])

      // Simulate an archived triage from before Span saved native Codex threads.
      const legacy = {
        ...approved,
        triageChat: undefined,
        id: crypto.randomUUID(),
        turns: [],
        repairs: [],
        stage: 'review',
        branch: '',
        commit: undefined,
        featureHead: undefined,
        baseBranch: undefined,
        deliveredAt: undefined,
      }
      const next = (await call()).version + 1
      await query(
        'INSERT INTO ' + database + '_ic.sync_log FORMAT JSONEachRow',
        JSON.stringify({
          stream: 'factory/local-v1',
          key: '',
          version: next,
          payload: JSON.stringify([next, { repositories: [], runs: [legacy] }]),
        }),
      )
      const intakeUrl = site + '?run=' + legacy.id + '&view=spec'
      await page.goto(intakeUrl)
      await expect(panel).toHaveAttribute('aria-label', legacy.title)
      await expect(message).toBeEditable()
      await click('Close details')
      await ask('What did we agree on?')
      await expect(panel).toContainText('We agreed to test a second value.', { timeout: 12000 })
      await page.goto('about:blank')
      await restart()
      await page.goto(intakeUrl)
      await click('Close details')
      await expect(message).toBeEditable()
      await ask('Which value?')
      await expect(panel).toContainText('The agreed value was 2.', { timeout: 12000 })
      await expect(panel).toContainText('We agreed to test a second value.')
      await shot(page, 'triage-discussion')
      const unchanged = await call()
      assert.equal(unchanged.version, next)
      assert.equal(unchanged.runs[0].stage, 'review')
      assert.equal(unchanged.runs[0].patch, legacy.patch)
      assert.equal(unchanged.runLimit, 4)
      assert.deepEqual(unchanged.queue, [])
      await page.goto('about:blank')

      // Fill history with protected reviews. A waiting request must survive a
      // restart without a stream and start only after one review is discarded.
      const reviews = Array.from({ length: 12 }, () => ({ ...legacy, id: crypto.randomUUID() }))
      const full = { repositories: [path], runs: reviews, runLimit: 1 }
      await query(
        'INSERT INTO ' + database + '_ic.sync_log FORMAT JSONEachRow',
        JSON.stringify({
          stream: 'factory/local-v1',
          key: '',
          version: next + 1,
          payload: JSON.stringify([next + 1, full]),
        }),
      )
      await call()
      const queued = await call('POST', '/runs', { ...input, specKit: true, intake: 'Keep filters' }, 202)
      assert.equal(queued.queue.length, 1)
      assert.equal(queued.runs.length, 12)
      const waitingId = queued.queue[0].id
      await call('GET', '/runs/' + waitingId + '/events', undefined, 404)
      await call('POST', '/runs', input, 409)
      await call('DELETE', '/queue/' + waitingId, {}, 412, '"0"')
      assert.deepEqual((await call('DELETE', '/queue/' + waitingId, {})).queue, [])
      const queuedDirect = await call('POST', '/runs', { ...input, check: 'patch' }, 202)
      await restart()
      assert.deepEqual((await call()).queue, queuedDirect.queue)
      const promoted = await call('POST', '/runs/' + reviews[0].id + '/discard', {})
      assert.deepEqual(promoted.queue, [])
      assert.equal(promoted.runs.length, 12)
      assert.equal(promoted.runs[0].id, queuedDirect.queue[0].id)
      assert.equal(promoted.runs[0].stage, 'preparing')
      await call('POST', '/runs/' + promoted.runs[0].id + '/cancellation', {}, 202)
      await waitFor('cancelled')
      assert.deepEqual(errors, [])
    } catch (e) {
      console.log((await browser.contexts()[0].pages()[0].locator('body').innerText()).slice(-1200))
      throw e
    } finally {
      try {
        if (recordedPage?.video()) {
          await recordedPage.context().close()
          await copyFile(await recordedPage.video().path(), process.env.SPAN_QA_VIDEO)
        }
      } finally {
        await browser.close()
        await server.close()
      }
    }
  })
  const report = { simulated: true, scenarios: evaluations }
  console.log('Simulated prompt evaluations, including synthetic token counts', JSON.stringify(report))
  if (process.env.SPAN_QA_DIR)
    await writeFile(
      join(process.env.SPAN_QA_DIR, 'factory-evaluations.json'),
      JSON.stringify(report, null, 2),
    )
  for (const result of evaluations) assert.deepEqual(result.failed, [], result.name)
  for (const [key, v] of times) {
    v.sort((a, b) => a - b)
    console.log(
      key,
      v.length,
      ...[0.5, 0.95, 1].map((q) => v[Math.ceil(q * v.length) - 1].toFixed(2)),
      v.filter((n) => n >= 200).length,
    )
  }
  assert.ok([...times.values()].flat().every((t) => t >= 0 && t < 200))
  if (process.env.SPAN_QA_INTAKE_AGREEMENT === '1') {
    assert.equal(times.get('POST /answers first byte').length, 6)
    assert.equal(times.has('POST /tool-decisions'), false)
  } else {
    assert.ok(times.get('POST /runs/{id}/specification').length >= 2)
    // Only the declined clone and the explicit request to start both agents need a tool decision.
    assert.equal(times.get('POST /tool-decisions').length, 2)
    assert.ok(times.get('POST /answers first byte').length >= 6)
    assert.ok(times.get('POST /runs/{id}/answers first byte').length >= 1)
    assert.equal(times.get('POST /runs/{id}/steering').length, 1)
    assert.ok(times.get('POST /runs/{id}/continuation').length >= 2)
  }
} finally {
  process.env.PATH = original
  await rm(tmp, { recursive: true, force: true })
}

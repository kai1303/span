#!/usr/bin/env node
// App Server protocol fixture. The Rust test copies this to a private PATH.
const assert = require('node:assert/strict')
const { createInterface } = require('node:readline')
const send = (v) => console.log(JSON.stringify(v))
const fs = require('node:fs')
const path = require('node:path')
let stage, thread, id, total, root, scenario, continuous
const write = (name, text) => fs.writeFileSync(path.join(root, name), text)
const invoke = (n, tool, args) =>
  send({ id: n, method: 'item/tool/call', params: { threadId: thread, turnId: id, tool, arguments: args } })
function checks(n) {
  invoke(n, 'run_checks', { summary: 'Changed hello' })
}
const astra = 'gpt-6.3-astra'
function finish() {
  const params = { threadId: thread, turnId: id }
  const text = stage === 'Coding' ? 'Implemented' : '{"verdict":"pass","report":"Verified"}'
  send({
    method: 'thread/tokenUsage/updated',
    params: { ...params, tokenUsage: { total: { totalTokens: total } } },
  })
  send({
    method: 'item/completed',
    params: { ...params, item: { id: 'answer', type: 'agentMessage', text } },
  })
  send({ method: 'turn/completed', params: { ...params, turn: { id, status: 'completed' } } })
}
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id: request, method, params: p, result } = JSON.parse(line)
  if (request == null) return
  const reply = (result) => send({ id: request, result })
  if (!method && scenario) {
    if (request === 95) {
      assert(!result.success)
      return checks(96)
    }
    assert(result.success)
    if (request === 98) return finish()
    const feedback = JSON.parse(result.contentItems[0].text)
    if (request === 96 && scenario === 'native') {
      assert.equal(feedback.status, 'incomplete')
      const file = 'specs/001-span/tasks.md'
      const tasks = fs.readFileSync(path.join(root, file), 'utf8')
      write(file, tasks.replace('[ ] T001', '[X] T001'))
      return checks(97)
    }
    if (request === 96 && scenario === 'repair') {
      assert.equal(feedback.status, 'failed')
      assert(feedback.diagnostic)
      write('hello', 'fixed\n')
      return checks(97)
    }
    assert.equal(feedback.status, 'passed')
    if (scenario === 'late') write('hello', 'untested\n')
    if (scenario === 'browser') {
      assert(feedback.browserRequired)
      return invoke(98, 'run_playwright', {
        entry: 'index.html',
        steps: [
          { action: 'click', selector: 'button', value: '' },
          { action: 'expect_text', selector: 'button', value: 'Done' },
        ],
      })
    }
    return finish()
  }
  if (!method) {
    assert.equal(result.success, stage === 'Testing')
    return finish()
  }
  if (method === 'account/read') return reply({ account: { type: 'chatgpt' } })
  if (method === 'model/list')
    return reply({
      data: ['reviewer', astra, 'builder', 'tester'].map((model) => ({
        model,
        isDefault: model === 'reviewer',
        defaultReasoningEffort: 'high',
        supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'medium' }],
      })),
    })
  if (method === 'skills/list') {
    const skill = path.join(p.cwds[0], '.agents/skills/speckit-implement/SKILL.md')
    const skills = fs.existsSync(skill)
      ? [{ path: skill, name: 'speckit-implement', enabled: true, scope: 'repo' }]
      : []
    return reply({ data: [{ skills }] })
  }
  if (method === 'mcpServerStatus/list') return reply({ data: [] })
  if (method === 'thread/start' || method === 'thread/resume') {
    stage = /You are the (\w+) agent/.exec(p.baseInstructions)[1]
    root = p.cwd
    continuous = p.dynamicTools?.some((t) => t.name === 'run_checks')
    if (continuous) {
      assert.equal(stage, 'Coding')
      assert(p.baseInstructions.includes('MUST call run_checks'))
      assert(!p.baseInstructions.includes('Never call run_playwright here'))
    }
    thread =
      stage === 'Review' ? 'separate-review' : p.model === 'tester' ? 'testing-only' : 'shared-implementation'
    if (p.model !== 'builder' && p.model !== 'tester')
      assert.equal(p.model, stage === 'Review' ? 'reviewer' : astra)
    if (method === 'thread/resume') {
      assert.equal(p.threadId, thread)
      assert.equal(p.dynamicTools, undefined)
    } else {
      if (stage === 'Testing') assert.equal(p.model, 'tester')
      if (stage === 'Review' || continuous)
        assert.equal(
          p.dynamicTools.some((t) => t.name === 'run_playwright'),
          stage === 'Coding',
        )
      assert.equal(p.ephemeral, false)
    }
    const writable = stage === 'Coding'
    if (writable) assert.equal(p.permissions, 'workspace-chat')
    else assert.equal(p.sandbox, 'read-only')
    return reply({
      thread: { id: thread },
      cwd: p.cwd,
      approvalPolicy: 'never',
      modelProvider: 'openai',
      activePermissionProfile: { id: p.permissions, extends: null },
      runtimeWorkspaceRoots: p.runtimeWorkspaceRoots,
      sandbox: {
        type: writable ? 'workspaceWrite' : 'readOnly',
        writableRoots: [],
        excludeTmpdirEnvVar: true,
        excludeSlashTmp: true,
        networkAccess: false,
      },
    })
  }
  if (method === 'thread/name/set') {
    assert(
      stage === 'Review'
        ? /Review( · Repair 1)?$/.test(p.name)
        : /(Coding|Testing|Implementation)$/.test(p.name),
    )
    return reply({})
  }
  if (method === 'turn/start') {
    const task = JSON.parse(p.input[0].text.replace(/^\$speckit-implement\n/, ''))
    const step = task.step
    assert.equal(p.effort, task.scenario === 'medium' ? 'medium' : 'high')
    assert.equal(p.threadId, thread)
    if (task.split) {
      assert.equal(p.model, stage === 'Testing' ? 'tester' : astra)
      id = 'split'
      total = 20
      reply({ turn: { id } })
      return finish()
    }
    assert.equal(
      p.model,
      stage === 'Review' ? 'reviewer' : ['alternate', 'medium'].includes(task.scenario) ? 'builder' : astra,
    )
    if (continuous) {
      assert(!id)
      scenario = task.scenario
      id = 'one-turn'
      total = 300
      reply({ turn: { id } })
      write('hello', scenario === 'repair' ? 'broken\n' : 'fixed\n')
      write(
        'hello.test.mjs',
        "import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';test('content',()=>assert.equal(fs.readFileSync('hello','utf8').trim(),'fixed'))\n",
      )
      if (scenario === 'skip') return finish()
      if (scenario === 'browser' || scenario === 'missing')
        write(
          'index.html',
          '<html><body><button onclick="this.innerText=\'Done\'">Start</button></body></html>',
        )
      return invoke(95, 'run_playwright', {
        entry: 'index.html',
        steps: [{ action: 'click', selector: 'button', value: '' }],
      })
    }
    if (stage === 'Review' && step == null) {
      assert(!p.input[0].text.includes('untested'))
      id = 'review'
      total = 25
      reply({ turn: { id } })
      return finish()
    }
    assert.equal(stage, ['Coding', 'Testing', 'Coding', 'Testing', 'Review'][step])
    id = 'step-' + step
    total = stage === 'Review' ? 25 : 100 * (step + 1)
    reply({ turn: { id } })
    if (stage === 'Review') return finish()
    // The persistent catalog includes list_files. Coding must decline it.
    return send({
      id: 91,
      method: 'item/tool/call',
      params: { threadId: thread, turnId: id, tool: 'list_files', arguments: { path: '.' } },
    })
  }
  reply({})
})

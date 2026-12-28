import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'

import { MailService } from '../lib/service.js'
import { createHandler } from '../lib/http.js'
import { AI_PROMPT_VERSION } from '../lib/util.js'
import { parseJsonObject, detectLocalVerification, validateSearchFilters } from '../lib/ai.js'

async function freshService(t) {
  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-my-email-test-'))
  const service = new MailService({}, { dataDir })
  t.after(() => {
    try { service.stop() } catch { /* ignore */ }
    rmSync(dataDir, { recursive: true, force: true })
  })
  const account = await service.addDemoAccount()
  return { service, account }
}

test('demo seed: accounts, threads, AI labels and counts are consistent', async t => {
  const { service, account } = await freshService(t)
  assert.equal(account.isDemo, true)
  assert.equal(account.email, 'demo@myemail.local')
  const bootstrap = await service.getBootstrap()
  assert.equal(bootstrap.accounts.length, 1)
  assert.equal(bootstrap.selectedAccountId, 'acc_demo')
  assert.equal(bootstrap.labels.length, 3)
  assert.deepEqual(bootstrap.labels.map(label => label.name).sort(), ['个人', '工作', '财务'])
  assert.ok(bootstrap.counts.inbox >= 5)
  assert.ok(bootstrap.counts.focus >= 3)
  assert.ok(bootstrap.counts.needsReply >= 2)
  assert.equal(bootstrap.ai.available, false)
  assert.equal(bootstrap.ai.route, null)
  const detail = service.getThreadDetail('thr_demo_budget')
  assert.equal(detail.thread.aiBucket, 'action')
  assert.equal(detail.thread.effectiveNeedsReply, true)
  assert.ok(detail.thread.labels.some(label => label.name === '工作'))
  assert.ok(detail.messages.length >= 2)
  assert.ok(detail.messages[0].bodyHtml.includes('<'))
  assert.ok(detail.messages[0].bodyHtml.includes('引用') || detail.messages[0].bodyText.includes('王敏'))
})

test('markThreadRead: unread count changes once and content hash remains valid', async t => {
  const { service } = await freshService(t)
  const before = await service.getBootstrap({ accountId: 'acc_demo' })
  const target = before.threads.find(thread => thread.unreadCount > 0)
  assert.ok(target, 'expected at least one unread thread in default view')
  const first = service.markThreadRead(target.id)
  assert.equal(first.changed, true)
  assert.equal(first.thread.unreadCount, 0)
  const second = service.markThreadRead(target.id)
  assert.equal(second.changed, false)
  const after = await service.getBootstrap({ accountId: 'acc_demo' })
  assert.equal(after.counts.inboxUnread, before.counts.inboxUnread - 1)
  assert.equal(after.threads.find(thread => thread.id === target.id).aiStatus, target.aiStatus)
})

test('organize + undo: archive and restore inbox/archive counts with a real batch', async t => {
  const { service } = await freshService(t)
  const before = await service.getBootstrap({ accountId: 'acc_demo' })
  const inbox = service.listThreads({ accountId: 'acc_demo', view: 'inbox', limit: 20 })
  const target = inbox.threads[0]
  const result = await service.organizeThreads({ threadIds: [target.id], action: 'archive', actor: 'user' })
  assert.match(result.batchId, /^undo_/)
  assert.equal(result.changed, 1)
  const archived = await service.getBootstrap({ accountId: 'acc_demo' })
  assert.equal(archived.counts.inbox, before.counts.inbox - 1)
  assert.equal(archived.counts.archive, before.counts.archive + 1)
  assert.equal(service.getThreadDetail(target.id).thread.folder, 'archive')
  const restored = await service.undoBatch({ batchId: result.batchId, actor: 'user' })
  assert.equal(restored.restored, 1)
  assert.deepEqual(restored.warnings, [])
  const after = await service.getBootstrap({ accountId: 'acc_demo' })
  assert.equal(after.counts.inbox, before.counts.inbox)
  assert.equal(after.counts.archive, before.counts.archive)
  assert.equal(service.getThreadDetail(target.id).thread.folder, 'inbox')
  await assert.rejects(service.undoBatch({ batchId: result.batchId, actor: 'user' }), /已经撤销/)
  await assert.rejects(service.organizeThreads({ threadIds: [target.id], action: 'nuke' }), /不支持/)
})

test('star, read and focus lifecycle actions support undo and reject empty selections', async t => {
  const { service } = await freshService(t)
  await assert.rejects(service.organizeThreads({ threadIds: [], action: 'star' }), /至少一个/)
  const starred = await service.organizeThreads({ threadIds: ['thr_demo_review'], action: 'star' })
  assert.match(starred.batchId, /^undo_/)
  assert.equal(service.getThreadDetail('thr_demo_review').thread.starred, true)
  await service.undoBatch({ batchId: starred.batchId })
  assert.equal(service.getThreadDetail('thr_demo_review').thread.starred, false)
  const focus = service.setFocusDone('thr_demo_review', true)
  assert.equal(focus.thread.focusDone, true)
  const focused = service.getThreadDetail('thr_demo_review').thread
  assert.equal(focused.focusDone, true)
})

test('drafts: reply compose is deduplicated, new drafts validate fields and demo send is blocked', async t => {
  const { service } = await freshService(t)
  const reply = service.composeForThread('thr_demo_budget', 'reply')
  assert.equal(reply.draft.kind, 'reply')
  assert.match(reply.draft.subject, /^Re:/)
  assert.ok(reply.draft.to.some(contact => contact.email === 'wangmin@northstar.example'))
  const reused = service.composeForThread('thr_demo_budget', 'reply')
  assert.equal(reused.reused, true)
  assert.equal(reused.draft.id, reply.draft.id)
  const updated = service.updateDraft(reply.draft.id, { bodyText: '可以，42 万今天确认。' })
  assert.equal(updated.bodyText, '可以，42 万今天确认。')
  await assert.rejects(service.sendDraft(reply.draft.id), /演示邮箱仅用于体验/)
  const draft = service.createDraft({ accountId: 'acc_demo', to: ['new@example.com'], subject: '周报', bodyText: '本周进展' })
  assert.equal(draft.kind, 'new')
  assert.equal(draft.to[0].email, 'new@example.com')
  const longSubject = service.updateDraft(draft.id, { subject: 'x'.repeat(1000) })
  assert.ok(longSubject.subject.length < 1000, 'subject is truncated instead of stored unbounded')
  assert.throws(() => service.updateDraft(draft.id, { bodyText: 'x'.repeat(300000) }), /正文过长/)
  const deleted = service.deleteDraft(draft.id)
  assert.equal(deleted.deleted, true)
  assert.throws(() => service.getDraft(draft.id), /不存在/)
})

test('labels and search: create label, color update, local keyword fallback', async t => {
  const { service } = await freshService(t)
  const created = service.createLabel({ accountId: 'acc_demo', name: '待报销', color: '#D6922D' })
  assert.equal(created.label.name, '待报销')
  assert.equal(created.label.color, '#D6922D')
  const again = service.createLabel({ accountId: 'acc_demo', name: '待报销' })
  assert.equal(again.labels.filter(label => label.name === '待报销').length, 1)
  assert.throws(() => service.createLabel({ accountId: 'acc_demo', name: '   ' }), /请输入标签名称/)
  const result = await service.searchWithAi({ accountId: 'acc_demo', query: '预算' })
  assert.equal(result.usedAi, false)
  assert.match(result.warning, /未配置 AI 模型/)
  assert.ok(result.threads.some(thread => thread.id === 'thr_demo_budget'))
  assert.equal(result.filters.q, '预算')
})

test('settings: validation, persistence and AI auto-analyze pending count', async t => {
  const { service } = await freshService(t)
  assert.equal(service.getSettings().aiAutoAnalyze, false)
  const updated = service.updateSettings({ aiAutoAnalyze: true, syncWindowDays: 30, autoSyncMinutes: 15 })
  assert.equal(updated.aiAutoAnalyze, true)
  assert.equal(updated.syncWindowDays, 30)
  assert.equal(updated.autoSyncMinutes, 15)
  assert.throws(() => service.updateSettings({ nope: 1 }), /未知的设置项/)
  assert.throws(() => service.updateSettings({ aiAutoAnalyze: 'yes' }), /布尔值/)
  assert.equal(service.getSettings().aiAutoAnalyze, true)
  const state = await service.getAiState({ accountId: 'acc_demo' })
  assert.equal(state.available, false)
  assert.equal(typeof state.pending, 'number')
  assert.ok(state.pending >= 0)
  const bootstrap = await service.getBootstrap({ accountId: 'acc_demo' })
  assert.equal(bootstrap.initialView, 'focus')
})

test('HTTP API: bootstrap, thread detail, organize/undo and error envelopes', async t => {
  const { service } = await freshService(t)
  const { handler, apiPrefix } = createHandler(service)
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}${apiPrefix}`

  const bootstrapRes = await fetch(`${base}/bootstrap`)
  assert.equal(bootstrapRes.status, 200)
  const bootstrap = await bootstrapRes.json()
  assert.equal(bootstrap.accounts.length, 1)
  assert.ok(Array.isArray(bootstrap.threads))

  const detail = await (await fetch(`${base}/threads/thr_demo_budget`)).json()
  assert.equal(detail.thread.id, 'thr_demo_budget')
  assert.ok(Array.isArray(detail.messages))

  const organized = await (await fetch(`${base}/organize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ threadIds: ['thr_demo_budget'], action: 'trash' }),
  })).json()
  assert.equal(organized.ok, true)
  assert.match(organized.batchId, /^undo_/)
  const undone = await (await fetch(`${base}/undo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ batchId: organized.batchId }),
  })).json()
  assert.equal(undone.restored, 1)

  const missing = await fetch(`${base}/threads/thr_does_not_exist`)
  assert.equal(missing.status, 404)
  const envelope = await missing.json()
  assert.equal(envelope.ok, false)
  assert.equal(envelope.code, 'not_found')
  assert.match(envelope.message, /不存在/)
})

test('AI helpers: JSON fence parsing, local verification override and filter fallback', () => {
  assert.deepEqual(parseJsonObject('前缀 ```json\n{"a":1}\n``` 后缀'), { a: 1 })
  assert.equal(parseJsonObject('not json'), null)
  const messages = [{
    id: 'm1',
    direction: 'in',
    subject: '【GitHub】Your verification code',
    bodyText: 'Your one-time code is 482913. It expires in 10 minutes.',
  }]
  const local = detectLocalVerification(messages, 'zh')
  assert.equal(local.bucket, 'informational')
  assert.equal(local.needsReply, false)
  assert.match(local.oneLine, /验证码/)
  assert.equal(detectLocalVerification([{ ...messages[0], direction: 'out' }], 'zh'), null)
  const filters = validateSearchFilters({ unread: true, folderScope: 'inbox' }, '王敏 未读')
  assert.equal(filters.unread, true)
  assert.equal(filters.folderScope, 'inbox')
  assert.equal(filters.q, '')
  const fallback = validateSearchFilters({}, '预算')
  assert.equal(fallback.q, '预算')
  assert.equal(fallback.folderScope, 'all')
  assert.equal(AI_PROMPT_VERSION.length > 0, true)
})

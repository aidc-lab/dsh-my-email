import path from 'node:path'
import os from 'node:os'
import { mkdirSync } from 'node:fs'
import { MailStore } from './store.js'
import {
  syncImap,
  verifyImap,
  remoteSetFlags,
  remoteMove,
  remoteMoveByMessageIds,
  localFolderToRemote,
} from './imap.js'
import { verifySmtp, sendSmtp, appendToSent, buildRawMessage, messageIdFor } from './smtp.js'
import {
  getAiCatalog,
  pickAiRoute,
  streamAi,
  detectLocalVerification,
  analyzeThreadWithAi,
  buildDraftPrompt,
  parseDraftOutput,
  interpretSearchWithAi,
} from './ai.js'
import { buildDemoSeed } from './demo.js'
import {
  AI_PROMPT_VERSION,
  CREDENTIAL_PREFIX,
  CodedError,
  colorForIndex,
  displaySubject,
  isEmail,
  newId,
  normalizeEmailForReply,
  nowMs,
  parseContactsInput,
  sanitiseEmailHtml,
  textToHtml,
  truncate,
} from './util.js'

const UNDO_TTL_MS = 24 * 60 * 60 * 1000
const MAX_ORGANIZE_THREADS = 20
const MAX_BODY = 50000
const MAX_SUBJECT = 300
const MAX_INSTRUCTION = 2000
const MAX_THREADS = 100

const DEFAULT_SETTINGS = Object.freeze({
  aiAutoAnalyze: false,
  aiProvider: '',
  aiModel: '',
  syncWindowDays: 90,
  autoSyncMinutes: 15,
})

const PROVIDER_PRESETS = Object.freeze({
  qq: { imapHost: 'imap.qq.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.qq.com', smtpPort: 465, smtpSecure: true },
  '163': { imapHost: 'imap.163.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.163.com', smtpPort: 465, smtpSecure: true },
  '126': { imapHost: 'imap.126.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.126.com', smtpPort: 465, smtpSecure: true },
  gmail: { imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true },
  outlook: { imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false },
  icloud: { imapHost: 'imap.mail.me.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.mail.me.com', smtpPort: 587, smtpSecure: false },
  exmail: { imapHost: 'imap.exmail.qq.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.exmail.qq.com', smtpPort: 465, smtpSecure: true },
  custom: { imapHost: '', imapPort: 993, imapSecure: true, smtpHost: '', smtpPort: 465, smtpSecure: true },
})

const VIEWS = new Set(['inbox', 'focus', 'needs_reply', 'starred', 'sent', 'drafts', 'archive', 'trash', 'spam', 'search'])
const FOLDER_SCOPES = new Set(['all', 'inbox', 'archive', 'sent', 'starred'])
const DRAFT_KINDS = new Set(['new', 'reply', 'reply_all', 'forward'])
const ORGANIZE_ACTIONS = new Set([
  'archive', 'unarchive', 'trash', 'restore', 'star', 'unstar',
  'mark_read', 'mark_unread', 'label', 'unlabel', 'focus_done', 'focus_undo',
])
const TONES = new Set(['professional', 'friendly', 'concise', 'formal'])
const BUCKETS = new Set(['action', 'informational', 'low_priority', 'unclear'])

function zeroCounts() {
  return { inbox: 0, inboxUnread: 0, focus: 0, needsReply: 0, starred: 0, sent: 0, drafts: 0, archive: 0, trash: 0 }
}

function normalizeContacts(value) {
  return (Array.isArray(value) ? value : [])
    .filter(item => item && typeof item === 'object' && typeof item.email === 'string')
    .map(item => ({ name: String(item.name || ''), email: item.email.toLowerCase() }))
    .filter(item => isEmail(item.email))
}

function dateLabel(ms) {
  const date = new Date(ms)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function credentialKeyFor(accountId) {
  return `${CREDENTIAL_PREFIX}${String(accountId).replace(/_/g, '-').toLowerCase()}`
}

export class MailService {
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.config = config || {}
    this.dataDir = this.config.dataDir
      || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'data', 'dsh-my-email')
    mkdirSync(this.dataDir, { recursive: true })
    this.store = new MailStore(path.join(this.dataDir, 'mail.db'))
    this._syncing = new Map()
    this._aiLocks = new Map()
    this._pendingRuns = new Map()
    this._catalogCache = null
    this._autoTimer = null
    this._autoKick = null
  }

  start() {
    this._autoTimer = setInterval(() => { void this._tick() }, 60_000)
    this._autoTimer.unref?.()
    this._autoKick = setTimeout(() => { void this._tick() }, 10_000)
    this._autoKick.unref?.()
  }

  stop() {
    if (this._autoTimer) clearInterval(this._autoTimer)
    if (this._autoKick) clearTimeout(this._autoKick)
    this._autoTimer = null
    this._autoKick = null
    try { this.store.close() } catch { /* ignore */ }
  }

  _log(level, message) {
    try {
      const logger = this.ctx?.logger
      if (logger && typeof logger[level] === 'function') logger[level](`[dsh-my-email] ${message}`)
    } catch { /* logging must never break mail */ }
  }

  // ------------------------------------------------------------------ settings

  getSettings() {
    const raw = this.store.getSetting('settings', {})
    const settings = { ...DEFAULT_SETTINGS }
    if (raw && typeof raw === 'object') {
      if (typeof raw.aiAutoAnalyze === 'boolean') settings.aiAutoAnalyze = raw.aiAutoAnalyze
      if (typeof raw.aiProvider === 'string') settings.aiProvider = raw.aiProvider.slice(0, 120)
      if (typeof raw.aiModel === 'string') settings.aiModel = raw.aiModel.slice(0, 160)
      if (Number.isFinite(Number(raw.syncWindowDays))) settings.syncWindowDays = Math.min(3650, Math.max(0, Math.trunc(Number(raw.syncWindowDays))))
      if (Number.isFinite(Number(raw.autoSyncMinutes))) settings.autoSyncMinutes = Math.min(1440, Math.max(0, Math.trunc(Number(raw.autoSyncMinutes))))
    }
    return settings
  }

  updateSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new CodedError('bad_settings', '设置内容格式不正确', 400)
    }
    const current = this.getSettings()
    const next = { ...current }
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in DEFAULT_SETTINGS)) throw new CodedError('bad_settings', `未知的设置项：${key}`, 400)
      if (key === 'aiAutoAnalyze') {
        if (typeof value !== 'boolean') throw new CodedError('bad_settings', 'AI 自动整理开关必须是布尔值', 400)
        next[key] = value
      } else if (key === 'aiProvider' || key === 'aiModel') {
        if (typeof value !== 'string') throw new CodedError('bad_settings', '模型选择格式不正确', 400)
        next[key] = value.trim().slice(0, 160)
      } else if (key === 'syncWindowDays') {
        const n = Number(value)
        if (!Number.isFinite(n) || n < 0 || n > 3650) throw new CodedError('bad_settings', '同步范围需在 0–3650 天之间（0 表示全部）', 400)
        next[key] = Math.trunc(n)
      } else if (key === 'autoSyncMinutes') {
        const n = Number(value)
        if (!Number.isFinite(n) || n < 0 || n > 1440) throw new CodedError('bad_settings', '自动同步间隔需在 0–1440 分钟之间（0 表示关闭）', 400)
        next[key] = Math.trunc(n)
      }
    }
    if ((next.aiProvider && !next.aiModel) || (!next.aiProvider && next.aiModel)) {
      throw new CodedError('bad_settings', '请同时选择模型服务商与模型，或都留空以跟随 DSH 默认模型', 400)
    }
    this.store.setSetting('settings', next)
    // Auto-analysis after enabling is driven by the mail page queue so that it
    // shares the per-account de-duplication key with sync-triggered analysis
    // and never races a second model run for the same mailbox.
    return next
  }

  // ------------------------------------------------------------------ credentials

  async _readCredential(accountId) {
    const credentials = this.ctx?.get?.('credentials')
    if (!credentials) return null
    try {
      return await credentials.readRecord(credentialKeyFor(accountId))
    } catch {
      return null
    }
  }

  async _hasCredential(accountId) {
    const record = await this._readCredential(accountId)
    return typeof record?.payload?.password === 'string' && record.payload.password.length > 0
  }

  async _savePassword(accountId, password) {
    const credentials = this.ctx?.get?.('credentials')
    if (!credentials) {
      throw new CodedError('credentials_unavailable', '无法访问 DSH 凭证存储，暂时不能连接真实邮箱。请确认凭证服务已启用后重试。', 503)
    }
    const key = credentialKeyFor(accountId)
    try {
      await credentials.modifyRecord(key, async () => ({ kind: 'grant', payload: { password } }))
    } catch (error) {
      throw new CodedError('credentials_unavailable', `保存邮箱授权码失败：${truncate(String(error?.message || error), 120)}`, 503)
    }
  }

  async _deleteCredential(accountId) {
    const credentials = this.ctx?.get?.('credentials')
    if (!credentials) return
    try { await credentials.deleteRecord(credentialKeyFor(accountId)) } catch { /* best effort */ }
  }

  async _getPassword(accountId) {
    const record = await this._readCredential(accountId)
    const password = record?.payload?.password
    if (typeof password !== 'string' || !password) {
      throw new CodedError('relogin_required', '此邮箱的授权信息已失效，请到「邮箱账户」重新连接并保存授权码。', 400)
    }
    return password
  }

  // ------------------------------------------------------------------ accounts

  async _publicAccount(account) {
    if (!account) return null
    const { credentialRef, ...rest } = account
    return {
      ...rest,
      hasCredential: account.isDemo ? true : await this._hasCredential(account.id),
      syncing: this._syncing.has(account.id) || account.syncStatus === 'syncing',
    }
  }

  async listAccounts() {
    const accounts = this.store.listAccounts()
    const out = []
    for (const account of accounts) out.push(await this._publicAccount(account))
    return out
  }

  _requireAccount(accountId) {
    const account = accountId ? this.store.getAccount(accountId) : null
    if (!account) throw new CodedError('not_found', '邮箱账户不存在', 404)
    return account
  }

  _requireThread(threadId) {
    const thread = threadId ? this.store.getThread(threadId) : null
    if (!thread) throw new CodedError('not_found', '邮件线程不存在', 404)
    return thread
  }

  _requireDraft(draftId) {
    const draft = draftId ? this.store.getDraft(draftId) : null
    if (!draft) throw new CodedError('not_found', '草稿不存在', 404)
    return draft
  }

  async verifyAndAddAccount(input = {}) {
    const email = String(input.email || '').trim().toLowerCase()
    if (!isEmail(email)) throw new CodedError('bad_email', '请输入有效的邮箱地址', 400)
    const password = String(input.password || '')
    if (!password) throw new CodedError('bad_password', '请输入邮箱密码或应用专用授权码', 400)
    const provider = PROVIDER_PRESETS[String(input.provider || 'custom')] ? String(input.provider || 'custom') : 'custom'
    const preset = PROVIDER_PRESETS[provider]
    const imapHost = String(input.imapHost || preset.imapHost || '').trim()
    const smtpHost = String(input.smtpHost || preset.smtpHost || '').trim()
    if (!imapHost || !smtpHost) throw new CodedError('bad_host', '请填写 IMAP 与 SMTP 服务器地址', 400)
    const imapPort = Number(input.imapPort) || preset.imapPort || 993
    const smtpPort = Number(input.smtpPort) || preset.smtpPort || 465
    const checkPort = (port, label) => {
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new CodedError('bad_port', `${label}端口必须是 1–65535 的整数`, 400)
      return port
    }
    checkPort(imapPort, 'IMAP ')
    checkPort(smtpPort, 'SMTP ')
    const imapSecure = input.imapSecure === undefined ? preset.imapSecure : Boolean(input.imapSecure)
    const smtpSecure = input.smtpSecure === undefined ? preset.smtpSecure : Boolean(input.smtpSecure)
    const username = String(input.username || email).trim()
    const senderName = String(input.senderName || '').trim().slice(0, 80)
    const name = String(input.name || senderName || email.split('@')[0]).trim().slice(0, 80) || email
    const existing = this.store.listAccounts().find(account => account.email.toLowerCase() === email)
    if (existing) {
      throw new CodedError('account_exists', `邮箱 ${email} 已经添加过了（${existing.name}）。如需更换授权码，请先移除后重新连接。`, 409)
    }
    const candidate = {
      id: newId('acc'),
      name,
      email,
      provider,
      username,
      senderName,
      imapHost,
      imapPort,
      imapSecure,
      smtpHost,
      smtpPort,
      smtpSecure,
      isDemo: false,
      color: colorForIndex(this.store.listAccounts().length),
    }
    try {
      await verifyImap(candidate, password)
    } catch (error) {
      throw this._mapMailError(error, 'verify')
    }
    try {
      await verifySmtp(candidate, password)
    } catch (error) {
      throw this._mapMailError(error, 'verify-smtp')
    }
    await this._savePassword(candidate.id, password)
    try {
      const created = this.store.createAccount({ ...candidate, credentialRef: credentialKeyFor(candidate.id) })
      return await this._publicAccount(created)
    } catch (error) {
      await this._deleteCredential(candidate.id)
      throw error
    }
  }

  async addDemoAccount() {
    const existing = this.store.getAccount('acc_demo')
    if (existing) return this._publicAccount(existing)
    this._seedDemo()
    return this._publicAccount(this.store.getAccount('acc_demo'))
  }

  _seedDemo() {
    if (this.store.getAccount('acc_demo')) return this.store.getAccount('acc_demo')
    const seed = buildDemoSeed()
    const promptVersion = seed.promptVersion || AI_PROMPT_VERSION
    this.store.seedDemoData({ account: seed.account, threads: seed.threads })
    const now = nowMs()
    for (const item of seed.threads) {
      const threadId = item.threadData.id
      for (const attachment of item.attachments || []) {
        if (!attachment?.messageId || !attachment?.id) continue
        if (this.store.getAttachment(attachment.id)) continue
        try {
          this.store.insertAttachment({
            ...attachment,
            threadId,
            accountId: seed.account.id,
          })
        } catch { /* ignore duplicate attachment */ }
      }
      if (item.labels?.length) {
        const ids = item.labels.map(name => this.store.ensureLabel(seed.account.id, name).id)
        this.store.setThreadLabels(threadId, ids)
      }
      if (item.analysis) {
        const thread = this.store.getThread(threadId)
        const messages = this.store.listMessages(threadId)
        const patch = {
          ...item.analysis,
          aiUpdatedAt: now,
          aiError: null,
          aiPromptVersion: promptVersion,
          aiAttempts: item.analysis.aiStatus === 'ready' ? 1 : 0,
          updatedAt: now,
        }
        patch.aiContentHash = item.analysis.aiStatus === 'ready'
          ? MailStore.hashThreadContent(thread, messages, promptVersion)
          : null
        this.store.updateThread(threadId, patch)
      }
    }
    for (const draft of seed.drafts || []) {
      if (!this.store.getDraft(draft.id)) {
        this.store.createDraft({
          ...draft,
          accountId: seed.account.id,
          sourceThreadId: draft.sourceThreadId || null,
          sourceMessageId: draft.sourceMessageId || null,
        })
      }
    }
    this.store.setSetting('demo_seeded', '1')
    return this.store.getAccount('acc_demo')
  }

  async removeAccount(accountId) {
    const account = this._requireAccount(accountId)
    const running = this._syncing.get(account.id)
    if (running) {
      try { await running } catch { /* ignore */ }
    }
    this.store.deleteAccount(account.id)
    await this._deleteCredential(account.id)
    return { removed: true, accountId: account.id }
  }

  // ------------------------------------------------------------------ shared helpers

  _llm() {
    try { return this.ctx?.get?.('llm') || null } catch { return null }
  }

  _profileSelection() {
    try {
      const service = this.ctx?.get?.('agentDefaultModel')
      const selection = service?.currentSelection?.()
      if (selection && selection.provider && selection.model) return { provider: selection.provider, model: selection.model }
    } catch { /* ignore */ }
    return null
  }

  async _catalog(force = false) {
    const now = nowMs()
    if (!force && this._catalogCache && now - this._catalogCache.at < 30_000) return this._catalogCache.value
    let value = { providers: [], models: [] }
    const llm = this._llm()
    if (llm) {
      try {
        value = await getAiCatalog(llm)
      } catch (error) {
        this._log('warn', `model catalog failed: ${error?.message}`)
      }
    }
    this._catalogCache = { at: now, value }
    return value
  }

  async _resolveAiRoute() {
    const llm = this._llm()
    if (!llm) return null
    const catalog = await this._catalog()
    const settings = this.getSettings()
    const route = pickAiRoute(catalog, { provider: settings.aiProvider, model: settings.aiModel }, this._profileSelection())
    if (!route) return null
    return { llm, route, catalog }
  }

  async getAiState({ accountId = null, settings = null } = {}) {
    const catalog = await this._catalog()
    const current = settings || this.getSettings()
    const route = pickAiRoute(catalog, { provider: current.aiProvider, model: current.aiModel }, this._profileSelection())
    return {
      available: Boolean(route),
      route: route ? { provider: route.provider, model: route.model, source: route.source } : null,
      providers: catalog.providers || [],
      pending: accountId ? this._pendingIds(accountId).length : 0,
      usage: this.store.getAiUsage(nowMs()),
    }
  }

  _mapMailError(error, phase = 'mail') {
    if (error instanceof CodedError) return error
    const raw = String(error?.message || error || 'unknown')
    const lower = raw.toLowerCase()
    if (error?.code === 'EAUTH' || error?.code === 'EAUTHENTICATION' || /authentication failed|login failed|invalid login|invalid credentials|auth.*fail|password.*incorrect|登录失败|认证失败/.test(lower)) {
      const message = phase === 'send'
        ? '发送失败：邮箱认证未通过。请到「邮箱账户」重新连接该邮箱，并确认使用的是应用专用授权码。'
        : '邮箱登录失败：请检查邮箱地址与授权码。QQ、163、Gmail 等通常需要先在邮箱网页设置中开启 IMAP/SMTP 并生成应用专用密码。'
      return new CodedError('auth_failed', message, 400)
    }
    if (/certificate|self.signed|unable to verify|tls|ssl/i.test(lower)) {
      return new CodedError('tls_error', '无法建立安全连接：服务器证书校验失败，请检查服务器地址、端口与 SSL/TLS 设置。', 502)
    }
    if (/timed? ?out|timeout|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(lower)) {
      return new CodedError('network_timeout', phase === 'send' ? '发送失败：连接邮件服务器超时，请检查网络或稍后重试。' : '连接邮箱服务器超时，请检查网络或服务器设置后重试。', 504)
    }
    if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ECONNABORTED|network|connection|unreachable/i.test(lower)) {
      return new CodedError('network_error', phase === 'send' ? '发送失败：无法连接到邮件服务器，请检查网络或稍后重试。' : '无法连接到邮箱服务器，请检查网络、服务器地址与端口设置。', 502)
    }
    const prefix = phase === 'send'
      ? '发送失败：'
      : phase === 'verify-smtp'
        ? 'SMTP 连接测试失败：'
        : phase === 'verify'
          ? 'IMAP 连接测试失败：'
          : '邮箱操作失败：'
    return new CodedError(phase === 'send' ? 'send_failed' : 'mail_error', `${prefix}${truncate(raw, 180)}`, 502)
  }

  // ------------------------------------------------------------------ sync

  async syncNow(accountId) {
    const account = this._requireAccount(accountId)
    if (account.isDemo) {
      return { ok: true, demo: true, accountId: account.id, fetched: 0, inserted: 0, warnings: [], lastSyncAt: nowMs() }
    }
    const running = this._syncing.get(account.id)
    if (running) return running
    const run = this._syncAccount(account).finally(() => {
      if (this._syncing.get(account.id) === run) this._syncing.delete(account.id)
    })
    this._syncing.set(account.id, run)
    return run
  }

  async _syncAccount(account) {
    const settings = this.getSettings()
    this.store.updateAccount(account.id, {
      syncStatus: 'syncing',
      syncError: null,
      syncProgress: { phase: 'connecting', message: '正在连接 IMAP 服务器…' },
    })
    try {
      const password = await this._getPassword(account.id)
      const summary = await syncImap(this.store, account, password, {
        windowDays: settings.syncWindowDays,
        onProgress: progress => {
          try { this.store.updateAccount(account.id, { syncProgress: progress || null }) } catch { /* ignore */ }
        },
      })
      const finishedAt = nowMs()
      this.store.updateAccount(account.id, {
        syncStatus: 'ok',
        syncError: null,
        lastSyncAt: finishedAt,
        syncProgress: null,
      })
      if (this.getSettings().aiAutoAnalyze) {
        void this.analyzePending({ accountId: account.id, limit: 20 }).catch(error => {
          if (!['ai_no_model', 'ai_unavailable'].includes(error?.code)) this._log('warn', `auto analyze after sync failed: ${error?.message}`)
        })
      }
      return { ok: true, accountId: account.id, ...summary, lastSyncAt: finishedAt }
    } catch (error) {
      const coded = this._mapMailError(error, 'sync')
      this.store.updateAccount(account.id, {
        syncStatus: 'error',
        syncError: coded.message,
        syncProgress: null,
      })
      throw coded
    }
  }

  async _tick() {
    try {
      const settings = this.getSettings()
      const minutes = Number(settings.autoSyncMinutes) || 0
      if (!minutes) return
      for (const account of this.store.listAccounts()) {
        if (account.isDemo || this._syncing.has(account.id)) continue
        const due = !account.lastSyncAt || nowMs() - account.lastSyncAt >= minutes * 60_000
        if (!due) continue
        try {
          await this.syncNow(account.id)
        } catch (error) {
          this._log('warn', `auto sync failed for ${account.id}: ${error?.message}`)
        }
      }
    } catch (error) {
      this._log('warn', `auto sync tick failed: ${error?.message}`)
    }
  }

  // ------------------------------------------------------------------ listing / reading

  _threadLabelsMap(threads) {
    return this.store.getLabelsForThreads(threads.map(thread => thread.id))
  }

  _isThreadStale(thread) {
    if (thread.aiStatus !== 'ready') return false
    if (thread.aiPromptVersion !== AI_PROMPT_VERSION) return true
    const messages = this.store.listMessages(thread.id)
    return thread.aiContentHash !== MailStore.hashThreadContent(thread, messages, AI_PROMPT_VERSION)
  }

  _decorateThread(thread, labels = null) {
    if (!thread) return null
    const threadLabels = labels ?? (this.store.getLabelsForThreads([thread.id]).get(thread.id) || [])
    const effectiveBucket = thread.manualBucket || thread.aiBucket || null
    let effectiveNeedsReply = thread.aiNeedsReply === true
    if (thread.needsReplyOverride === 'yes') effectiveNeedsReply = true
    else if (thread.needsReplyOverride === 'no') effectiveNeedsReply = false
    if (thread.needsReplyOverride !== 'yes' && (effectiveBucket === 'unclear' || thread.lastDirection !== 'in')) {
      effectiveNeedsReply = false
    }
    const hashStale = thread.aiStatus === 'ready' && this._isThreadStale(thread)
    return {
      ...thread,
      labels: threadLabels,
      effectiveBucket,
      effectiveNeedsReply,
      aiStale: thread.aiStatus === 'error' || thread.aiStatus === 'stale' || hashStale,
      aiPending: !thread.isBulk && (
        thread.aiStatus === 'none'
        || thread.aiStatus === 'stale'
        || thread.aiStatus === 'analyzing'
        || hashStale
      ),
    }
  }

  _decorateThreads(threads) {
    const labelsMap = this._threadLabelsMap(threads)
    return threads.map(thread => this._decorateThread(thread, labelsMap.get(thread.id) || []))
  }

  _publicBatch(batch) {
    if (!batch) return null
    return {
      id: batch.id,
      accountId: batch.accountId,
      actor: batch.actor,
      action: batch.action,
      label: batch.label,
      createdAt: batch.createdAt,
      expiresAt: batch.expiresAt,
      undoneAt: batch.undoneAt || null,
      undoneBy: batch.undoneBy || null,
      available: !batch.undoneAt && batch.expiresAt > nowMs(),
    }
  }

  listThreads(options = {}) {
    let view = VIEWS.has(options.view) ? options.view : 'inbox'
    let labelId = typeof options.labelId === 'string' && options.labelId ? options.labelId : undefined
    if (typeof options.view === 'string' && options.view.startsWith('label:')) {
      view = 'search'
      labelId = options.view.slice('label:'.length) || undefined
    }
    const limit = Math.min(MAX_THREADS, Math.max(1, Number(options.limit) || 30))
    const offset = Math.max(0, Number(options.offset) || 0)
    if (view === 'drafts') {
      const accountId = options.accountId || null
      if (accountId) this._requireAccount(accountId)
      const drafts = this.store.listDrafts(accountId)
      return {
        threads: [],
        drafts,
        total: drafts.length,
        limit,
        offset,
        hasMore: false,
        counts: this.store.getCounts(accountId),
      }
    }
    const query = {
      accountId: options.accountId || undefined,
      view,
      limit,
      offset,
      q: typeof options.q === 'string' ? options.q : '',
      from: typeof options.from === 'string' ? options.from : '',
      labelId,
      unread: Boolean(options.unread),
      hasAttachment: Boolean(options.hasAttachment),
      starred: Boolean(options.starred),
      folderScope: FOLDER_SCOPES.has(options.folderScope) ? options.folderScope : 'all',
      includeDone: Boolean(options.includeDone),
    }
    if (Number.isFinite(Number(options.since))) query.since = Number(options.since)
    if (Number.isFinite(Number(options.until))) query.until = Number(options.until)
    if (Array.isArray(options.threadIds) && options.threadIds.length) query.threadIds = options.threadIds.map(String).slice(0, MAX_THREADS)
    const result = this.store.listThreads(query)
    const threads = this._decorateThreads(result.threads)
    return {
      threads,
      total: result.total,
      limit,
      offset,
      hasMore: offset + threads.length < result.total,
      counts: this.store.getCounts(options.accountId || null),
    }
  }

  getThreadDetail(threadId) {
    const thread = this._requireThread(threadId)
    const rawMessages = this.store.listMessages(threadId)
    const attachments = this.store.listAttachments(threadId)
    const labels = this.store.listLabels(thread.accountId)
    const messages = rawMessages.map(message => {
      const { remoteUid, remoteFolder, ...pub } = message
      const sourceHtml = message.bodyHtml || (message.bodyText ? textToHtml(message.bodyText) : '')
      const safe = sanitiseEmailHtml(sourceHtml, { allowImages: false })
      let htmlWithImages = null
      if (safe.blockedImages > 0) {
        try { htmlWithImages = sanitiseEmailHtml(sourceHtml, { allowImages: true }).html } catch { htmlWithImages = null }
      }
      const ownAttachments = attachments
        .filter(attachment => attachment.messageId === message.id && !attachment.isInline)
        .map(attachment => {
          const { content, ...meta } = attachment
          return meta
        })
      return {
        ...pub,
        bodyHtml: safe.html,
        bodyHtmlWithImages: htmlWithImages,
        blockedImages: safe.blockedImages,
        attachments: ownAttachments,
      }
    })
    return {
      thread: this._decorateThread(thread, labels.filter(label => this.store.getThreadLabelIds(thread.id).includes(label.id))),
      messages,
      labels,
    }
  }

  getAttachment(threadId, attachmentId) {
    const thread = this._requireThread(threadId)
    const attachment = this.store.getAttachment(attachmentId)
    if (!attachment || attachment.threadId !== thread.id || attachment.accountId !== thread.accountId) {
      throw new CodedError('not_found', '附件不存在', 404)
    }
    return {
      id: attachment.id,
      filename: attachment.filename,
      contentType: attachment.contentType || 'application/octet-stream',
      size: attachment.size || 0,
      content: attachment.content,
    }
  }

  markThreadRead(threadId) {
    const thread = this._requireThread(threadId)
    const messages = this.store.listMessages(threadId)
    const unread = messages.filter(message => message.direction === 'in' && !message.seen)
    if (!unread.length) {
      const labels = this.store.getLabelsForThreads([thread.id]).get(thread.id) || []
      return { thread: this._decorateThread(thread, labels), changed: false, warning: null }
    }
    for (const message of unread) this.store.updateMessage(message.id, { seen: true })
    // Reading a thread must not invalidate its AI analysis: the content hash
    // covers subject and message bodies only, not read state.
    this.store.recomputeThread(threadId)
    const labels = this.store.getLabelsForThreads([thread.id]).get(thread.id) || []
    return { thread: this._decorateThread(this.store.getThread(threadId), labels), changed: true, warning: null }
  }

  // ------------------------------------------------------------------ drafts / compose

  _ownAddresses(account) {
    return new Set([account.email, account.username].filter(Boolean).map(value => String(value).toLowerCase()))
  }

  _dedupeContacts(contacts, excludeEmails = new Set()) {
    const out = []
    const seen = new Set(excludeEmails)
    for (const contact of contacts || []) {
      const email = String(contact?.email || '').trim().toLowerCase()
      if (!email || seen.has(email) || !isEmail(email)) continue
      seen.add(email)
      out.push({ name: String(contact?.name || '').trim().slice(0, 80), email })
    }
    return out
  }

  _composeContext(thread, kind) {
    const messages = this.store.listMessages(thread.id)
    const inbound = messages.filter(message => message.direction === 'in')
    const latest = messages[messages.length - 1]
    const own = this._ownAddresses(this._requireAccount(thread.accountId))
    const replyKind = kind === 'reply' || kind === 'reply_all'
    let subject
    let to = []
    let cc = []
    let sourceMessageId = null
    if (kind === 'forward') {
      subject = `Fwd: ${displaySubject(thread.subject || '')}`.trim()
      sourceMessageId = latest?.id || null
    } else {
      subject = normalizeEmailForReply(thread.subject || '')
      const target = replyKind ? (inbound[inbound.length - 1] || latest) : latest
      sourceMessageId = target?.id || null
      if (target) {
        let baseTo = []
        let baseCc = []
        if (target.direction === 'in') {
          const replyTargets = target.replyTo?.length ? target.replyTo : [target.sender]
          baseTo = this._dedupeContacts(replyTargets, own)
          baseCc = this._dedupeContacts([...(target.to || []), ...(target.cc || [])], new Set([...own, ...baseTo.map(contact => contact.email)]))
        } else {
          baseTo = this._dedupeContacts(target.to || [], own)
          baseCc = this._dedupeContacts(target.cc || [], new Set([...own, ...baseTo.map(contact => contact.email)]))
        }
        if (kind === 'reply') {
          to = baseTo.slice(0, 1)
          cc = []
        } else if (kind === 'reply_all') {
          to = baseTo
          cc = baseCc
        }
      }
    }
    return { subject: truncate(subject, MAX_SUBJECT), to, cc, sourceMessageId }
  }

  _ensureThreadDraft(thread, kind) {
    if (thread.folder === 'trash') {
      throw new CodedError('bad_state', '垃圾箱中的邮件不能直接回复或转发，请先将其恢复到收件箱。', 409)
    }
    const existing = this.store.findExistingDraft(thread.id, kind)
    if (existing) return { draft: existing, reused: true }
    const context = this._composeContext(thread, kind)
    const created = this.store.createDraft({
      id: newId('drf'),
      accountId: thread.accountId,
      kind,
      sourceThreadId: thread.id,
      sourceMessageId: context.sourceMessageId,
      to: context.to,
      cc: context.cc,
      bcc: [],
      subject: context.subject,
      bodyText: '',
      aiGenerated: false,
    })
    return { draft: created, reused: false }
  }

  composeForThread(threadId, kind = 'reply') {
    if (!DRAFT_KINDS.has(kind) || kind === 'new') throw new CodedError('bad_kind', '不支持的回复类型', 400)
    const thread = this._requireThread(threadId)
    const { draft, reused } = this._ensureThreadDraft(thread, kind)
    return { draft, reused, thread: this._decorateThread(thread) }
  }

  _validateDraftFields(input, { requireRecipients = false } = {}) {
    const fields = {}
    if ('to' in input) fields.to = parseContactsInput(input.to, '收件人', { allowEmpty: !requireRecipients })
    if ('cc' in input) fields.cc = parseContactsInput(input.cc, '抄送', { allowEmpty: true })
    if ('bcc' in input) fields.bcc = parseContactsInput(input.bcc, '密送', { allowEmpty: true })
    if ('subject' in input) {
      if (typeof input.subject !== 'string') throw new CodedError('bad_subject', '邮件主题格式不正确', 400)
      fields.subject = input.subject.replace(/[\r\n]+/g, ' ').slice(0, MAX_SUBJECT)
    }
    if ('bodyText' in input) {
      if (typeof input.bodyText !== 'string') throw new CodedError('bad_body', '邮件正文格式不正确', 400)
      if (input.bodyText.length > MAX_BODY) throw new CodedError('body_too_large', `邮件正文过长（最多 ${MAX_BODY} 个字符）`, 400)
      fields.bodyText = input.bodyText
    }
    return fields
  }

  createDraft(input = {}) {
    const account = this._requireAccount(input.accountId)
    const fields = this._validateDraftFields(input, { requireRecipients: false })
    const kind = DRAFT_KINDS.has(input.kind) ? input.kind : 'new'
    if (kind !== 'new') throw new CodedError('bad_kind', '回复草稿请通过“回复/回复全部/转发”创建', 400)
    const id = newId('drf')
    this.store.createDraft({
      id,
      accountId: account.id,
      kind: 'new',
      sourceThreadId: null,
      sourceMessageId: null,
      to: fields.to || [],
      cc: fields.cc || [],
      bcc: fields.bcc || [],
      subject: fields.subject || '',
      bodyText: fields.bodyText || '',
      aiGenerated: false,
    })
    return this.store.getDraft(id)
  }

  updateDraft(draftId, patch = {}) {
    const draft = this._requireDraft(draftId)
    const allowed = new Set(['to', 'cc', 'bcc', 'subject', 'bodyText'])
    const fields = {}
    for (const [key, value] of Object.entries(patch || {})) {
      if (!allowed.has(key)) continue
      fields[key] = value
    }
    const validated = this._validateDraftFields(fields, { requireRecipients: false })
    if (!Object.keys(validated).length) return draft
    return this.store.updateDraft(draft.id, { ...validated, updatedAt: nowMs() })
  }

  listDrafts(accountId) {
    this._requireAccount(accountId)
    return { drafts: this.store.listDrafts(accountId) }
  }

  getDraft(draftId) {
    return this._requireDraft(draftId)
  }

  deleteDraft(draftId) {
    const draft = this._requireDraft(draftId)
    this.store.deleteDraft(draft.id)
    return { deleted: true, draftId: draft.id }
  }

  _formatAddresses(list) {
    return (list || []).map(contact => (contact.name ? `${contact.name} <${contact.email}>` : contact.email)).join(', ')
  }

  async sendDraft(draftId) {
    const draft = this._requireDraft(draftId)
    const account = this._requireAccount(draft.accountId)
    if (account.isDemo) {
      throw new CodedError('demo_readonly', '演示邮箱仅用于体验，不会真实发送邮件。请先连接你自己的邮箱，再发送这封草稿。', 400)
    }
    let to
    try {
      to = parseContactsInput(draft.to || [], '收件人', { allowEmpty: false })
    } catch (error) {
      throw error instanceof CodedError ? error : new CodedError('bad_address', String(error?.message || error), 400)
    }
    let cc
    let bcc
    try {
      cc = parseContactsInput(draft.cc || [], '抄送', { allowEmpty: true })
      bcc = parseContactsInput(draft.bcc || [], '密送', { allowEmpty: true })
    } catch (error) {
      throw error instanceof CodedError ? error : new CodedError('bad_address', String(error?.message || error), 400)
    }
    const subject = String(draft.subject || '').replace(/[\r\n]+/g, ' ').slice(0, MAX_SUBJECT).trim() || '（无主题）'
    const bodyText = String(draft.bodyText || '')
    if (!bodyText.trim()) throw new CodedError('empty_body', '邮件正文不能为空', 400)
    if (bodyText.length > MAX_BODY) throw new CodedError('body_too_large', `邮件正文过长（最多 ${MAX_BODY} 个字符）`, 400)
    const parentThread = draft.kind !== 'forward' && draft.sourceThreadId ? this.store.getThread(draft.sourceThreadId) : null
    if (draft.kind !== 'forward' && draft.sourceThreadId && !parentThread) {
      throw new CodedError('not_found', '原邮件线程已不存在，无法作为回复发送。', 404)
    }
    if (parentThread && parentThread.accountId !== account.id) {
      throw new CodedError('bad_state', '草稿与原邮件线程不属于同一个邮箱账户。', 409)
    }
    if (parentThread && parentThread.folder === 'trash') {
      throw new CodedError('bad_state', '这封邮件在垃圾箱中，请先恢复它再发送回复。', 409)
    }
    const sourceMessage = draft.kind !== 'forward' && draft.sourceMessageId ? this.store.getMessage(draft.sourceMessageId) : null
    const inReplyTo = sourceMessage && draft.kind !== 'forward' ? sourceMessage.messageId || null : null
    const references = sourceMessage && draft.kind !== 'forward'
      ? [...new Set([...(sourceMessage.references || []), sourceMessage.messageId].filter(Boolean))]
      : []
    const headerMessageId = messageIdFor(account, draft.kind === 'forward' ? 'fwd' : draft.kind === 'new' ? 'msg' : 'reply')
    const { raw, envelope } = buildRawMessage({
      account,
      to,
      cc,
      bcc,
      subject,
      text: bodyText,
      html: textToHtml(bodyText),
      messageId: headerMessageId,
      inReplyTo,
      references,
    })
    const password = await this._getPassword(account.id)
    try {
      await sendSmtp(account, password, { raw, envelope })
    } catch (error) {
      throw this._mapMailError(error, 'send')
    }
    const sentAt = nowMs()
    let thread
    if (parentThread) {
      thread = parentThread
    } else {
      thread = this.store.createThread({
        id: newId('thr'),
        accountId: account.id,
        subject,
        folder: 'sent',
        latestAt: sentAt,
        firstAt: sentAt,
        isBulk: false,
        starred: false,
      })
    }
    const localMessageId = newId('msg')
    this.store.insertMessage({
      id: localMessageId,
      threadId: thread.id,
      accountId: account.id,
      messageId: headerMessageId,
      inReplyTo,
      references,
      subject,
      sender: { name: account.senderName || account.name || '', email: account.email },
      replyTo: [],
      to,
      cc,
      bcc,
      date: sentAt,
      seen: true,
      direction: 'out',
      snippet: truncate(bodyText.replace(/\s+/g, ' '), 220),
      bodyText,
      bodyHtml: null,
      hasAttachments: false,
      isBulk: false,
      flags: ['\\Seen'],
      rawSize: Buffer.byteLength(raw, 'utf8'),
    })
    this.store.recomputeThread(thread.id)
    this.store.deleteDraft(draft.id)
    let warning = null
    try {
      const appended = await appendToSent(account, password, raw)
      if (!appended.ok) {
        warning = `邮件已发送，但写入服务器“已发送”失败：${appended.warning || '未知原因'}。本地记录已保留。`
      } else if (appended.uid) {
        const remoteSent = localFolderToRemote(account, 'sent') || 'sent'
        this.store.updateMessage(localMessageId, { remoteUid: appended.uid, remoteFolder: remoteSent })
      }
    } catch (error) {
      warning = `邮件已发送，但写入服务器“已发送”失败：${truncate(String(error?.message || error), 140)}。本地记录已保留。`
    }
    return { sent: true, threadId: thread.id, messageId: headerMessageId, localMessageId, warning }
  }

  // ------------------------------------------------------------------ AI: analyze / draft / search

  _pendingIds(accountId) {
    const ids = []
    if (!accountId) return ids
    const account = this.store.getAccount(accountId)
    // Demo mail is local sample data and is never sent through a model by the
    // background queue; its one unanalysed sample remains available for a
    // manual "分析" action from the reader.
    if (!account || account.isDemo) return ids
    const result = this.store.listThreads({ accountId, view: 'inbox', limit: 100, offset: 0 })
    for (const thread of result.threads) {
      if (!thread || thread.isBulk) continue
      let pending = false
      if (thread.aiStatus === 'none' || thread.aiStatus === 'stale') pending = true
      else if (thread.aiStatus === 'analyzing') pending = !this._aiLocks.has(thread.id)
      else if (thread.aiStatus === 'ready') pending = this._isThreadStale(thread)
      if (pending) ids.push(thread.id)
    }
    return ids
  }

  countPendingAi(accountId) {
    return this._pendingIds(accountId).length
  }

  async analyzeThread(threadId, { force = false, lang = 'zh' } = {}) {
    const existing = this._aiLocks.get(threadId)
    if (existing) return existing
    const run = this._analyzeThreadInner(threadId, { force, lang: lang === 'en' ? 'en' : 'zh' }).finally(() => {
      if (this._aiLocks.get(threadId) === run) this._aiLocks.delete(threadId)
    })
    this._aiLocks.set(threadId, run)
    return run
  }

  async _analyzeThreadInner(threadId, { force = false, lang = 'zh' }) {
    let thread = this._requireThread(threadId)
    const messages = this.store.listMessages(threadId)
    const contentHash = MailStore.hashThreadContent(thread, messages, AI_PROMPT_VERSION)
    const labels = this.store.listLabels(thread.accountId)
    const freshResult = () => {
      const updated = this.store.getThread(threadId)
      const threadLabels = this.store.getLabelsForThreads([threadId]).get(threadId) || []
      return { thread: this._decorateThread(updated, threadLabels), labels }
    }
    if (!force && thread.aiStatus === 'ready' && thread.aiPromptVersion === AI_PROMPT_VERSION && thread.aiContentHash === contentHash) {
      return { ...freshResult(), cached: true, skipped: false, analysis: this._publicAnalysis(thread) }
    }
    if (thread.isBulk || !messages.length) {
      const now = nowMs()
      this.store.updateThread(threadId, {
        aiStatus: 'skipped',
        aiBucket: null,
        aiNeedsReply: null,
        aiPriority: null,
        aiConfidence: null,
        aiOneLine: null,
        aiPoints: [],
        aiActions: [],
        aiError: null,
        aiProvider: null,
        aiModel: null,
        aiUpdatedAt: now,
        aiContentHash: null,
        aiPromptVersion: AI_PROMPT_VERSION,
        aiAttempts: 0,
        updatedAt: now,
      })
      return { ...freshResult(), cached: false, skipped: true, analysis: null }
    }
    const startedAt = nowMs()
    this.store.updateThread(threadId, { aiStatus: 'analyzing', aiError: null, updatedAt: startedAt })
    const corrections = this.store.listRecentCorrections(thread.accountId, 5)
    let usageProvider = null
    let usageModel = null
    let usageFailure = null
    const recordFailure = (provider, model, message) => {
      if (!provider) return
      try {
        this.store.recordAiUsage({ kind: 'analysis', accountId: thread.accountId, provider, model: model || '', ok: false, error: truncate(message || 'unknown', 160) })
      } catch { /* ignore */ }
    }
    try {
      const local = detectLocalVerification(messages, lang)
      let result
      if (local) {
        usageProvider = 'local-rules'
        usageModel = 'verification-detector'
        result = { ...local, provider: usageProvider, model: usageModel }
      } else {
        const resolved = await this._resolveAiRoute()
        if (!resolved) {
          throw new CodedError('ai_no_model', '还没有可用的 AI 模型。请先在 DSH 中配置模型，或到「我的邮件 → 设置 → AI 与隐私」选择模型。', 503)
        }
        usageProvider = resolved.route.provider
        usageModel = resolved.route.model
        result = await analyzeThreadWithAi({
          llm: resolved.llm,
          route: resolved.route,
          thread,
          messages,
          corrections,
          labels,
          lang,
          onUsage: usage => { usageFailure = usage },
        })
        usageProvider = result.provider || usageProvider
        usageModel = result.model || usageModel
      }
      const freshThread = this.store.getThread(threadId)
      const freshMessages = this.store.listMessages(threadId)
      const freshHash = freshThread ? MailStore.hashThreadContent(freshThread, freshMessages, AI_PROMPT_VERSION) : ''
      if (!freshThread || freshHash !== contentHash) {
        this.store.updateThread(threadId, {
          aiStatus: 'stale',
          aiError: null,
          aiUpdatedAt: nowMs(),
          updatedAt: nowMs(),
        })
        throw new CodedError('ai_stale', '分析期间邮件有更新，请重新生成摘要。', 409)
      }
      const finishedAt = nowMs()
      this.store.updateThread(threadId, {
        aiStatus: 'ready',
        aiBucket: result.bucket,
        aiNeedsReply: result.needsReply,
        aiPriority: result.priority,
        aiConfidence: result.confidence,
        aiOneLine: result.oneLine,
        aiPoints: result.keyPoints,
        aiActions: result.actionItems,
        aiError: null,
        aiProvider: usageProvider,
        aiModel: usageModel,
        aiUpdatedAt: finishedAt,
        aiContentHash: contentHash,
        aiPromptVersion: AI_PROMPT_VERSION,
        aiAttempts: (Number(thread.aiAttempts) || 0) + 1,
        updatedAt: finishedAt,
      })
      if (usageProvider) {
        try {
          this.store.recordAiUsage({ kind: 'analysis', accountId: thread.accountId, provider: usageProvider, model: usageModel || '', ok: true, error: null })
        } catch { /* ignore */ }
      }
      thread = this.store.getThread(threadId)
      return { ...freshResult(), cached: false, skipped: false, analysis: this._publicAnalysis(thread), provider: usageProvider, model: usageModel }
    } catch (error) {
      const coded = error instanceof CodedError ? error : new CodedError('ai_error', `AI 分析失败：${truncate(String(error?.message || error), 160)}`, 502)
      if (usageFailure && usageFailure.provider) {
        recordFailure(usageFailure.provider, usageFailure.model, usageFailure.error || coded.message)
      } else if (usageProvider && usageProvider !== 'local-rules' && coded.code !== 'ai_no_model' && coded.code !== 'ai_unavailable') {
        recordFailure(usageProvider, usageModel, coded.message)
      }
      if (coded.code !== 'ai_stale') {
        try {
          const current = this.store.getThread(threadId)
          this.store.updateThread(threadId, {
            aiStatus: 'error',
            aiError: coded.message,
            aiUpdatedAt: nowMs(),
            aiAttempts: (Number(current?.aiAttempts) || 0) + 1,
            updatedAt: nowMs(),
          })
        } catch { /* ignore */ }
      }
      throw coded
    }
  }

  _publicAnalysis(thread) {
    return {
      status: thread.aiStatus,
      bucket: thread.aiBucket,
      needsReply: thread.aiNeedsReply,
      priority: thread.aiPriority,
      confidence: thread.aiConfidence,
      oneLine: thread.aiOneLine,
      keyPoints: thread.aiPoints || [],
      actionItems: thread.aiActions || [],
      provider: thread.aiProvider || null,
      model: thread.aiModel || null,
      updatedAt: thread.aiUpdatedAt || null,
      stale: thread.aiStatus === 'stale' || (thread.aiStatus === 'ready' && this._isThreadStale(thread)),
      error: thread.aiError || null,
      attempts: thread.aiAttempts || 0,
    }
  }

  async analyzePending({ accountId = null, limit = 20 } = {}) {
    const key = accountId || '*'
    const existing = this._pendingRuns.get(key)
    if (existing) return existing
    const run = this._analyzePendingInner({ accountId, limit }).finally(() => {
      if (this._pendingRuns.get(key) === run) this._pendingRuns.delete(key)
    })
    this._pendingRuns.set(key, run)
    return run
  }

  async _analyzePendingInner({ accountId = null, limit = 20 }) {
    const accounts = accountId
      ? [this._requireAccount(accountId)]
      : this.store.listAccounts()
    let analyzed = 0
    let failed = 0
    const errors = []
    let aborted = false
    for (const account of accounts) {
      if (account.isDemo) continue
      const ids = this._pendingIds(account.id).slice(0, Math.max(1, Math.min(100, Number(limit) || 20)))
      for (const threadId of ids) {
        if (aborted) break
        try {
          await this.analyzeThread(threadId)
          analyzed += 1
        } catch (error) {
          failed += 1
          const code = error?.code || 'ai_error'
          errors.push({ threadId, code, message: error?.message || String(error) })
          if (code === 'ai_no_model' || code === 'ai_unavailable') {
            aborted = true
            break
          }
        }
      }
      if (aborted) break
    }
    const remaining = accountId
      ? this._pendingIds(accountId).length
      : accounts.reduce((sum, account) => sum + (account.isDemo ? 0 : this._pendingIds(account.id).length), 0)
    return {
      ok: failed === 0,
      analyzed,
      failed,
      remaining,
      errors,
      aborted,
      accountId: accountId || null,
    }
  }

  async generateDraft(input = {}) {
    const lang = input.lang === 'en' ? 'en' : 'zh'
    const tone = TONES.has(input.tone) ? input.tone : 'professional'
    const intent = String(input.intent || '').slice(0, 600)
    const instruction = String(input.instruction || '').trim().slice(0, MAX_INSTRUCTION)
    const requestedMode = input.mode ? String(input.mode) : ''
    if (requestedMode && !DRAFT_KINDS.has(requestedMode)) throw new CodedError('bad_mode', '不支持的起草模式', 400)
    let draft = null
    if (input.draftId || input.replaceDraftId) {
      draft = this._requireDraft(input.draftId || input.replaceDraftId)
    }
    let thread = null
    let mode = requestedMode || draft?.kind || (input.threadId ? 'reply' : 'new')
    if (!DRAFT_KINDS.has(mode)) throw new CodedError('bad_mode', '不支持的起草模式', 400)
    if (input.threadId) {
      thread = this._requireThread(input.threadId)
      if (draft && draft.sourceThreadId && draft.sourceThreadId !== thread.id) {
        throw new CodedError('bad_state', '草稿与指定的邮件线程不一致', 409)
      }
      if (!draft) {
        if (mode === 'new') {
          throw new CodedError('bad_state', '为新邮件起草时不需要传入邮件线程', 400)
        }
        draft = this._ensureThreadDraft(thread, mode).draft
      }
    }
    if (!draft) {
      if (mode !== 'new') throw new CodedError('bad_state', '请先打开要回复的邮件线程，再让 AI 起草。', 400)
      const account = this._requireAccount(input.accountId)
      if (thread) thread = null
      const fields = this._validateDraftFields({
        to: input.to ?? [],
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject: input.subject ?? '',
        bodyText: input.bodyText ?? '',
      }, { requireRecipients: false })
      const id = newId('drf')
      this.store.createDraft({
        id,
        accountId: account.id,
        kind: 'new',
        sourceThreadId: null,
        sourceMessageId: null,
        to: fields.to || [],
        cc: fields.cc || [],
        bcc: fields.bcc || [],
        subject: fields.subject || '',
        bodyText: fields.bodyText || '',
        aiGenerated: false,
      })
      draft = this.store.getDraft(id)
    } else {
      if (draft.kind === 'new') mode = 'new'
      else mode = draft.kind
      if (!thread && draft.sourceThreadId) thread = this.store.getThread(draft.sourceThreadId) || null
      if (!thread && draft.kind !== 'new') {
        throw new CodedError('bad_state', '原邮件线程已不存在，无法继续起草回复。', 409)
      }
    }
    const account = this._requireAccount(draft.accountId)
    if (thread && thread.accountId !== account.id) throw new CodedError('bad_state', '草稿与邮件线程不属于同一个邮箱账户。', 409)
    const messages = thread ? this.store.listMessages(thread.id) : []
    const resolved = await this._resolveAiRoute()
    if (!resolved) {
      throw new CodedError('ai_no_model', '还没有可用的 AI 模型。请先在 DSH 中配置模型，或到「我的邮件 → 设置 → AI 与隐私」选择模型。', 503)
    }
    const promptMode = mode === 'forward' ? 'new' : mode
    const fallbackSubject = draft.subject || (thread ? (mode === 'new' ? displaySubject(thread.subject || '') : normalizeEmailForReply(thread.subject || '')) : '')
    const { system, prompt } = buildDraftPrompt({
      mode: promptMode,
      thread,
      messages,
      account,
      intent,
      tone,
      instruction,
      currentBody: draft.bodyText || '',
      lang,
      fallbackSubject,
    })
    let text
    try {
      text = await streamAi(resolved.llm, resolved.route, {
        system,
        prompt,
        maxTokens: 1400,
        temperature: 0.45,
        timeoutMs: 75_000,
      })
    } catch (error) {
      const coded = error instanceof CodedError ? error : new CodedError('ai_error', `AI 起草失败：${truncate(String(error?.message || error), 160)}`, 502)
      this._recordDraftUsage(draft, resolved.route, false, coded.message)
      throw coded
    }
    let parsed
    try {
      parsed = parseDraftOutput(text, { mode: promptMode, fallbackSubject, lang })
    } catch (error) {
      const coded = error instanceof CodedError ? error : new CodedError('ai_error', 'AI 返回的草稿无法解析', 502)
      this._recordDraftUsage(draft, resolved.route, false, coded.message)
      throw coded
    }
    let actuallySubject = parsed.subject
    if (mode === 'forward') {
      actuallySubject = /^fwd:\s*/i.test(actuallySubject) ? actuallySubject : `Fwd: ${actuallySubject}`
    } else if (mode === 'reply' || mode === 'reply_all') {
      actuallySubject = normalizeEmailForReply(actuallySubject || draft.subject || '')
    }
    actuallySubject = actuallySubject.replace(/[\r\n]+/g, ' ').slice(0, MAX_SUBJECT).trim()
    const updated = this.store.updateDraft(draft.id, {
      subject: actuallySubject || fallbackSubject,
      bodyText: parsed.body,
      aiGenerated: true,
      updatedAt: nowMs(),
    })
    this._recordDraftUsage(draft, resolved.route, true, null)
    let decoratedThread = null
    if (thread) {
      const fresh = this.store.getThread(thread.id)
      const threadLabels = this.store.getLabelsForThreads([thread.id]).get(thread.id) || []
      decoratedThread = this._decorateThread(fresh, threadLabels)
    }
    return { draft: updated, thread: decoratedThread, provider: resolved.route.provider, model: resolved.route.model }
  }

  _recordDraftUsage(draft, route, ok, error) {
    try {
      this.store.recordAiUsage({
        kind: 'draft',
        accountId: draft.accountId,
        provider: route.provider,
        model: route.model,
        ok,
        error: ok ? null : truncate(error || 'unknown', 160),
      })
    } catch { /* ignore */ }
  }

  _filtersSummary(filters, warning = null) {
    const parts = []
    if (filters.q) parts.push(`关键词「${truncate(filters.q, 40)}」`)
    if (filters.from) parts.push(`发件人：${filters.from}`)
    if (Number.isFinite(filters.since)) parts.push(`从 ${dateLabel(filters.since)}`)
    if (Number.isFinite(filters.until)) parts.push(`到 ${dateLabel(filters.until)}（不含当天）`)
    if (filters.folderScope && filters.folderScope !== 'all') {
      const names = { inbox: '收件箱', archive: '归档', sent: '已发送', starred: '星标' }
      parts.push(`范围：${names[filters.folderScope] || filters.folderScope}`)
    }
    if (filters.unread) parts.push('仅未读')
    if (filters.hasAttachment) parts.push('仅有附件')
    if (filters.starred) parts.push('仅星标')
    const explanation = parts.length ? parts.join(' · ') : '当前邮箱的全部邮件'
    return warning ? `${explanation}（${warning}）` : explanation
  }

  _searchByFilters(account, filters, { usedAi = false, warning = null, provider = null, model = null } = {}) {
    const query = {
      accountId: account.id,
      view: 'search',
      q: filters.q || '',
      from: filters.from || '',
      folderScope: filters.folderScope || 'all',
      unread: Boolean(filters.unread),
      hasAttachment: Boolean(filters.hasAttachment),
      starred: Boolean(filters.starred),
      limit: 60,
      offset: 0,
    }
    if (Number.isFinite(filters.since)) query.since = filters.since
    if (Number.isFinite(filters.until)) query.until = filters.until
    const result = this.store.listThreads(query)
    return {
      threads: this._decorateThreads(result.threads),
      total: result.total,
      limit: 60,
      offset: 0,
      hasMore: result.total > 60,
      filters: {
        q: filters.q || '',
        from: filters.from || '',
        since: Number.isFinite(filters.since) ? filters.since : null,
        until: Number.isFinite(filters.until) ? filters.until : null,
        folderScope: filters.folderScope || 'all',
        unread: Boolean(filters.unread),
        hasAttachment: Boolean(filters.hasAttachment),
        starred: Boolean(filters.starred),
      },
      usedAi,
      explanation: this._filtersSummary(filters, warning),
      warning,
      provider: usedAi ? provider : null,
      model: usedAi ? model : null,
      counts: this.store.getCounts(account.id),
    }
  }

  async searchWithAi({ accountId, query, lang = 'zh' }) {
    const account = this._requireAccount(accountId)
    const text = String(query || '').trim()
    if (!text) throw new CodedError('bad_query', '请输入要搜索的内容，例如「上周王敏发来的未读邮件」', 400)
    if (text.length > 500) throw new CodedError('bad_query', '搜索语句过长，请控制在 500 字以内', 400)
    const fallbackFilters = {
      q: truncate(text, 240),
      from: '',
      since: null,
      until: null,
      folderScope: 'all',
      unread: false,
      hasAttachment: false,
      starred: false,
    }
    const resolved = await this._resolveAiRoute()
    if (!resolved) {
      return this._searchByFilters(account, fallbackFilters, { usedAi: false, warning: '未配置 AI 模型，已按关键词搜索' })
    }
    let filters
    try {
      filters = await interpretSearchWithAi({
        llm: resolved.llm,
        route: resolved.route,
        query: text,
        lang: lang === 'en' ? 'en' : 'zh',
        timezone: 'Asia/Shanghai',
      })
    } catch (error) {
      try {
        this.store.recordAiUsage({
          kind: 'search',
          accountId: account.id,
          provider: resolved.route.provider,
          model: resolved.route.model,
          ok: false,
          error: truncate(String(error?.message || error), 160),
        })
      } catch { /* ignore */ }
      return this._searchByFilters(account, fallbackFilters, { usedAi: false, warning: 'AI 搜索解析暂时不可用，已按关键词搜索' })
    }
    try {
      this.store.recordAiUsage({
        kind: 'search',
        accountId: account.id,
        provider: resolved.route.provider,
        model: resolved.route.model,
        ok: true,
        error: null,
      })
    } catch { /* ignore */ }
    return this._searchByFilters(account, filters, { usedAi: true, provider: resolved.route.provider, model: resolved.route.model })
  }

  getAiUsage(sinceMs = null) {
    return this.store.getAiUsage(Number.isFinite(Number(sinceMs)) ? Number(sinceMs) : nowMs())
  }

  // ------------------------------------------------------------------ corrections / focus / organize

  setManualBucket(threadId, bucket, { reason = 'user correction' } = {}) {
    const thread = this._requireThread(threadId)
    if (bucket !== null && bucket !== undefined && !BUCKETS.has(bucket)) {
      throw new CodedError('bad_bucket', '不支持的分组', 400)
    }
    const next = bucket ?? null
    const previous = thread.manualBucket || thread.aiBucket || null
    this.store.updateThread(threadId, { manualBucket: next, updatedAt: nowMs() })
    if (previous !== next) {
      this.store.addCorrection({ accountId: thread.accountId, threadId, kind: 'bucket', previous, next, reason })
    }
    const labels = this.store.getLabelsForThreads([thread.id]).get(thread.id) || []
    return { thread: this._decorateThread(this.store.getThread(threadId), labels) }
  }

  setNeedsReplyOverride(threadId, value, { reason = 'user correction' } = {}) {
    const thread = this._requireThread(threadId)
    if (![null, undefined, 'yes', 'no'].includes(value)) throw new CodedError('bad_value', '需要回复的取值只能是 yes、no 或清除', 400)
    const next = value ?? null
    const previous = thread.effectiveNeedsReply
    this.store.updateThread(threadId, { needsReplyOverride: next, updatedAt: nowMs() })
    if (previous !== (next === 'yes' ? true : next === 'no' ? false : thread.aiNeedsReply)) {
      this.store.addCorrection({ accountId: thread.accountId, threadId, kind: 'needs_reply', previous, next, reason })
    }
    const labels = this.store.getLabelsForThreads([thread.id]).get(thread.id) || []
    return { thread: this._decorateThread(this.store.getThread(threadId), labels) }
  }

  setFocusDone(threadId, done = true, { actor = 'user' } = {}) {
    const thread = this._requireThread(threadId)
    this.store.updateThread(threadId, { focusDone: Boolean(done), updatedAt: nowMs() })
    const labels = this.store.getLabelsForThreads([thread.id]).get(thread.id) || []
    return { thread: this._decorateThread(this.store.getThread(threadId), labels) }
  }

  _undoLabel(action) {
    const map = {
      archive: '归档', unarchive: '移回收件箱', restore: '恢复邮件', trash: '移入垃圾箱',
      star: '加星标', unstar: '取消星标', mark_read: '标为已读', mark_unread: '标为未读',
      label: '加标签', unlabel: '移除标签', focus_done: '完成焦点项', focus_undo: '恢复焦点项',
    }
    return map[action] || action
  }

  createLabel({ accountId, name, color = null } = {}) {
    const account = this._requireAccount(accountId)
    const clean = String(name || '').trim()
    if (!clean) throw new CodedError('bad_label', '请输入标签名称', 400)
    if (clean.length > 40) throw new CodedError('bad_label', '标签名称不能超过 40 个字符', 400)
    const safeColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null
    const existing = this.store.listLabels(account.id).find(label => label.name.toLowerCase() === clean.toLowerCase())
    let label
    if (existing) {
      if (safeColor && safeColor.toLowerCase() !== String(existing.color || '').toLowerCase()) {
        this.store.setLabelColor(existing.id, safeColor)
        label = { ...existing, color: safeColor }
      } else {
        label = existing
      }
    } else {
      label = this.store.ensureLabel(account.id, clean, safeColor)
    }
    return { label, labels: this.store.listLabels(account.id) }
  }

  async organizeThreads({ threadIds, action, label = '', actor = 'user', lang = 'zh' } = {}) {
    const actionName = String(action || '')
    if (!ORGANIZE_ACTIONS.has(actionName)) throw new CodedError('bad_action', '不支持的整理操作', 400)
    if (!Array.isArray(threadIds) || !threadIds.length) throw new CodedError('bad_request', '请选择至少一个邮件线程', 400)
    const ids = [...new Set(threadIds.map(String).filter(Boolean))]
    if (ids.length > MAX_ORGANIZE_THREADS) {
      throw new CodedError('too_many_threads', `一次最多整理 ${MAX_ORGANIZE_THREADS} 个邮件线程，请分批操作。`, 400)
    }
    const threads = ids.map(id => this._requireThread(id))
    const accountIds = [...new Set(threads.map(thread => thread.accountId))]
    if (accountIds.length !== 1) throw new CodedError('bad_request', '一次只能整理同一个邮箱账户下的邮件', 400)
    const account = this._requireAccount(accountIds[0])
    const labelName = String(label || '').trim().slice(0, 40)
    if ((actionName === 'label' || actionName === 'unlabel') && !labelName) {
      throw new CodedError('bad_label', '请提供标签名称', 400)
    }
    let labelRecord = null
    if (actionName === 'label') labelRecord = this.store.ensureLabel(account.id, labelName)
    if (actionName === 'unlabel') {
      labelRecord = this.store.listLabels(account.id).find(item => item.name.toLowerCase() === labelName.toLowerCase()) || null
    }
    const now = nowMs()
    const items = []
    const warnings = []
    let remoteMessagesForMove = []
    let moveFrom = null
    let moveTo = null
    // First apply local, reversible changes and capture an exact before-image.
    for (const thread of threads) {
      const isInboxThread = thread.folder === 'inbox'
      switch (actionName) {
        case 'archive': {
          if (thread.folder === 'archive') break
          if (thread.folder === 'trash') throw new CodedError('bad_state', '垃圾箱中的邮件不能直接归档，请先恢复。', 409)
          items.push({
            threadId: thread.id,
            beforeFolder: thread.folder,
            beforePrevFolder: thread.prevFolder || null,
            afterFolder: 'archive',
            messages: this.store.listMessages(thread.id).map(message => ({ id: message.id, messageId: message.messageId, remoteUid: message.remoteUid, remoteFolder: message.remoteFolder })),
            remoteMoved: false,
          })
          this.store.updateThread(thread.id, { folder: 'archive', prevFolder: isInboxThread ? 'inbox' : thread.prevFolder || null, updatedAt: now })
          remoteMessagesForMove.push(...this.store.listMessages(thread.id)); moveFrom = moveFrom || thread.folder; moveTo = 'archive'
          break
        }
        case 'unarchive':
        case 'restore': {
          if (thread.folder === 'inbox') break
          if (!['archive', 'trash', 'spam'].includes(thread.folder)) throw new CodedError('bad_state', '当前文件夹中的邮件不能恢复。', 409)
          items.push({
            threadId: thread.id,
            beforeFolder: thread.folder,
            beforePrevFolder: thread.prevFolder || null,
            afterFolder: 'inbox',
            messages: this.store.listMessages(thread.id).map(message => ({ id: message.id, messageId: message.messageId, remoteUid: message.remoteUid, remoteFolder: message.remoteFolder })),
            remoteMoved: false,
          })
          this.store.updateThread(thread.id, { folder: 'inbox', prevFolder: isInboxThread ? null : thread.folder, updatedAt: now })
          remoteMessagesForMove.push(...this.store.listMessages(thread.id)); moveFrom = moveFrom || thread.folder; moveTo = 'inbox'
          break
        }
        case 'trash': {
          if (thread.folder === 'trash') break
          const beforeFolder = thread.folder
          items.push({
            threadId: thread.id,
            beforeFolder,
            beforePrevFolder: thread.prevFolder || null,
            afterFolder: 'trash',
            messages: this.store.listMessages(thread.id).map(message => ({ id: message.id, messageId: message.messageId, remoteUid: message.remoteUid, remoteFolder: message.remoteFolder })),
            remoteMoved: false,
          })
          this.store.updateThread(thread.id, { folder: 'trash', prevFolder: beforeFolder, updatedAt: now })
          remoteMessagesForMove.push(...this.store.listMessages(thread.id)); moveFrom = moveFrom || beforeFolder; moveTo = 'trash'
          break
        }
        case 'star':
        case 'unstar': {
          const want = actionName === 'star'
          if (Boolean(thread.starred) === want) break
          items.push({ threadId: thread.id, beforeStarred: Boolean(thread.starred), afterStarred: want })
          this.store.updateThread(thread.id, { starred: want, updatedAt: now })
          break
        }
        case 'mark_read':
        case 'mark_unread': {
          const want = actionName === 'mark_read'
          const messages = this.store.listMessages(thread.id)
          const inbound = messages.filter(message => message.direction === 'in')
          const changed = []
          for (const message of inbound) {
            if (message.seen !== want) changed.push({ id: message.id, seenBefore: Boolean(message.seen), seenAfter: want })
          }
          if (!changed.length) break
          for (const change of changed) this.store.updateMessage(change.id, { seen: change.seenAfter })
          this.store.recomputeThread(thread.id)
          items.push({ threadId: thread.id, changed })
          break
        }
        case 'label': {
          const current = this.store.getThreadLabelIds(thread.id)
          if (current.includes(labelRecord.id)) break
          const after = [...current, labelRecord.id]
          this.store.setThreadLabels(thread.id, after)
          items.push({ threadId: thread.id, beforeLabelIds: current, afterLabelIds: after })
          break
        }
        case 'unlabel': {
          const current = this.store.getThreadLabelIds(thread.id)
          const before = current
          if (!labelRecord) break
          if (!current.includes(labelRecord.id)) break
          const after = current.filter(id => id !== labelRecord.id)
          this.store.setThreadLabels(thread.id, after)
          items.push({ threadId: thread.id, beforeLabelIds: before, afterLabelIds: after })
          break
        }
        case 'focus_done':
        case 'focus_undo': {
          const want = actionName === 'focus_done'
          if (Boolean(thread.focusDone) === want) break
          items.push({ threadId: thread.id, beforeFocusDone: Boolean(thread.focusDone), afterFocusDone: want })
          this.store.updateThread(thread.id, { focusDone: want, updatedAt: now })
          break
        }
        default:
          break
      }
    }
    if (!items.length) {
      return { batchId: null, action: actionName, changed: 0, items: [], warnings: [], message: '所选邮件已处于目标状态，无需变更。' }
    }
    // Best-effort remote synchronization for real IMAP accounts.
    const password = account.isDemo ? null : await this._getPassword(account.id).catch(() => null)
    const credentialMissing = !account.isDemo && !password
    if (!account.isDemo) {
      if (actionName === 'archive' || actionName === 'unarchive' || actionName === 'restore' || actionName === 'trash') {
        const remoteCandidates = remoteMessagesForMove.filter(message => message.remoteUid != null)
        if (remoteCandidates.length) {
          if (!password) warnings.push('邮箱凭证不可用，本次整理仅保存在本机；重新连接邮箱后再同步。')
          else {
            const result = await remoteMove(account, password, remoteCandidates, moveFrom, moveTo)
            if (result.ok) {
              for (const item of items) item.remoteMoved = true
              const movedIds = new Set(remoteCandidates.map(message => message.id))
              for (const message of remoteCandidates) {
                if (movedIds.has(message.id)) this.store.updateMessage(message.id, { remoteUid: null, remoteFolder: null })
              }
            } else if (result.error !== 'no_remote_uid') {
              warnings.push('服务器文件夹移动未完成，变更已保存在本机；下次同步时可能重新对齐服务器状态。')
            }
          }
        }
      } else if (actionName === 'star' || actionName === 'unstar') {
        const messages = this.store.listMessages(threads[0].id).concat(...threads.slice(1).map(thread => this.store.listMessages(thread.id)))
        const remoteCandidates = messages.filter(message => message.remoteUid != null)
        if (remoteCandidates.length) {
          if (!password) warnings.push('邮箱凭证不可用，星标变更仅保存在本机。')
          else {
            const result = await remoteSetFlags(account, password, remoteCandidates, { starred: actionName === 'star' })
            if (!result.ok && result.error !== 'no_remote_uid') warnings.push('服务器星标同步未完成，本地星标已更新。')
          }
        }
      } else if (actionName === 'mark_read' || actionName === 'mark_unread') {
        for (const item of items) {
          const messages = this.store.listMessages(item.threadId)
          const changedIds = new Set(item.changed.map(change => change.id))
          const remoteCandidates = messages.filter(message => changedIds.has(message.id) && message.remoteUid != null)
          if (!remoteCandidates.length) continue
          if (!password) { warnings.push('邮箱凭证不可用，已读状态仅保存在本机。'); break }
          const result = await remoteSetFlags(account, password, remoteCandidates, { seen: actionName === 'mark_read' })
          if (!result.ok && result.error !== 'no_remote_uid') { warnings.push('服务器已读状态同步未完成，本地状态已更新。'); break }
        }
      }
    } else if (credentialMissing) {
      warnings.push('未能读取邮箱凭证，变更仅保存在本机。')
    }
    const count = items.length
    const labelPart = labelName ? `「${labelName}」` : ''
    const labelText = `${this._undoLabel(actionName)} ${count} 个线程${labelPart ? `（${labelPart}）` : ''}`
    const snapshotType = actionName === 'archive' || actionName === 'unarchive' || actionName === 'restore' || actionName === 'trash'
      ? 'folder'
      : actionName === 'star' || actionName === 'unstar'
        ? 'star'
        : actionName === 'mark_read' || actionName === 'mark_unread'
          ? 'read'
          : actionName === 'label' || actionName === 'unlabel'
            ? 'labels'
            : 'focus'
    const batch = this.store.createUndoBatch({
      id: newId('undo'),
      accountId: account.id,
      actor: actor === 'agent' ? 'agent' : 'user',
      action: actionName,
      label: labelText,
      snapshot: { type: snapshotType, action: actionName, items },
      createdAt: nowMs(),
      expiresAt: nowMs() + UNDO_TTL_MS,
    })
    return {
      batchId: batch.id,
      action: actionName,
      changed: count,
      items: items.map(item => ({ threadId: item.threadId })),
      warnings,
      expiresAt: batch.expiresAt,
      label: batch.label,
    }
  }

  async undoBatch({ batchId = null, actor = null } = {}) {
    let batch
    if (batchId) {
      batch = this.store.getUndoBatch(batchId)
      if (!batch) throw new CodedError('not_found', '找不到这次操作记录', 404)
    } else {
      const candidates = this.store.listUndoBatches({ limit: 50, onlyAvailable: true, actor: actor || null })
      batch = candidates[0] || null
      if (!batch) throw new CodedError('nothing_to_undo', '没有可撤销的操作（撤销有效期为 24 小时）。', 400)
    }
    if (batch.undoneAt) throw new CodedError('already_undone', '这次操作已经撤销过了。', 409)
    if (batch.expiresAt <= nowMs()) {
      this.store.markUndoDone(batch.id, 'expired')
      throw new CodedError('undo_expired', '这次操作的撤销有效期已过（24 小时）。', 410)
    }
    const account = this._requireAccount(batch.accountId)
    const snapshot = batch.snapshot || {}
    const items = Array.isArray(snapshot.items) ? snapshot.items : []
    const warnings = []
    let restored = 0
    const password = account.isDemo ? null : await this._getPassword(account.id).catch(() => null)
    const type = snapshot.type
    for (const item of items) {
      try {
        if (type === 'folder') {
          this.store.updateThread(item.threadId, {
            folder: item.beforeFolder,
            prevFolder: item.beforePrevFolder ?? null,
            updatedAt: nowMs(),
          })
          restored += 1
          if (!account.isDemo && item.remoteMoved) {
            const candidates = (item.messages || []).filter(message => message.messageId && message.remoteUid != null)
            if (candidates.length && password) {
              const result = await remoteMoveByMessageIds(account, password, candidates.map(message => message.messageId), item.afterFolder, item.beforeFolder)
              if (!result.ok) warnings.push('本地文件夹已恢复，但服务器上的移动未能自动还原，可能需要到网页邮箱手动移回。')
            } else if (candidates.length && !password) {
              warnings.push('本地文件夹已恢复；邮箱凭证不可用，未同步服务器状态。')
            }
          }
        } else if (type === 'star') {
          this.store.updateThread(item.threadId, { starred: Boolean(item.beforeStarred), updatedAt: nowMs() })
          restored += 1
          if (!account.isDemo) {
            const messages = this.store.listMessages(item.threadId).filter(message => message.remoteUid != null)
            if (messages.length) {
              if (!password) warnings.push('本地星标已恢复；邮箱凭证不可用，未同步服务器状态。')
              else {
                const result = await remoteSetFlags(account, password, messages, { starred: Boolean(item.beforeStarred) })
                if (!result.ok && result.error !== 'no_remote_uid') warnings.push('本地星标已恢复，但服务器星标未能自动还原。')
              }
            }
          }
        } else if (type === 'read') {
          const changed = Array.isArray(item.changed) ? item.changed : []
          for (const change of changed) this.store.updateMessage(change.id, { seen: Boolean(change.seenBefore) })
          this.store.recomputeThread(item.threadId)
          restored += 1
          if (!account.isDemo) {
            const changedRemote = []
            for (const change of changed) {
              try {
                const message = this.store.getMessage(change.id)
                if (message && message.remoteUid != null) changedRemote.push({ message, seenBefore: Boolean(change.seenBefore) })
              } catch { /* ignore */ }
            }
            if (changedRemote.length) {
              if (!password) warnings.push('本地已读状态已恢复；邮箱凭证不可用，未同步服务器状态。')
              else {
                for (const wantSeen of [true, false]) {
                  const group = changedRemote.filter(entry => entry.seenBefore === wantSeen).map(entry => entry.message)
                  if (!group.length) continue
                  const result = await remoteSetFlags(account, password, group, { seen: wantSeen })
                  if (!result.ok && result.error !== 'no_remote_uid') { warnings.push('本地已读状态已恢复，但服务器状态未能完全还原。'); break }
                }
              }
            }
          }
        } else if (type === 'labels') {
          if (Array.isArray(item.beforeLabelIds)) {
            this.store.setThreadLabels(item.threadId, item.beforeLabelIds)
            restored += 1
          }
        } else if (type === 'focus') {
          this.store.updateThread(item.threadId, { focusDone: Boolean(item.beforeFocusDone), updatedAt: nowMs() })
          restored += 1
        } else {
          warnings.push('存在无法识别的操作记录，未执行还原。')
        }
      } catch (error) {
        warnings.push(`有 1 个线程未能还原：${truncate(String(error?.message || error), 100)}`)
      }
    }
    this.store.markUndoDone(batch.id, actor === 'agent' ? 'agent' : 'user')
    return {
      batchId: batch.id,
      ok: warnings.length === 0,
      restored,
      warnings,
      label: batch.label,
    }
  }

  // ------------------------------------------------------------------ bootstrap

  async getBootstrap(options = {}) {
    const accounts = await this.listAccounts()
    const settings = this.getSettings()
    const requested = options?.accountId ? accounts.find(account => account.id === options.accountId) : null
    const selected = requested || accounts.find(account => !account.isDemo) || accounts[0] || null
    const selectedAccountId = selected?.id || null
    const initialView = settings.aiAutoAnalyze ? 'focus' : 'inbox'
    let threads = []
    let total = 0
    let hasMore = false
    let counts = zeroCounts()
    let labels = []
    let undoBatches = []
    let activity = []
    if (selected) {
      const list = this.listThreads({ accountId: selected.id, view: initialView, limit: 30 })
      threads = list.threads
      total = list.total
      hasMore = list.hasMore
      counts = list.counts
      labels = this.store.listLabels(selected.id)
      const now = nowMs()
      activity = this.store.listUndoBatches({ limit: 20 }).map(batch => this._publicBatch(batch))
      undoBatches = activity.filter(batch => batch.available && batch.expiresAt > now)
    }
    const ai = await this.getAiState({ accountId: selectedAccountId, settings })
    return {
      accounts,
      selectedAccountId,
      initialView,
      settings,
      threads,
      total,
      limit: 30,
      offset: 0,
      hasMore,
      counts,
      labels,
      undoBatches,
      activity,
      ai,
      serverTime: nowMs(),
    }
  }

  /// Used by tests to close the timer/database cleanly.
  close() {
    this.stop()
  }
}

import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import {
  AI_PROMPT_VERSION,
  CodedError,
  cleanMessageId,
  displaySubject,
  formatAddressList,
  htmlToText,
  iso,
  newId,
  normaliseReferenceList,
  nowMs,
  sanitiseEmailHtml,
  sha256,
  subjectKey,
  textToHtml,
  truncate,
  isEmail,
} from './util.js'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_FETCH_PER_SYNC = 150
const FETCH_BATCH_SIZE = 20
const MAX_RAW_BYTES = 25 * 1024 * 1024
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024

function folderMatch(list, special, pattern, fallback = null) {
  const want = special.toLowerCase()
  const bySpecial = list.find(m => String(m.specialUse || '').toLowerCase() === want)
  if (bySpecial) return bySpecial.path
  const byName = list.find(m => pattern.test(String(m.path || '')))
  if (byName) return byName.path
  const byFallback = fallback ? list.find(m => String(m.path || '').toLowerCase() === fallback.toLowerCase()) : null
  return byFallback ? byFallback.path : fallback
}

export function resolveFoldersFromList(list) {
  const arr = Array.isArray(list) ? list : []
  const inbox = arr.find(m => String(m.path || '').toUpperCase() === 'INBOX')?.path
    || folderMatch(arr, '\\Inbox', /^inbox$/i, 'INBOX')
  return {
    inbox: inbox || 'INBOX',
    sent: folderMatch(arr, '\\Sent', /(?:^|[./])sent(?=$|[./])|已发送/i),
    trash: folderMatch(arr, '\\Trash', /trash|deleted|已删除|垃圾箱|廢件/i),
    archive: folderMatch(arr, '\\Archive', /archive|归档|封存/i),
    drafts: folderMatch(arr, '\\Drafts', /drafts?|草稿/i),
  }
}

export function resolveStoredFolders(account) {
  const stored = account && typeof account.folders === 'object' && account.folders ? account.folders : {}
  return {
    inbox: stored.inbox || 'INBOX',
    sent: stored.sent || null,
    trash: stored.trash || null,
    archive: stored.archive || null,
    drafts: stored.drafts || null,
  }
}

export function localFolderToRemote(account, localFolder) {
  const folders = resolveStoredFolders(account)
  return folders[localFolder] || null
}

export async function withImap(account, password, fn, options = {}) {
  if (!account?.imapHost) throw new CodedError('imap_not_configured', '该账户尚未配置 IMAP 服务器', 400)
  if (!password) throw new CodedError('imap_no_password', '未找到该账户的邮箱授权码，请到设置中重新保存', 400)
  const client = new ImapFlow({
    host: account.imapHost,
    port: Number(account.imapPort) || (account.imapSecure ? 993 : 143),
    secure: account.imapSecure !== false,
    auth: { user: account.username || account.email, pass: password },
    logger: false,
    socketTimeout: options.socketTimeout || 120000,
    greetingTimeout: options.greetingTimeout || 20000,
  })
  // ImapFlow emits 'error' for connection level failures. Keep a listener so
  // an unexpected socket close does not surface as an unhandled EventEmitter error.
  let lastError = null
  client.on('error', error => {
    lastError = error
  })
  try {
    await client.connect()
    return await fn(client)
  } catch (error) {
    if (lastError && !error?.message) throw lastError
    throw error
  } finally {
    try {
      if (client.usable) await client.logout()
      else client.close()
    } catch {
      try { client.close() } catch { /* ignore */ }
    }
  }
}

export async function verifyImap(account, password, options = {}) {
  return withImap(account, password, async client => {
    const list = await client.list()
    return { folders: resolveFoldersFromList(list), folderCount: Array.isArray(list) ? list.length : 0 }
  }, options)
}

function headerValue(headers, name) {
  if (!headers) return ''
  const value = typeof headers.get === 'function' ? headers.get(name) : headers[name]
  if (value === undefined || value === null) return ''
  if (Array.isArray(value)) return headerValue({ get: () => value[0] }, 'x')
  if (typeof value === 'object') return String(value.text || value.value || '')
  return String(value)
}

function detectBulk(headers, senderEmail) {
  const unsub = headerValue(headers, 'list-unsubscribe').trim()
  if (unsub) return true
  const precedence = headerValue(headers, 'precedence').trim().toLowerCase()
  if (['bulk', 'list', 'junk'].includes(precedence)) return true
  const auto = headerValue(headers, 'auto-submitted').trim().toLowerCase()
  if (auto && auto !== 'no') return true
  if (/^(?:no-?reply|do-?not-?reply|mailer-daemon|bounces?|notifications?)@/i.test(senderEmail || '')) return true
  return false
}

function mapAddresses(input) {
  const list = Array.isArray(input?.value) ? input.value : Array.isArray(input) ? input : []
  const out = []
  const seen = new Set()
  for (const entry of list) {
    const email = String(entry?.address || '').trim().toLowerCase()
    if (!email || seen.has(email)) continue
    seen.add(email)
    out.push({ name: truncate(String(entry?.name || '').trim(), 80), email })
  }
  return out
}

function parseReferences(parsed) {
  const refs = new Set()
  for (const id of normaliseReferenceList(parsed.references || [])) refs.add(id)
  for (const id of normaliseReferenceList(parsed.inReplyTo || [])) refs.add(id)
  return [...refs]
}

export function normaliseParsedMail(parsed, { account, uid, folder, direction, rawSize }) {
  const selfEmail = String(account.email || '').toLowerCase()
  const fromList = mapAddresses(parsed.from)
  const sender = fromList[0] || { name: '', email: selfEmail }
  const to = mapAddresses(parsed.to)
  const cc = mapAddresses(parsed.cc)
  const bcc = mapAddresses(parsed.bcc)
  const references = parseReferences(parsed)
  const messageId = cleanMessageId(parsed.messageId)
    || `dsh-${sha256(`${account.id}:${folder}:${uid}`).slice(0, 32)}@local.dsh`
  const date = parsed.date instanceof Date && !Number.isNaN(parsed.date.getTime())
    ? parsed.date.getTime()
    : (typeof parsed.date === 'number' ? parsed.date : nowMs())
  const subject = truncate(displaySubject(parsed.subject || ''), 300) || '（无主题）'
  const rawText = String(parsed.text || (parsed.html ? htmlToText(parsed.html) : '') || '').replace(/\r\n?/g, '\n').trim()
  const rawHtmlInput = parsed.html || (rawText ? textToHtml(rawText) : '')
  const storedHtml = rawHtmlInput ? sanitiseEmailHtml(rawHtmlInput, { allowImages: true }).html : null
  const textForSearch = truncate(rawText, 200000)
  const senderBulk = detectBulk(parsed.headers, sender.email)
  const attachments = []
  for (const att of parsed.attachments || []) {
    const content = att.content instanceof Buffer ? att.content : Buffer.from(att.content || '')
    if (content.length > MAX_ATTACHMENT_BYTES) {
      attachments.push({
        skipped: true,
        filename: String(att.filename || 'attachment'),
        contentType: att.contentType || 'application/octet-stream',
        size: content.length,
        content: null,
      })
      continue
    }
    attachments.push({
      id: newId('att'),
      filename: String(att.filename || '附件').trim() || '附件',
      contentType: att.contentType || 'application/octet-stream',
      size: content.length,
      content,
      contentId: att.contentId ? String(att.contentId).replace(/^<|>$/g, '') : null,
      isInline: att.contentDisposition === 'inline' || !!att.related,
    })
  }
  return {
    messageId,
    inReplyTo: cleanMessageId(parsed.inReplyTo),
    references,
    subject,
    sender,
    replyTo: mapAddresses(parsed.replyTo),
    to,
    cc,
    bcc,
    date,
    seen: direction === 'out',
    direction,
    snippet: truncate(textForSearch || htmlToText(storedHtml || ''), 300),
    bodyText: textForSearch,
    bodyHtml: storedHtml,
    hasAttachments: attachments.length > 0,
    isBulk: senderBulk,
    rawSize: rawSize || 0,
    flags: [],
    remoteUid: uid ?? null,
    remoteFolder: folder || null,
    attachments,
  }
}

function threadForParsed(store, account, parsed) {
  const refs = [...(parsed.references || []), parsed.inReplyTo].filter(Boolean)
  let threadId = store.findThreadByReferences(account.id, refs)
  if (!threadId) threadId = store.findThreadBySubject(account.id, subjectKey(parsed.subject), parsed.date)
  let created = false
  let thread = threadId ? store.getThread(threadId) : null
  if (!thread) {
    thread = store.createThread({
      accountId: account.id,
      subject: parsed.subject,
      folder: parsed.direction === 'out' ? 'sent' : 'inbox',
      latestAt: parsed.date,
      firstAt: parsed.date,
      starred: false,
    })
    threadId = thread.id
    created = true
  }
  return { threadId, thread, created }
}

function persistParsedMessage(store, account, parsed) {
  const { threadId, thread, created } = threadForParsed(store, account, parsed)
  const message = {
    ...parsed,
    id: newId('msg'),
    threadId,
    accountId: account.id,
  }
  // A Message-ID is normally globally unique. When the same mail shows up in
  // both INBOX and a label folder, the UNIQUE constraint makes this a cheap
  // dedupe; we still fill in missing remote references for later operations.
  const inserted = store.insertMessage(message)
  if (!inserted) {
    const existing = store.findMessageByMessageId(account.id, parsed.messageId)
    if (existing && existing.remoteUid == null && parsed.remoteUid != null) {
      store.updateMessage(existing.id, { remoteUid: parsed.remoteUid, remoteFolder: parsed.remoteFolder })
    }
    return { inserted: false, threadId: existing?.threadId || threadId }
  }
  for (const att of parsed.attachments || []) {
    if (att.skipped) continue
    store.insertAttachment({
      ...att,
      messageId: message.id,
      threadId,
      accountId: account.id,
    })
  }
  if (!created) {
    const movesToInbox = parsed.direction === 'in' && thread && ['sent', 'archive'].includes(thread.folder)
    const patch = {}
    if (movesToInbox) {
      patch.folder = 'inbox'
      patch.prevFolder = null
    }
    if (thread && thread.aiStatus && thread.aiStatus !== 'none') patch.aiStatus = 'stale'
    if (Object.keys(patch).length) store.updateThread(threadId, patch)
  }
  store.recomputeThread(threadId)
  return { inserted: true, threadId }
}

export async function syncImap(store, account, password, { windowDays = 90, onProgress } = {}) {
  if (!account?.imapHost) throw new CodedError('imap_not_configured', '该账户尚未配置 IMAP 服务器', 400)
  if (!password) throw new CodedError('imap_no_password', '未找到该账户的邮箱授权码，请到设置中重新保存授权码', 400)
  if (account.isDemo) throw new CodedError('demo_account', '演示账户不支持同步', 400)
  const startedAt = nowMs()
  const summary = {
    fetched: 0,
    inserted: 0,
    duplicates: 0,
    skipped: 0,
    errors: [],
    warnings: [],
    folders: null,
    lastSyncAt: startedAt,
  }
  const report = progress => {
    try { onProgress?.(progress) } catch { /* progress must never break sync */ }
  }
  report({ phase: 'connecting', message: '正在连接 IMAP 服务器…' })
  await withImap(account, password, async client => {
    report({ phase: 'listing', message: '正在读取邮箱文件夹…' })
    let list = []
    try {
      list = await client.list()
    } catch {
      list = []
    }
    const folders = resolveFoldersFromList(list)
    summary.folders = folders
    store.updateAccount(account.id, { folders })
    if (!folders.sent) summary.warnings.push('未找到“已发送”文件夹，已发送邮件仅保存在本地。')
    if (!folders.trash) summary.warnings.push('未找到垃圾箱文件夹，删除操作将仅在本机生效。')
    if (!folders.archive) summary.warnings.push('未找到归档文件夹，归档操作将仅在本机生效。')

    const syncOne = async (kind) => {
      const path = folders[kind]
      if (!path) return
      if (kind === 'sent' && path === folders.inbox) return
      let lock
      try {
        lock = await client.getMailboxLock(path)
      } catch (error) {
        summary.warnings.push(`无法打开 ${kind === 'sent' ? '已发送' : '收件箱'} 文件夹：${String(error?.message || error).slice(0, 160)}`)
        return
      }
      try {
        const uidValidity = String(client.mailbox?.uidValidity ?? '')
        const previousValidity = kind === 'sent' ? account.sentUidValidity : account.uidValidity
        const previousUid = kind === 'sent' ? (account.sentLastUid || 0) : (account.lastUid || 0)
        const validityChanged = !!previousValidity && uidValidity !== previousValidity
        const incremental = !validityChanged && previousUid > 0
        let uids = []
        try {
          const query = incremental
            ? { all: true }
            : (Number(windowDays) > 0 ? { since: new Date(nowMs() - Number(windowDays) * DAY_MS) } : { all: true })
          const found = await client.search(query, { uid: true })
          uids = Array.isArray(found) ? found.filter(uid => Number.isFinite(uid)) : []
        } catch (error) {
          summary.errors.push({ folder: path, message: `搜索邮件失败：${String(error?.message || error).slice(0, 160)}` })
          return
        }
        if (incremental) uids = uids.filter(uid => uid > previousUid).sort((a, b) => a - b).slice(0, MAX_FETCH_PER_SYNC)
        else uids = uids.sort((a, b) => b - a).slice(0, MAX_FETCH_PER_SYNC).sort((a, b) => a - b)
        if (uids.length > MAX_FETCH_PER_SYNC) uids = uids.slice(-MAX_FETCH_PER_SYNC)
        let maxUid = previousUid
        report({ phase: kind === 'sent' ? 'syncing-sent' : 'syncing', folder: path, done: 0, total: uids.length, message: kind === 'sent' ? '正在同步已发送邮件…' : '正在同步收件箱…' })
        for (let offset = 0; offset < uids.length; offset += FETCH_BATCH_SIZE) {
          const batch = uids.slice(offset, offset + FETCH_BATCH_SIZE)
          try {
            for await (const raw of client.fetch(batch, { uid: true, source: true, flags: true, internalDate: true }, { uid: true })) {
              if (!raw || raw.uid == null || raw.uid < Math.min(...batch) || raw.uid > Math.max(...batch)) continue
              if (Number(raw.uid) > maxUid) maxUid = Number(raw.uid)
              summary.fetched += 1
              if (!raw.source) { summary.skipped += 1; continue }
              if (raw.source.length > MAX_RAW_BYTES) {
                summary.skipped += 1
                summary.warnings.push(`跳过超大邮件（UID ${raw.uid}，约 ${Math.round(raw.source.length / 1024 / 1024)} MB）`)
                continue
              }
              let parsed
              try {
                const email = await simpleParser(raw.source, { skipHtmlToText: false, skipTextToHtml: false, skipImageLinks: true })
                parsed = normaliseParsedMail(email, {
                  account,
                  uid: raw.uid,
                  folder: path,
                  direction: kind === 'sent' ? 'out' : 'in',
                  rawSize: raw.source.length,
                })
                const flags = raw.flags instanceof Set ? [...raw.flags] : []
                parsed.flags = flags
                parsed.seen = parsed.direction === 'out' || flags.some(f => String(f).toLowerCase() === '\\seen')
                parsed.isBulk = kind === 'sent' ? false : parsed.isBulk
              } catch (error) {
                summary.skipped += 1
                summary.errors.push({ folder: path, uid: raw.uid, message: `解析邮件失败：${String(error?.message || error).slice(0, 120)}` })
                continue
              }
              try {
                const result = persistParsedMessage(store, account, parsed)
                if (result.inserted) summary.inserted += 1
                else summary.duplicates += 1
              } catch (error) {
                summary.skipped += 1
                summary.errors.push({ folder: path, uid: raw.uid, message: `保存邮件失败：${String(error?.message || error).slice(0, 120)}` })
              }
            }
          } catch (error) {
            summary.errors.push({ folder: path, message: `读取邮件失败：${String(error?.message || error).slice(0, 160)}` })
            break
          }
          report({
            phase: kind === 'sent' ? 'syncing-sent' : 'syncing',
            folder: path,
            done: Math.min(uids.length, offset + batch.length),
            total: uids.length,
            message: kind === 'sent' ? '正在同步已发送邮件…' : '正在同步收件箱…',
          })
        }
        // If there were no new messages, keep the previous cursor unless the
        // server's UIDVALIDITY changed.
        const nextUid = uids.length ? Math.max(maxUid, uids[uids.length - 1]) : (validityChanged ? 0 : previousUid)
        const patch = kind === 'sent'
          ? { sentLastUid: nextUid, sentUidValidity: uidValidity, sentMailbox: path }
          : { lastUid: nextUid, uidValidity }
        store.updateAccount(account.id, patch)
        account = { ...account, ...patch, folders }
      } finally {
        try { lock.release() } catch { /* ignore */ }
      }
    }

    await syncOne('inbox')
    await syncOne('sent')
    const patch = { lastSyncAt: startedAt, folders }
    store.updateAccount(account.id, patch)
  }, { socketTimeout: 180000 })
  report({ phase: 'done', message: '同步完成' })
  summary.elapsedMs = nowMs() - startedAt
  return summary
}

function uidGroups(messages, account, localFolder) {
  const groups = new Map()
  for (const message of messages || []) {
    if (message.remoteUid == null) continue
    const remoteFolder = message.remoteFolder || localFolderToRemote(account, localFolder)
    if (!remoteFolder) continue
    if (!groups.has(remoteFolder)) groups.set(remoteFolder, [])
    groups.get(remoteFolder).push(Number(message.remoteUid))
  }
  return [...groups.entries()].filter(([, uids]) => uids.length > 0)
}

async function bestEffort(account, password, fn) {
  if (account.isDemo || !account.imapHost || !password) return { ok: false, error: 'not_configured' }
  try {
    await withImap(account, password, fn, { socketTimeout: 45000 })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: String(error?.message || error).slice(0, 160) }
  }
}

export async function remoteSetFlags(account, password, messages, { seen, starred } = {}) {
  const groups = uidGroups(messages, account, 'inbox')
  if (!groups.length) return { ok: false, error: 'no_remote_uid' }
  let warning = null
  for (const [folder, uids] of groups) {
    const result = await bestEffort(account, password, async client => {
      const lock = await client.getMailboxLock(folder)
      try {
        if (typeof seen === 'boolean') {
          if (seen) await client.messageFlagsAdd(uids, ['\\Seen'], { uid: true })
          else await client.messageFlagsRemove(uids, ['\\Seen'], { uid: true })
        }
        if (typeof starred === 'boolean') {
          if (starred) await client.messageFlagsAdd(uids, ['\\Flagged'], { uid: true })
          else await client.messageFlagsRemove(uids, ['\\Flagged'], { uid: true })
        }
      } finally {
        try { lock.release() } catch { /* ignore */ }
      }
    })
    if (!result.ok) warning = result.error
  }
  return warning ? { ok: false, error: warning } : { ok: true }
}

/**
 * Move remote messages to another folder. Message UIDs change across mailboxes,
 * so callers should clear remote_uid on the local messages after a successful
 * move and let the next sync re-associate server UIDs.
 */
export async function remoteMove(account, password, messages, fromLocalFolder, toLocalFolder) {
  const target = localFolderToRemote(account, toLocalFolder)
  if (!target) return { ok: false, error: 'target_folder_missing' }
  const groups = new Map()
  for (const message of messages || []) {
    if (message.remoteUid == null) continue
    const source = message.remoteFolder || localFolderToRemote(account, fromLocalFolder)
    if (!source) continue
    if (!groups.has(source)) groups.set(source, [])
    groups.get(source).push(Number(message.remoteUid))
  }
  if (!groups.size) return { ok: false, error: 'no_remote_uid' }
  let warning = null
  for (const [source, uids] of groups) {
    const result = await bestEffort(account, password, async client => {
      const lock = await client.getMailboxLock(source)
      try {
        await client.messageMove(uids, target, { uid: true })
      } finally {
        try { lock.release() } catch { /* ignore */ }
      }
    })
    if (!result.ok) warning = result.error
  }
  return warning ? { ok: false, error: warning } : { ok: true }
}

export async function remoteDelete(account, password, messages, localFolder) {
  const groups = new Map()
  for (const message of messages || []) {
    if (message.remoteUid == null) continue
    const source = message.remoteFolder || localFolderToRemote(account, localFolder)
    if (!source) continue
    if (!groups.has(source)) groups.set(source, [])
    groups.get(source).push(Number(message.remoteUid))
  }
  if (!groups.size) return { ok: false, error: 'no_remote_uid' }
  let warning = null
  for (const [source, uids] of groups) {
    const result = await bestEffort(account, password, async client => {
      const lock = await client.getMailboxLock(source)
      try {
        await client.messageDelete(uids, { uid: true })
      } finally {
        try { lock.release() } catch { /* ignore */ }
      }
    })
    if (!result.ok) warning = result.error
  }
  return warning ? { ok: false, error: warning } : { ok: true }
}

/**
 * Undo a remote folder move by finding the messages again through their
 * Message-ID header. UIDs are not stable across mailboxes, so search is the
 * most reliable way to re-locate an already-moved message without a full sync.
 */
export async function remoteMoveByMessageIds(account, password, headerIds, fromLocalFolder, toLocalFolder) {
  const target = localFolderToRemote(account, toLocalFolder)
  if (!target) return { ok: false, error: 'target_folder_missing' }
  const source = localFolderToRemote(account, fromLocalFolder)
  if (!source) return { ok: false, error: 'source_folder_missing' }
  const ids = [...new Set((headerIds || []).map(cleanMessageId).filter(Boolean))].slice(0, 100)
  if (!ids.length) return { ok: false, error: 'no_message_id' }
  return bestEffort(account, password, async client => {
    const lock = await client.getMailboxLock(source)
    try {
      const uids = []
      for (const id of ids) {
        const found = await client.search({ header: { 'message-id': id } }, { uid: true })
        if (Array.isArray(found)) uids.push(...found)
      }
      const unique = [...new Set(uids.map(Number).filter(Number.isFinite))]
      if (unique.length) await client.messageMove(unique, target, { uid: true })
    } finally {
      try { lock.release() } catch { /* ignore */ }
    }
  })
}

export { iso, formatAddressList, isEmail }

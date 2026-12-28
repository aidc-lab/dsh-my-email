import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  nowMs,
  newId,
  jsonParse,
  sha256,
  formatAddressList,
  colorForIndex,
  labelColor,
  displaySubject,
  subjectKey,
  truncate,
} from './util.js'

const THREAD_COLUMNS = {
  subject: 'subject',
  subjectKey: 'subject_key',
  folder: 'folder',
  prevFolder: 'prev_folder',
  latestAt: 'latest_at',
  firstAt: 'first_at',
  messageCount: 'message_count',
  unreadCount: 'unread_count',
  starred: 'starred',
  hasAttachments: 'has_attachments',
  isBulk: 'is_bulk',
  hasSent: 'has_sent',
  lastDirection: 'last_direction',
  participants: 'participants_json',
  counterpart: 'counterpart_json',
  snippet: 'snippet',
  aiStatus: 'ai_status',
  aiBucket: 'ai_bucket',
  aiNeedsReply: 'ai_needs_reply',
  aiPriority: 'ai_priority',
  aiConfidence: 'ai_confidence',
  aiOneLine: 'ai_one_line',
  aiPoints: 'ai_points_json',
  aiActions: 'ai_actions_json',
  aiError: 'ai_error',
  aiProvider: 'ai_provider',
  aiModel: 'ai_model',
  aiUpdatedAt: 'ai_updated_at',
  aiContentHash: 'ai_content_hash',
  aiPromptVersion: 'ai_prompt_version',
  aiAttempts: 'ai_attempts',
  manualBucket: 'manual_bucket',
  needsReplyOverride: 'needs_reply_override',
  focusDone: 'focus_done',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

const ACCOUNT_COLUMNS = {
  name: 'name',
  email: 'email',
  color: 'color',
  provider: 'provider',
  username: 'username',
  senderName: 'sender_name',
  isDemo: 'is_demo',
  credentialRef: 'credential_ref',
  imapHost: 'imap_host',
  imapPort: 'imap_port',
  imapSecure: 'imap_secure',
  smtpHost: 'smtp_host',
  smtpPort: 'smtp_port',
  smtpSecure: 'smtp_secure',
  syncStatus: 'sync_status',
  syncError: 'sync_error',
  lastSyncAt: 'last_sync_at',
  syncProgress: 'sync_progress_json',
  lastUid: 'last_uid',
  uidValidity: 'uid_validity',
  sentLastUid: 'sent_last_uid',
  sentUidValidity: 'sent_uid_validity',
  sentMailbox: 'sent_mailbox',
  folders: 'folders_json',
}

const DRAFT_COLUMNS = {
  to: 'to_json',
  cc: 'cc_json',
  bcc: 'bcc_json',
  subject: 'subject',
  bodyText: 'body_text',
  aiGenerated: 'ai_generated',
  sourceThreadId: 'source_thread_id',
  sourceMessageId: 'source_message_id',
  accountId: 'account_id',
  updatedAt: 'updated_at',
}

const MESSAGE_COLUMNS = {
  seen: 'seen',
  threadId: 'thread_id',
  remoteUid: 'remote_uid',
  remoteFolder: 'remote_folder',
}

function boolInt(value) {
  return value ? 1 : 0
}

function toJson(value) {
  return JSON.stringify(value ?? null)
}

export class MailStore {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.file = file
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    this.migrate()
  }

  close() {
    try {
      this.db.close()
    } catch {
      // Already closed.
    }
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        color TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'custom',
        username TEXT NOT NULL,
        sender_name TEXT NOT NULL DEFAULT '',
        is_demo INTEGER NOT NULL DEFAULT 0,
        credential_ref TEXT,
        imap_host TEXT,
        imap_port INTEGER,
        imap_secure INTEGER NOT NULL DEFAULT 1,
        smtp_host TEXT,
        smtp_port INTEGER,
        smtp_secure INTEGER NOT NULL DEFAULT 1,
        sync_status TEXT NOT NULL DEFAULT 'idle',
        sync_error TEXT,
        last_sync_at INTEGER,
        sync_progress_json TEXT,
        last_uid INTEGER NOT NULL DEFAULT 0,
        uid_validity TEXT,
        sent_last_uid INTEGER NOT NULL DEFAULT 0,
        sent_uid_validity TEXT,
        sent_mailbox TEXT,
        folders_json TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        subject TEXT NOT NULL DEFAULT '',
        subject_key TEXT NOT NULL DEFAULT '',
        folder TEXT NOT NULL DEFAULT 'inbox' CHECK(folder IN ('inbox', 'archive', 'trash', 'sent')),
        prev_folder TEXT,
        latest_at INTEGER NOT NULL,
        first_at INTEGER NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0,
        unread_count INTEGER NOT NULL DEFAULT 0,
        starred INTEGER NOT NULL DEFAULT 0,
        has_attachments INTEGER NOT NULL DEFAULT 0,
        is_bulk INTEGER NOT NULL DEFAULT 0,
        has_sent INTEGER NOT NULL DEFAULT 0,
        last_direction TEXT NOT NULL DEFAULT 'in' CHECK(last_direction IN ('in', 'out')),
        participants_json TEXT NOT NULL DEFAULT '[]',
        counterpart_json TEXT,
        snippet TEXT NOT NULL DEFAULT '',
        ai_status TEXT NOT NULL DEFAULT 'none',
        ai_bucket TEXT,
        ai_needs_reply INTEGER,
        ai_priority TEXT,
        ai_confidence REAL,
        ai_one_line TEXT,
        ai_points_json TEXT,
        ai_actions_json TEXT,
        ai_error TEXT,
        ai_provider TEXT,
        ai_model TEXT,
        ai_updated_at INTEGER,
        ai_content_hash TEXT,
        ai_prompt_version TEXT,
        ai_attempts INTEGER NOT NULL DEFAULT 0,
        manual_bucket TEXT,
        needs_reply_override TEXT,
        focus_done INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_threads_account_folder_time ON threads(account_id, folder, latest_at DESC);
      CREATE INDEX IF NOT EXISTS idx_threads_latest ON threads(latest_at DESC);
      CREATE INDEX IF NOT EXISTS idx_threads_ai ON threads(ai_status);
      CREATE INDEX IF NOT EXISTS idx_threads_focus ON threads(folder, focus_done);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL,
        in_reply_to TEXT,
        references_json TEXT NOT NULL DEFAULT '[]',
        subject TEXT NOT NULL DEFAULT '',
        sender_name TEXT NOT NULL DEFAULT '',
        sender_email TEXT NOT NULL DEFAULT '',
        reply_to_json TEXT NOT NULL DEFAULT '[]',
        to_json TEXT NOT NULL DEFAULT '[]',
        cc_json TEXT NOT NULL DEFAULT '[]',
        bcc_json TEXT NOT NULL DEFAULT '[]',
        date INTEGER NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0,
        direction TEXT NOT NULL DEFAULT 'in' CHECK(direction IN ('in', 'out')),
        snippet TEXT NOT NULL DEFAULT '',
        body_text TEXT NOT NULL DEFAULT '',
        body_html TEXT,
        has_attachments INTEGER NOT NULL DEFAULT 0,
        is_bulk INTEGER NOT NULL DEFAULT 0,
        recipients_text TEXT NOT NULL DEFAULT '',
        raw_size INTEGER NOT NULL DEFAULT 0,
        flags_json TEXT NOT NULL DEFAULT '[]',
        remote_uid INTEGER,
        remote_folder TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE(account_id, message_id)
      );
      CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, date);
      CREATE INDEX IF NOT EXISTS idx_messages_account_date ON messages(account_id, date DESC);
      CREATE INDEX IF NOT EXISTS idx_messages_message_id ON messages(account_id, message_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS message_fts USING fts5(
        subject,
        body_text,
        sender,
        recipients,
        tokenize = 'trigram'
      );

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
        size INTEGER NOT NULL DEFAULT 0,
        content BLOB,
        content_id TEXT,
        is_inline INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_attachments_message ON attachments(message_id);
      CREATE INDEX IF NOT EXISTS idx_attachments_thread ON attachments(thread_id);

      CREATE TABLE IF NOT EXISTS labels (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(account_id, name)
      );
      CREATE TABLE IF NOT EXISTS thread_labels (
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
        PRIMARY KEY(thread_id, label_id)
      );

      CREATE TABLE IF NOT EXISTS drafts (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'new' CHECK(kind IN ('reply', 'reply_all', 'forward', 'new')),
        source_thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
        source_message_id TEXT,
        to_json TEXT NOT NULL DEFAULT '[]',
        cc_json TEXT NOT NULL DEFAULT '[]',
        bcc_json TEXT NOT NULL DEFAULT '[]',
        subject TEXT NOT NULL DEFAULT '',
        body_text TEXT NOT NULL DEFAULT '',
        ai_generated INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_drafts_account ON drafts(account_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS corrections (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        previous TEXT,
        next TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_corrections_account ON corrections(account_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS undo_batches (
        id TEXT PRIMARY KEY,
        account_id TEXT,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        label TEXT,
        snapshot_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        undone_at INTEGER,
        undone_by TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_undo_created ON undo_batches(created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        account_id TEXT,
        provider TEXT,
        model TEXT,
        ok INTEGER NOT NULL DEFAULT 1,
        error TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at DESC);
    `)
    const messageColumns = new Set(this.db.prepare('PRAGMA table_info(messages)').all().map(c => c.name))
    if (!messageColumns.has('remote_uid')) this.db.exec('ALTER TABLE messages ADD COLUMN remote_uid INTEGER')
    if (!messageColumns.has('remote_folder')) this.db.exec('ALTER TABLE messages ADD COLUMN remote_folder TEXT')
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_messages_remote ON messages(account_id, remote_folder, remote_uid)')
    const version = this.getSetting('schema_version')
    if (!version) this.setSetting('schema_version', '2')
    else if (version === '1') this.setSetting('schema_version', '2')
  }

  // ------------------------------------------------------------------ settings

  getSetting(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    if (!row) return fallback
    try {
      return JSON.parse(row.value)
    } catch {
      return row.value
    }
  }

  setSetting(key, value) {
    this.db
      .prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value))
  }

  allSettings() {
    const out = {}
    for (const row of this.db.prepare('SELECT key, value FROM settings').all()) {
      try {
        out[row.key] = JSON.parse(row.value)
      } catch {
        out[row.key] = row.value
      }
    }
    return out
  }

  // ------------------------------------------------------------------ accounts

  mapAccount(row) {
    if (!row) return undefined
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      color: row.color,
      provider: row.provider,
      username: row.username,
      senderName: row.sender_name || '',
      isDemo: !!row.is_demo,
      credentialRef: row.credential_ref || null,
      imapHost: row.imap_host || '',
      imapPort: row.imap_port || null,
      imapSecure: !!row.imap_secure,
      smtpHost: row.smtp_host || '',
      smtpPort: row.smtp_port || null,
      smtpSecure: !!row.smtp_secure,
      syncStatus: row.sync_status || 'idle',
      syncError: row.sync_error || null,
      lastSyncAt: row.last_sync_at ?? null,
      syncProgress: jsonParse(row.sync_progress_json, null),
      lastUid: row.last_uid || 0,
      uidValidity: row.uid_validity || null,
      sentLastUid: row.sent_last_uid || 0,
      sentUidValidity: row.sent_uid_validity || null,
      sentMailbox: row.sent_mailbox || null,
      folders: jsonParse(row.folders_json, []),
      createdAt: row.created_at,
    }
  }

  listAccounts() {
    return this.db.prepare('SELECT * FROM accounts ORDER BY created_at ASC, id ASC').all().map(r => this.mapAccount(r))
  }

  getAccount(id) {
    return this.mapAccount(this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id))
  }

  createAccount(account) {
    const color = account.color || colorForIndex(this.listAccounts().length)
    const now = nowMs()
    this.db.prepare(`
      INSERT INTO accounts(id, name, email, color, provider, username, sender_name, is_demo, credential_ref,
        imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, sync_status, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?)
    `).run(
      account.id,
      account.name,
      account.email,
      color,
      account.provider || 'custom',
      account.username || account.email,
      account.senderName || '',
      boolInt(account.isDemo),
      account.credentialRef || null,
      account.imapHost || null,
      account.imapPort || null,
      boolInt(account.imapSecure ?? true),
      account.smtpHost || null,
      account.smtpPort || null,
      boolInt(account.smtpSecure ?? true),
      now,
    )
    return this.getAccount(account.id)
  }

  updateAccount(id, patch) {
    const sets = []
    const params = []
    for (const [key, value] of Object.entries(patch)) {
      const col = ACCOUNT_COLUMNS[key]
      if (!col) continue
      sets.push(`${col} = ?`)
      if (key === 'syncProgress') params.push(value == null ? null : toJson(value))
      else if (['isDemo', 'imapSecure', 'smtpSecure'].includes(key)) params.push(boolInt(value))
      else if (key === 'folders') params.push(value == null ? null : toJson(value))
      else params.push(value ?? null)
    }
    if (!sets.length) return this.getAccount(id)
    params.push(id)
    this.db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...params)
    return this.getAccount(id)
  }

  deleteAccount(id) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const threads = this.db.prepare('SELECT id FROM threads WHERE account_id = ?').all(id)
      for (const thread of threads) this._deleteThreadFts(thread.id)
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
  }

  // ------------------------------------------------------------------ threads

  mapThread(row) {
    if (!row) return undefined
    return {
      id: row.id,
      accountId: row.account_id,
      subject: row.subject,
      subjectKey: row.subject_key,
      folder: row.folder,
      prevFolder: row.prev_folder || null,
      latestAt: row.latest_at,
      firstAt: row.first_at,
      messageCount: row.message_count,
      unreadCount: row.unread_count,
      starred: !!row.starred,
      hasAttachments: !!row.has_attachments,
      isBulk: !!row.is_bulk,
      hasSent: !!row.has_sent,
      lastDirection: row.last_direction,
      participants: jsonParse(row.participants_json, []),
      counterpart: jsonParse(row.counterpart_json, null),
      snippet: row.snippet || '',
      aiStatus: row.ai_status || 'none',
      aiBucket: row.ai_bucket || null,
      aiNeedsReply: row.ai_needs_reply == null ? null : !!row.ai_needs_reply,
      aiPriority: row.ai_priority || null,
      aiConfidence: row.ai_confidence ?? null,
      aiOneLine: row.ai_one_line || null,
      aiPoints: jsonParse(row.ai_points_json, []),
      aiActions: jsonParse(row.ai_actions_json, []),
      aiError: row.ai_error || null,
      aiProvider: row.ai_provider || null,
      aiModel: row.ai_model || null,
      aiUpdatedAt: row.ai_updated_at ?? null,
      aiContentHash: row.ai_content_hash || null,
      aiPromptVersion: row.ai_prompt_version || null,
      aiAttempts: row.ai_attempts || 0,
      manualBucket: row.manual_bucket || null,
      needsReplyOverride: row.needs_reply_override || null,
      focusDone: !!row.focus_done,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  getThread(id) {
    return this.mapThread(this.db.prepare('SELECT * FROM threads WHERE id = ?').get(id))
  }

  createThread(data) {
    const now = nowMs()
    const id = data.id || newId('thr')
    const subject = displaySubject(data.subject || '')
    this.db.prepare(`
      INSERT INTO threads(id, account_id, subject, subject_key, folder, prev_folder, latest_at, first_at,
        message_count, unread_count, starred, has_attachments, is_bulk, has_sent, last_direction,
        participants_json, counterpart_json, snippet, ai_status, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      data.accountId,
      subject,
      subjectKey(subject),
      data.folder || 'inbox',
      data.prevFolder || null,
      data.latestAt || now,
      data.firstAt || data.latestAt || now,
      data.messageCount || 0,
      data.unreadCount || 0,
      boolInt(data.starred),
      boolInt(data.hasAttachments),
      boolInt(data.isBulk),
      boolInt(data.hasSent),
      data.lastDirection || 'in',
      toJson(data.participants || []),
      data.counterpart ? toJson(data.counterpart) : null,
      data.snippet || '',
      data.aiStatus || 'none',
      now,
      now,
    )
    return this.getThread(id)
  }

  updateThread(id, patch) {
    const sets = []
    const params = []
    for (const [key, value] of Object.entries(patch)) {
      const col = THREAD_COLUMNS[key]
      if (!col) continue
      sets.push(`${col} = ?`)
      if (['participants', 'counterpart', 'aiPoints', 'aiActions'].includes(key)) params.push(value == null ? null : toJson(value))
      else if (['starred', 'hasAttachments', 'isBulk', 'hasSent', 'aiNeedsReply', 'focusDone'].includes(key)) {
        params.push(value == null ? null : boolInt(value))
      } else params.push(value ?? null)
    }
    if (!sets.length) return this.getThread(id)
    params.push(id)
    this.db.prepare(`UPDATE threads SET ${sets.join(', ')} WHERE id = ?`).run(...params)
    return this.getThread(id)
  }

  recomputeThread(threadId) {
    const thread = this.db.prepare('SELECT * FROM threads WHERE id = ?').get(threadId)
    if (!thread) return undefined
    const account = this.getAccount(thread.account_id)
    const messages = this.db.prepare('SELECT * FROM messages WHERE thread_id = ? ORDER BY date ASC, rowid ASC').all(threadId)
    if (!messages.length) return this.getThread(threadId)
    const mapped = messages.map(m => ({
      id: m.id,
      direction: m.direction,
      sender: { name: m.sender_name, email: m.sender_email },
      to: jsonParse(m.to_json, []),
      cc: jsonParse(m.cc_json, []),
      date: m.date,
      seen: !!m.seen,
      snippet: m.snippet,
      subject: m.subject,
      hasAttachments: !!m.has_attachments,
      isBulk: !!m.is_bulk,
    }))
    const selfEmail = (account?.email || '').toLowerCase()
    const latest = mapped[mapped.length - 1]
    const inbound = mapped.filter(m => m.direction === 'in')
    const outbound = mapped.filter(m => m.direction === 'out')
    const latestInbound = inbound[inbound.length - 1]
    const participants = []
    const seenEmails = new Set()
    const addContact = contact => {
      const email = String(contact?.email || '').trim().toLowerCase()
      if (!email || email === selfEmail || seenEmails.has(email)) return
      seenEmails.add(email)
      participants.push({ name: contact.name || '', email: contact.email || email })
    }
    for (const msg of inbound) addContact(msg.sender)
    if (participants.length === 0) {
      for (const msg of outbound) {
        for (const contact of msg.to || []) addContact(contact)
        if (participants.length) break
      }
    }
    let counterpart = null
    if (latestInbound) counterpart = { name: latestInbound.sender.name || '', email: latestInbound.sender.email || '' }
    else if (participants.length) counterpart = participants[0]
    const unreadCount = inbound.filter(m => !m.seen).length
    const update = {
      latestAt: latest.date,
      firstAt: mapped[0].date,
      messageCount: mapped.length,
      unreadCount,
      hasAttachments: mapped.some(m => m.hasAttachments),
      hasSent: outbound.length > 0,
      isBulk: latestInbound ? latestInbound.isBulk : false,
      lastDirection: latest.direction,
      participants,
      counterpart,
      snippet: latest.snippet || '',
      updatedAt: nowMs(),
    }
    if (!thread.subject || thread.subject === '（无主题）') {
      const firstSubject = mapped.find(m => m.subject && m.subject !== '（无主题）')?.subject
      if (firstSubject) {
        update.subject = displaySubject(firstSubject)
        update.subjectKey = subjectKey(firstSubject)
      }
    }
    return this.updateThread(threadId, update)
  }

  _deleteThreadFts(threadId) {
    const rows = this.db.prepare('SELECT rowid FROM messages WHERE thread_id = ?').all(threadId)
    for (const row of rows) this.db.prepare('DELETE FROM message_fts WHERE rowid = ?').run(row.rowid)
  }

  deleteThread(id) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this._deleteThreadFts(id)
      this.db.prepare('DELETE FROM threads WHERE id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
  }

  _searchTokenCondition(token, params) {
    const chars = [...token]
    const meaningful = chars.filter(ch => /[\p{L}\p{N}]/u.test(ch)).length
    if (chars.length >= 3 && meaningful >= 3) {
      const escaped = token.replace(/"/g, '""')
      params.push(`"${escaped}"`)
      return `EXISTS (
        SELECT 1 FROM message_fts JOIN messages sm ON sm.rowid = message_fts.rowid
        WHERE sm.thread_id = t.id AND message_fts MATCH ?
      )`
    }
    const pattern = `%${token.replace(/[\\%_]/g, ch => `\\${ch}`)}%`
    params.push(pattern, pattern, pattern, pattern, pattern)
    return `EXISTS (
      SELECT 1 FROM messages sm WHERE sm.thread_id = t.id
        AND (sm.subject LIKE ? ESCAPE '\\' OR sm.body_text LIKE ? ESCAPE '\\'
          OR sm.sender_name LIKE ? ESCAPE '\\' OR sm.sender_email LIKE ? ESCAPE '\\'
          OR sm.recipients_text LIKE ? ESCAPE '\\')
    ) OR EXISTS (
      SELECT 1 FROM attachments a WHERE a.thread_id = t.id AND a.filename LIKE ? ESCAPE '\\'
    )`.replace('OR EXISTS', 'OR EXISTS')
    // The attachments clause needs one more parameter; caller appends via a second helper.
  }

  _buildWhere(options, { forceLike = false } = {}) {
    const clauses = []
    const params = []
    const view = options.view || 'inbox'
    const effectiveBucket = 'COALESCE(t.manual_bucket, t.ai_bucket)'
    if (options.accountId) {
      clauses.push('t.account_id = ?')
      params.push(options.accountId)
    }
    if (options.labelId) {
      clauses.push('EXISTS (SELECT 1 FROM thread_labels tl WHERE tl.thread_id = t.id AND tl.label_id = ?)')
      params.push(options.labelId)
    }
    if (view === 'inbox') clauses.push("t.folder = 'inbox'")
    else if (view === 'archive') clauses.push("t.folder = 'archive'")
    else if (view === 'trash') clauses.push("t.folder = 'trash'")
    else if (view === 'starred') clauses.push("t.starred = 1 AND t.folder <> 'trash'")
    else if (view === 'sent') clauses.push("t.has_sent = 1 AND t.folder <> 'trash'")
    else if (view === 'focus') {
      clauses.push("t.folder = 'inbox'")
      clauses.push(`${effectiveBucket} IN ('action', 'low_priority')`)
      if (!options.includeDone) clauses.push('t.focus_done = 0')
    } else if (view === 'needs_reply') {
      clauses.push("t.folder = 'inbox'", "t.last_direction = 'in'")
      clauses.push("((t.needs_reply_override = 'yes') OR (t.needs_reply_override IS NULL AND t.ai_needs_reply = 1 AND " + effectiveBucket + " <> 'unclear'))")
    } else if (view === 'search') {
      const scope = options.folderScope || 'all'
      if (scope === 'all') clauses.push("t.folder <> 'trash'")
      else if (scope === 'inbox' || scope === 'archive' || scope === 'trash') {
        clauses.push('t.folder = ?')
        params.push(scope)
      } else if (scope === 'sent') clauses.push("t.has_sent = 1 AND t.folder <> 'trash'")
      else if (scope === 'starred') clauses.push('t.starred = 1')
      else clauses.push("t.folder <> 'trash'")
    }
    if (view !== 'search' && options.scope && options.scope !== 'all') {
      if (options.scope === 'starred') clauses.push("t.starred = 1 AND t.folder <> 'trash'")
      else if (['inbox', 'archive', 'sent', 'trash'].includes(options.scope)) {
        clauses.push('t.folder = ?')
        params.push(options.scope)
      }
    }
    const q = String(options.q || '').trim()
    if (q) {
      for (const token of q.split(/\s+/).filter(Boolean).slice(0, 12)) {
        const chars = [...token]
        const meaningful = chars.filter(ch => /[\p{L}\p{N}]/u.test(ch)).length
        if (!forceLike && chars.length >= 3 && meaningful >= 3) {
          const escaped = token.replace(/"/g, '""')
          params.push(`"${escaped}"`)
          clauses.push(`EXISTS (
            SELECT 1 FROM message_fts JOIN messages sm ON sm.rowid = message_fts.rowid
            WHERE sm.thread_id = t.id AND message_fts MATCH ?
          )`)
        } else {
          const pattern = `%${token.replace(/[\\%_]/g, ch => `\\${ch}`)}%`
          params.push(pattern, pattern, pattern, pattern, pattern, pattern)
          clauses.push(`(EXISTS (
            SELECT 1 FROM messages sm WHERE sm.thread_id = t.id
              AND (sm.subject LIKE ? ESCAPE '\\' OR sm.body_text LIKE ? ESCAPE '\\'
                OR sm.sender_name LIKE ? ESCAPE '\\' OR sm.sender_email LIKE ? ESCAPE '\\'
                OR sm.recipients_text LIKE ? ESCAPE '\\')
          ) OR EXISTS (
            SELECT 1 FROM attachments a WHERE a.thread_id = t.id AND a.filename LIKE ? ESCAPE '\\'
          ))`)
        }
      }
    }
    const from = String(options.from || '').trim()
    if (from) {
      const pattern = `%${from.replace(/[\\%_]/g, ch => `\\${ch}`)}%`
      params.push(pattern, pattern)
      clauses.push(`EXISTS (SELECT 1 FROM messages fm WHERE fm.thread_id = t.id
        AND (fm.sender_name LIKE ? ESCAPE '\\' OR fm.sender_email LIKE ? ESCAPE '\\'))`)
    }
    if (options.unread) clauses.push('t.unread_count > 0')
    if (options.hasAttachment) clauses.push('t.has_attachments = 1')
    if (options.starred) clauses.push('t.starred = 1')
    if (Number.isFinite(options.since)) {
      clauses.push('t.latest_at >= ?')
      params.push(options.since)
    }
    if (Number.isFinite(options.until)) {
      clauses.push('t.latest_at < ?')
      params.push(options.until)
    }
    if (options.threadIds?.length) {
      clauses.push(`t.id IN (${options.threadIds.map(() => '?').join(', ')})`)
      params.push(...options.threadIds)
    }
    if (!clauses.length) clauses.push('1 = 1')
    return { sql: clauses.join(' AND '), params }
  }

  listThreads(options = {}) {
    const view = options.view || 'inbox'
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 30))
    const offset = Math.max(0, Number(options.offset) || 0)
    let order = 't.latest_at DESC, t.id DESC'
    if (view === 'focus') {
      order = `t.focus_done ASC,
        CASE COALESCE(t.manual_bucket, t.ai_bucket) WHEN 'action' THEN 0 ELSE 1 END,
        CASE t.ai_priority WHEN 'p1' THEN 0 WHEN 'p2' THEN 1 ELSE 2 END,
        t.latest_at DESC, t.id DESC`
    } else if (view === 'needs_reply') {
      order = `CASE t.ai_priority WHEN 'p1' THEN 0 WHEN 'p2' THEN 1 ELSE 2 END, t.latest_at DESC, t.id DESC`
    }
    const run = forceLike => {
      const { sql, params } = this._buildWhere(options, { forceLike })
      const rows = this.db
        .prepare(`SELECT t.* FROM threads t WHERE ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
        .all(...params, limit, offset)
      const countRow = this.db.prepare(`SELECT COUNT(*) AS c FROM threads t WHERE ${sql}`).get(...params)
      return { threads: rows.map(r => this.mapThread(r)), total: Number(countRow?.c || 0) }
    }
    let result
    try {
      result = run(false)
    } catch {
      result = run(true)
    }
    if (result.total === 0 && String(options.q || '').trim()) {
      try {
        const fallback = run(true)
        if (fallback.total > 0) result = fallback
      } catch {
        // Keep the original empty result.
      }
    }
    return { ...result, limit, offset, hasMore: offset + result.threads.length < result.total }
  }

  getCounts(accountId = null) {
    const acc = accountId ? ' AND account_id = ?' : ''
    const p = accountId ? [accountId] : []
    const one = (sql, params = p) => Number(this.db.prepare(sql).get(...params)?.v || 0)
    const effectiveBucket = 'COALESCE(manual_bucket, ai_bucket)'
    const draftCount = accountId
      ? Number(this.db.prepare('SELECT COUNT(*) AS v FROM drafts WHERE account_id = ?').get(accountId)?.v || 0)
      : Number(this.db.prepare('SELECT COUNT(*) AS v FROM drafts').get()?.v || 0)
    return {
      inbox: one(`SELECT COUNT(*) AS v FROM threads WHERE folder = 'inbox'${acc}`, p),
      inboxUnread: one(`SELECT COALESCE(SUM(unread_count), 0) AS v FROM threads WHERE folder = 'inbox'${acc}`, p),
      focus: one(`SELECT COUNT(*) AS v FROM threads WHERE folder = 'inbox' AND focus_done = 0 AND ${effectiveBucket} IN ('action', 'low_priority')${acc}`, p),
      needsReply: one(`SELECT COUNT(*) AS v FROM threads WHERE folder = 'inbox' AND last_direction = 'in' AND ((needs_reply_override = 'yes') OR (needs_reply_override IS NULL AND ai_needs_reply = 1 AND ${effectiveBucket} <> 'unclear'))${acc}`, p),
      starred: one(`SELECT COUNT(*) AS v FROM threads WHERE starred = 1 AND folder <> 'trash'${acc}`, p),
      sent: one(`SELECT COUNT(*) AS v FROM threads WHERE has_sent = 1 AND folder <> 'trash'${acc}`, p),
      drafts: draftCount,
      archive: one(`SELECT COUNT(*) AS v FROM threads WHERE folder = 'archive'${acc}`, p),
      trash: one(`SELECT COUNT(*) AS v FROM threads WHERE folder = 'trash'${acc}`, p),
    }
  }

  getThreadIdsByView(view, accountId = null, onlyAiReady = false) {
    const opts = { view, accountId: accountId || undefined, includeDone: false, limit: 100000, offset: 0 }
    if (view === 'all_inbox') {
      const rows = accountId
        ? this.db.prepare("SELECT id FROM threads WHERE folder = 'inbox' AND account_id = ? ORDER BY latest_at DESC").all(accountId)
        : this.db.prepare("SELECT id FROM threads WHERE folder = 'inbox' ORDER BY latest_at DESC").all()
      return rows.map(r => r.id)
    }
    return this.listThreads(opts).threads.map(t => t.id)
  }

  // ------------------------------------------------------------------ messages

  insertMessage(message) {
    const now = message.createdAt || nowMs()
    const recipientsText = [
      formatAddressList(message.to || []),
      formatAddressList(message.cc || []),
      formatAddressList(message.bcc || []),
    ].filter(Boolean).join(' ')
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO messages(
        id, thread_id, account_id, message_id, in_reply_to, references_json, subject, sender_name, sender_email,
        reply_to_json, to_json, cc_json, bcc_json, date, seen, direction, snippet, body_text, body_html,
        has_attachments, is_bulk, recipients_text, raw_size, flags_json, remote_uid, remote_folder, created_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const result = insert.run(
      message.id,
      message.threadId,
      message.accountId,
      message.messageId,
      message.inReplyTo || null,
      toJson(message.references || []),
      message.subject || '',
      message.sender?.name || '',
      message.sender?.email || '',
      toJson(message.replyTo || []),
      toJson(message.to || []),
      toJson(message.cc || []),
      toJson(message.bcc || []),
      message.date || now,
      boolInt(message.seen),
      message.direction || 'in',
      truncate(message.snippet || '', 300),
      message.bodyText || '',
      message.bodyHtml || null,
      boolInt(message.hasAttachments),
      boolInt(message.isBulk),
      recipientsText,
      message.rawSize || 0,
      toJson(message.flags || []),
      message.remoteUid ?? null,
      message.remoteFolder ?? null,
      now,
    )
    if (!Number(result.changes)) return null
    const row = this.db.prepare('SELECT rowid FROM messages WHERE id = ?').get(message.id)
    this.db.prepare(`
      INSERT INTO message_fts(rowid, subject, body_text, sender, recipients)
      VALUES(?, ?, ?, ?, ?)
    `).run(
      row.rowid,
      message.subject || '',
      message.bodyText || '',
      `${message.sender?.name || ''} ${message.sender?.email || ''}`,
      recipientsText,
    )
    return message.id
  }

  getMessage(id) {
    const row = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id)
    return row ? this.mapMessage(row) : undefined
  }

  mapMessage(row) {
    return {
      id: row.id,
      threadId: row.thread_id,
      accountId: row.account_id,
      messageId: row.message_id,
      inReplyTo: row.in_reply_to || null,
      references: jsonParse(row.references_json, []),
      subject: row.subject || '',
      sender: { name: row.sender_name || '', email: row.sender_email || '' },
      replyTo: jsonParse(row.reply_to_json, []),
      to: jsonParse(row.to_json, []),
      cc: jsonParse(row.cc_json, []),
      bcc: jsonParse(row.bcc_json, []),
      date: row.date,
      seen: !!row.seen,
      direction: row.direction,
      snippet: row.snippet || '',
      bodyText: row.body_text || '',
      bodyHtml: row.body_html || null,
      hasAttachments: !!row.has_attachments,
      isBulk: !!row.is_bulk,
      rawSize: row.raw_size || 0,
      flags: jsonParse(row.flags_json, []),
      remoteUid: row.remote_uid ?? null,
      remoteFolder: row.remote_folder || null,
      createdAt: row.created_at,
    }
  }

  listMessages(threadId) {
    return this.db
      .prepare('SELECT * FROM messages WHERE thread_id = ? ORDER BY date ASC, rowid ASC')
      .all(threadId)
      .map(r => this.mapMessage(r))
  }

  updateMessage(id, patch) {
    const sets = []
    const params = []
    for (const [key, value] of Object.entries(patch)) {
      const col = MESSAGE_COLUMNS[key]
      if (!col) continue
      sets.push(`${col} = ?`)
      params.push(key === 'seen' ? boolInt(value) : value)
    }
    if (!sets.length) return
    params.push(id)
    this.db.prepare(`UPDATE messages SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  }

  findThreadByReferences(accountId, referenceIds) {
    const ids = (referenceIds || []).filter(Boolean)
    if (!ids.length) return null
    const rows = []
    for (const ref of ids) {
      const row = this.db
        .prepare('SELECT thread_id, date FROM messages WHERE account_id = ? AND message_id = ?')
        .get(accountId, ref)
      if (row) rows.push(row)
    }
    if (!rows.length) return null
    rows.sort((a, b) => b.date - a.date)
    return rows[0].thread_id
  }

  findThreadBySubject(accountId, key, nearMs, excludeThreadId = null) {
    if (!key || key === '（无主题）') return null
    const rows = this.db
      .prepare('SELECT id, latest_at FROM threads WHERE account_id = ? AND subject_key = ? ORDER BY latest_at DESC LIMIT 8')
      .all(accountId, key)
    for (const row of rows) {
      if (excludeThreadId && row.id === excludeThreadId) continue
      if (nearMs == null || Math.abs(row.latest_at - nearMs) <= 1000 * 60 * 60 * 24 * 45) return row.id
    }
    return null
  }

  findMessageByMessageId(accountId, messageId) {
    if (!messageId) return null
    const row = this.db.prepare('SELECT * FROM messages WHERE account_id = ? AND message_id = ?').get(accountId, messageId)
    return row ? this.mapMessage(row) : null
  }

  // ------------------------------------------------------------------ attachments

  insertAttachment(attachment) {
    this.db.prepare(`
      INSERT INTO attachments(id, message_id, thread_id, account_id, filename, content_type, size, content, content_id, is_inline, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      attachment.id,
      attachment.messageId,
      attachment.threadId,
      attachment.accountId,
      attachment.filename,
      attachment.contentType || 'application/octet-stream',
      attachment.size || 0,
      attachment.content || null,
      attachment.contentId || null,
      boolInt(attachment.isInline),
      nowMs(),
    )
  }

  listAttachments(threadId, { withContent = false } = {}) {
    const rows = this.db
      .prepare(`SELECT ${withContent ? '*' : 'id, message_id, thread_id, account_id, filename, content_type, size, content_id, is_inline, created_at'} FROM attachments WHERE thread_id = ? ORDER BY created_at ASC`)
      .all(threadId)
    return rows.map(row => ({
      id: row.id,
      messageId: row.message_id,
      threadId: row.thread_id,
      filename: row.filename,
      contentType: row.content_type,
      size: row.size,
      contentId: row.content_id || null,
      isInline: !!row.is_inline,
      ...(withContent ? { content: row.content } : {}),
    }))
  }

  getAttachment(id) {
    const row = this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id)
    if (!row) return null
    return {
      id: row.id,
      messageId: row.message_id,
      threadId: row.thread_id,
      accountId: row.account_id,
      filename: row.filename,
      contentType: row.content_type,
      size: row.size,
      content: row.content,
      contentId: row.content_id || null,
      isInline: !!row.is_inline,
    }
  }

  // ------------------------------------------------------------------ labels

  listLabels(accountId = null) {
    const rows = accountId
      ? this.db.prepare('SELECT * FROM labels WHERE account_id = ? ORDER BY name COLLATE NOCASE').all(accountId)
      : this.db.prepare('SELECT * FROM labels ORDER BY name COLLATE NOCASE').all()
    return rows.map(r => ({ id: r.id, accountId: r.account_id, name: r.name, color: r.color, createdAt: r.created_at }))
  }

  ensureLabel(accountId, name, color = null) {
    const clean = String(name || '').trim()
    if (!clean) throw new Error('label name required')
    if (clean.length > 40) throw new Error('label name too long')
    const existing = this.db
      .prepare('SELECT * FROM labels WHERE account_id = ? AND lower(name) = lower(?)')
      .get(accountId, clean)
    if (existing) return { id: existing.id, accountId: existing.account_id, name: existing.name, color: existing.color }
    const id = newId('lbl')
    this.db
      .prepare('INSERT INTO labels(id, account_id, name, color, created_at) VALUES(?, ?, ?, ?, ?)')
      .run(id, accountId, clean, color || labelColor(clean), nowMs())
    return this.listLabels(accountId).find(l => l.id === id)
  }

  setLabelColor(id, color) {
    this.db.prepare('UPDATE labels SET color = ? WHERE id = ?').run(color, id)
  }

  getThreadLabelIds(threadId) {
    return this.db.prepare('SELECT label_id FROM thread_labels WHERE thread_id = ?').all(threadId).map(r => r.label_id)
  }

  getLabelsForThreads(threadIds) {
    const map = new Map()
    if (!threadIds.length) return map
    const placeholders = threadIds.map(() => '?').join(', ')
    const rows = this.db
      .prepare(`SELECT tl.thread_id, l.* FROM thread_labels tl JOIN labels l ON l.id = tl.label_id WHERE tl.thread_id IN (${placeholders})`)
      .all(...threadIds)
    for (const row of rows) {
      if (!map.has(row.thread_id)) map.set(row.thread_id, [])
      map.get(row.thread_id).push({ id: row.id, name: row.name, color: row.color })
    }
    return map
  }

  setThreadLabels(threadId, labelIds) {
    this.db.prepare('DELETE FROM thread_labels WHERE thread_id = ?').run(threadId)
    const unique = [...new Set(labelIds || [])]
    const stmt = this.db.prepare('INSERT OR IGNORE INTO thread_labels(thread_id, label_id) VALUES(?, ?)')
    for (const labelId of unique) stmt.run(threadId, labelId)
  }

  // ------------------------------------------------------------------ undo snapshots

  createUndoBatch({ id, accountId, actor, action, label, snapshot, createdAt, expiresAt }) {
    this.db.prepare(`
      INSERT INTO undo_batches(id, account_id, actor, action, label, snapshot_json, created_at, expires_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, accountId || null, actor, action, label || null, toJson(snapshot), createdAt, expiresAt)
    return this.getUndoBatch(id)
  }

  mapUndo(row) {
    if (!row) return undefined
    return {
      id: row.id,
      accountId: row.account_id || null,
      actor: row.actor,
      action: row.action,
      label: row.label || null,
      snapshot: jsonParse(row.snapshot_json, []),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      undoneAt: row.undone_at ?? null,
      undoneBy: row.undone_by || null,
    }
  }

  getUndoBatch(id) {
    return this.mapUndo(this.db.prepare('SELECT * FROM undo_batches WHERE id = ?').get(id))
  }

  listUndoBatches({ limit = 20, onlyAvailable = false, actor = null } = {}) {
    const clauses = []
    const params = []
    if (onlyAvailable) {
      clauses.push('undone_at IS NULL AND expires_at > ?')
      params.push(nowMs())
    }
    if (actor) {
      clauses.push('actor = ?')
      params.push(actor)
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    return this.db
      .prepare(`SELECT * FROM undo_batches ${where} ORDER BY created_at DESC, id DESC LIMIT ?`)
      .all(...params, Math.min(100, Math.max(1, limit)))
      .map(r => this.mapUndo(r))
  }

  markUndoDone(id, undoneBy = 'user') {
    this.db.prepare('UPDATE undo_batches SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL').run(nowMs(), undoneBy, id)
    return this.getUndoBatch(id)
  }

  // ------------------------------------------------------------------ drafts

  mapDraft(row) {
    if (!row) return undefined
    return {
      id: row.id,
      accountId: row.account_id,
      kind: row.kind,
      sourceThreadId: row.source_thread_id || null,
      sourceMessageId: row.source_message_id || null,
      to: jsonParse(row.to_json, []),
      cc: jsonParse(row.cc_json, []),
      bcc: jsonParse(row.bcc_json, []),
      subject: row.subject || '',
      bodyText: row.body_text || '',
      aiGenerated: !!row.ai_generated,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  createDraft(draft) {
    const now = nowMs()
    this.db.prepare(`
      INSERT INTO drafts(id, account_id, kind, source_thread_id, source_message_id, to_json, cc_json, bcc_json, subject, body_text, ai_generated, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      draft.id,
      draft.accountId,
      draft.kind || 'new',
      draft.sourceThreadId || null,
      draft.sourceMessageId || null,
      toJson(draft.to || []),
      toJson(draft.cc || []),
      toJson(draft.bcc || []),
      draft.subject || '',
      draft.bodyText || '',
      boolInt(draft.aiGenerated),
      now,
      now,
    )
    return this.getDraft(draft.id)
  }

  getDraft(id) {
    return this.mapDraft(this.db.prepare('SELECT * FROM drafts WHERE id = ?').get(id))
  }

  listDrafts(accountId = null) {
    const rows = accountId
      ? this.db.prepare('SELECT * FROM drafts WHERE account_id = ? ORDER BY updated_at DESC').all(accountId)
      : this.db.prepare('SELECT * FROM drafts ORDER BY updated_at DESC').all()
    return rows.map(r => this.mapDraft(r))
  }

  updateDraft(id, patch) {
    const sets = []
    const params = []
    for (const [key, value] of Object.entries(patch)) {
      const col = DRAFT_COLUMNS[key]
      if (!col) continue
      sets.push(`${col} = ?`)
      if (['to', 'cc', 'bcc'].includes(key)) params.push(toJson(value || []))
      else if (key === 'aiGenerated') params.push(boolInt(value))
      else params.push(value ?? null)
    }
    if (!sets.length) return this.getDraft(id)
    if (!('updatedAt' in patch)) {
      sets.push('updated_at = ?')
      params.push(nowMs())
    }
    params.push(id)
    this.db.prepare(`UPDATE drafts SET ${sets.join(', ')} WHERE id = ?`).run(...params)
    return this.getDraft(id)
  }

  deleteDraft(id) {
    this.db.prepare('DELETE FROM drafts WHERE id = ?').run(id)
  }

  findExistingDraft(sourceThreadId, kind) {
    if (!sourceThreadId || !kind || kind === 'new') return null
    const row = this.db
      .prepare('SELECT * FROM drafts WHERE source_thread_id = ? AND kind = ? ORDER BY updated_at DESC LIMIT 1')
      .get(sourceThreadId, kind)
    return this.mapDraft(row)
  }

  // ------------------------------------------------------------------ corrections / AI usage

  addCorrection({ accountId, threadId, kind, previous, next, reason = null }) {
    this.db.prepare(`
      INSERT INTO corrections(id, account_id, thread_id, kind, previous, next, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?)
    `).run(newId('cor'), accountId, threadId, kind, previous == null ? null : String(previous), next == null ? null : String(next), nowMs())
  }

  listRecentCorrections(accountId, limit = 5) {
    return this.db
      .prepare('SELECT * FROM corrections WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(accountId, limit)
      .map(r => ({ id: r.id, threadId: r.thread_id, kind: r.kind, previous: r.previous, next: r.next, createdAt: r.created_at }))
  }

  recordAiUsage({ kind, accountId = null, provider = null, model = null, ok = true, error = null }) {
    try {
      this.db
        .prepare('INSERT INTO ai_usage(kind, account_id, provider, model, ok, error, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
        .run(kind, accountId, provider, model, boolInt(ok), error ? truncate(error, 300) : null, nowMs())
    } catch {
      // Usage accounting must never break a mail action.
    }
  }

  getAiUsage(sinceMs) {
    const start = new Date(sinceMs)
    start.setHours(0, 0, 0, 0)
    const dayStart = start.getTime()
    const row = this.db
      .prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failed FROM ai_usage WHERE created_at >= ?')
      .get(dayStart)
    const last = this.db.prepare('SELECT * FROM ai_usage WHERE created_at >= ? ORDER BY created_at DESC LIMIT 50').all(dayStart)
    const lastError = last.find(r => !r.ok)
    return {
      today: Number(row?.total || 0),
      todayFailed: Number(row?.failed || 0),
      lastError: lastError ? { kind: lastError.kind, message: lastError.error || 'AI 调用失败', at: lastError.created_at } : null,
    }
  }

  // ------------------------------------------------------------------ demo helpers

  seedDemoData({ account, threads }) {
    this.createAccount(account)
    for (const thread of threads) {
      const t = this.createThread({
        ...thread.threadData,
        accountId: account.id,
        subject: thread.threadData.subject,
      })
      for (const message of thread.messages) {
        this.insertMessage({
          ...message,
          threadId: t.id,
          accountId: account.id,
          direction: message.direction || 'in',
        })
        if (message.attachments) {
          for (const att of message.attachments) {
            this.insertAttachment({
              ...att,
              messageId: message.id,
              threadId: t.id,
              accountId: account.id,
            })
          }
        }
      }
      this.recomputeThread(t.id)
    }
  }

  /**
   * Compute a stable content hash for a set of messages. Used for AI cache
   * validation and to discard results computed from a stale thread snapshot.
   */
  static hashThreadContent(thread, messages, promptVersion) {
    return sha256(JSON.stringify({
      promptVersion,
      subject: thread.subject,
      messages: messages.map(m => [m.id, m.sender?.email, m.date, m.subject, m.bodyText]),
    }))
  }
}

import { CodedError, truncate } from './util.js'

const ACTION_TEXT = {
  archive: { zh: '归档', en: 'Archive' },
  unarchive: { zh: '移回收件箱', en: 'Move back to inbox' },
  trash: { zh: '移入垃圾箱', en: 'Move to trash' },
  restore: { zh: '恢复邮件', en: 'Restore' },
  star: { zh: '加星标', en: 'Star' },
  unstar: { zh: '取消星标', en: 'Unstar' },
  mark_read: { zh: '标为已读', en: 'Mark as read' },
  mark_unread: { zh: '标为未读', en: 'Mark as unread' },
  label: { zh: '加标签', en: 'Add label' },
  unlabel: { zh: '移除标签', en: 'Remove label' },
  focus_done: { zh: '标记为已完成', en: 'Mark focus item done' },
  focus_undo: { zh: '恢复为待处理', en: 'Reopen focus item' },
}

const TOOL_NAMES = {
  mail_search: '搜索邮件',
  mail_read_thread: '阅读邮件线程',
  mail_focus: '查看焦点与待回复',
  mail_draft: '起草邮件',
  mail_organize: '整理邮件',
  mail_undo: '撤销整理操作',
}

function isoToMs(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : undefined
}

async function safeAccounts(service) {
  try { return await service.listAccounts() } catch { return [] }
}

function pickAccount(accounts, accountId) {
  if (accountId) return accounts.find(account => account.id === accountId) || null
  return accounts.find(account => !account.isDemo) || accounts[0] || null
}

function compactThread(thread, { includeBody = false } = {}) {
  const base = {
    id: thread.id,
    accountId: thread.accountId,
    subject: thread.subject,
    participants: thread.participants,
    latestAt: thread.latestAt,
    unreadCount: thread.unreadCount,
    starred: thread.starred,
    folder: thread.folder,
    isBulk: thread.isBulk,
    effectiveBucket: thread.effectiveBucket,
    effectiveNeedsReply: thread.effectiveNeedsReply,
    needsReplyOverride: thread.needsReplyOverride || null,
    manualBucket: thread.manualBucket || null,
    focusDone: thread.focusDone,
    labels: (thread.labels || []).map(label => label.name),
    ai: {
      status: thread.aiStatus,
      stale: Boolean(thread.aiStale),
      oneLine: thread.aiOneLine || null,
      priority: thread.aiPriority || null,
      confidence: thread.aiConfidence ?? null,
      keyPoints: (thread.aiPoints || []).map(point => ({ text: point.text, messageId: point.messageId })),
      actionItems: (thread.aiActions || []).map(item => ({ text: item.text, messageId: item.messageId, dueAt: item.dueAt || null })),
      error: thread.aiError || null,
    },
    draftIds: thread.draftIds || [],
  }
  if (includeBody && thread.snippet) base.snippet = thread.snippet
  return base
}

function humanThreads(threads, { max = 8 } = {}) {
  if (!threads?.length) return '没有找到匹配的邮件线程。'
  const lines = threads.slice(0, max).map(thread => {
    const flags = []
    if (thread.unreadCount > 0) flags.push(`未读 ${thread.unreadCount}`)
    if (thread.starred) flags.push('星标')
    if (thread.effectiveNeedsReply) flags.push('待回复')
    if (thread.effectiveBucket) flags.push(thread.effectiveBucket)
    return `- ${thread.id} | ${thread.subject || '(无主题)'} | ${flags.join(' / ') || '无标记'}${thread.aiOneLine ? ` | ${truncate(thread.aiOneLine, 120)}` : ''}`
  })
  return lines.join('\n')
}

/**
 * Register the mail tools that let a DSH agent act on the same MailService
 * used by the visible mail page. Drafts are local until the user sends them
 * from the page; there is intentionally no send tool.
 */
export function registerMailTools(ctx, service) {
  if (typeof ctx?.tools?.register !== 'function') return

  const searchTool = {
    name: 'mail_search',
    description: 'Search or list the user\'s mail threads across connected accounts. Read-only. Use it for questions like "find unread mails from my finance contact last week" or to inspect the inbox/focus views. Returns thread summaries with AI one-line summaries, labels and IDs; combine with mail_read_thread for full content.',
    parameters: {
      type: 'object',
      properties: {
        accountId: { type: 'string', description: 'Optional account id to limit the search. Omit to search all accounts.' },
        query: { type: 'string', description: 'Keywords (subject, body, sender, recipients, attachment filename). For natural-language time/sender search, translate it into the structured filters below.' },
        view: { type: 'string', enum: ['search', 'inbox', 'focus', 'needs_reply', 'starred', 'sent', 'archive', 'trash'], description: 'Which view to list. Defaults to search when query is given, otherwise inbox.' },
        from: { type: 'string', description: 'Matches sender name or address.' },
        folderScope: { type: 'string', enum: ['all', 'inbox', 'archive', 'sent', 'starred'], description: 'Folder scope for search. Defaults to all (excluding trash).' },
        unread: { type: 'boolean', description: 'Only unread threads.' },
        hasAttachment: { type: 'boolean', description: 'Only threads with attachments.' },
        starred: { type: 'boolean', description: 'Only starred threads.' },
        since: { type: 'string', description: 'ISO date/time lower bound for the latest message.' },
        until: { type: 'string', description: 'ISO date/time upper bound (exclusive).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum results (default 15).' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.ok === false
          ? `搜索失败：${value.message || '未知错误'}`
          : `${value?.threads?.length ? `找到 ${value.total} 个邮件线程：\n${humanThreads(value.threads)}` : '没有找到匹配的邮件线程。'}${value?.hasMore ? '\n（结果较多，仅列出部分；可加筛选条件或翻页。）' : ''}`,
      }],
    },
    presentCall(args) {
      return { card: 'generic', title: `搜索邮件${args?.query ? `：${truncate(String(args.query), 40)}` : ''}`, kind: 'read', rawInput: args?.query ? String(args.query) : undefined }
    },
    async execute(args = {}) {
      const accounts = await safeAccounts(service)
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      const view = args.view || (query ? 'search' : 'inbox')
      if (view === 'drafts') throw new CodedError('bad_view', '草稿请直接在“我的邮件”页面中查看。', 400)
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 15))
      const result = service.listThreads({
        accountId: args.accountId || undefined,
        view,
        q: query,
        from: args.from || '',
        folderScope: args.folderScope || (view === 'search' ? 'all' : undefined),
        unread: Boolean(args.unread),
        hasAttachment: Boolean(args.hasAttachment),
        starred: Boolean(args.starred),
        since: isoToMs(args.since),
        until: isoToMs(args.until),
        limit,
        offset: 0,
        includeDone: false,
      })
      return {
        ok: true,
        total: result.total,
        hasMore: result.hasMore,
        accounts: accounts.map(account => ({ id: account.id, name: account.name, email: account.email, isDemo: account.isDemo })),
        threads: result.threads.map(thread => compactThread(thread)),
      }
    },
  }

  const readTool = {
    name: 'mail_read_thread',
    description: 'Read one mail thread in detail: message bodies, participants, dates, attachments and AI analysis with citations. Read-only and does not mark messages as read. Use mail_search first to find the thread id.',
    parameters: {
      type: 'object',
      properties: {
        threadId: { type: 'string', description: 'Thread id returned by mail_search or mail_focus.' },
        maxMessages: { type: 'integer', minimum: 1, maximum: 30, description: 'Maximum number of newest messages to include (default 12).' },
      },
      required: ['threadId'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.ok === false
          ? `读取失败：${value.message || '未知错误'}`
          : `已读取「${value?.thread?.subject || '邮件线程'}」，共 ${value?.messages?.length || 0} 封邮件${value?.omittedMessages ? `（另有 ${value.omittedMessages} 封较早邮件未展开）` : ''}。`,
      }],
    },
    presentCall(args) {
      return { card: 'generic', title: '阅读邮件线程', kind: 'read', rawInput: args?.threadId ? String(args.threadId) : undefined }
    },
    async execute(args = {}) {
      if (!args.threadId) throw new CodedError('bad_request', '缺少 threadId', 400)
      const detail = service.getThreadDetail(args.threadId)
      const maxMessages = Math.min(30, Math.max(1, Number(args.maxMessages) || 12))
      const all = detail.messages || []
      const picked = all.slice(-maxMessages)
      const messages = picked.map(message => ({
        id: message.id,
        subject: message.subject,
        direction: message.direction,
        date: message.date,
        sender: message.sender,
        replyTo: message.replyTo,
        to: message.to,
        cc: message.cc,
        unread: !message.seen,
        snippet: message.snippet,
        bodyText: truncate(message.bodyText || '', 6000),
        bodyTruncated: (message.bodyText || '').length > 6000,
        attachments: (message.attachments || []).map(attachment => ({
          id: attachment.id,
          filename: attachment.filename,
          contentType: attachment.contentType,
          size: attachment.size,
        })),
      }))
      return {
        ok: true,
        thread: compactThread(detail.thread),
        messages,
        omittedMessages: Math.max(0, all.length - picked.length),
        labels: (detail.labels || []).map(label => ({ id: label.id, name: label.name })),
        note: '正文为纯文本视图；HTML 格式、远程图片与附件内容请在“我的邮件”页面查看。AI 分析中的 messageId 可对应到上面的邮件 id。',
      }
    },
  }

  const focusTool = {
    name: 'mail_focus',
    description: 'Show the user\'s current focus list and threads waiting for a reply, with AI one-line summaries and action items. Read-only. Also returns account ids useful for other mail tools.',
    parameters: {
      type: 'object',
      properties: {
        accountId: { type: 'string', description: 'Optional account id. Defaults to the primary (non-demo) account.' },
        limit: { type: 'integer', minimum: 1, maximum: 30, description: 'Maximum focus threads to return (default 10).' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.ok === false
          ? `读取失败：${value.message || '未知错误'}`
          : `${value?.threads?.length ? `焦点与待回复（${value.counts?.focus ?? 0} 个焦点 / ${value.counts?.needsReply ?? 0} 个待回复）：\n${humanThreads(value.threads, { max: 10 })}` : '当前没有需要优先处理的邮件。'}`,
      }],
    },
    presentCall() {
      return { card: 'generic', title: '查看焦点与待回复', kind: 'read' }
    },
    async execute(args = {}) {
      const accounts = await safeAccounts(service)
      const account = pickAccount(accounts, args.accountId)
      if (!account) {
        return { ok: true, accounts: [], threads: [], counts: { inbox: 0, focus: 0, needsReply: 0 }, note: '还没有连接邮箱账户。' }
      }
      const limit = Math.min(30, Math.max(1, Number(args.limit) || 10))
      const focus = service.listThreads({ accountId: account.id, view: 'focus', limit, offset: 0, includeDone: false })
      const needsReply = service.listThreads({ accountId: account.id, view: 'needs_reply', limit, offset: 0 })
      const byId = new Map()
      for (const thread of [...focus.threads, ...needsReply.threads]) byId.set(thread.id, thread)
      return {
        ok: true,
        account: { id: account.id, name: account.name, email: account.email, isDemo: account.isDemo },
        accounts: accounts.map(item => ({ id: item.id, name: item.name, email: item.email, isDemo: item.isDemo })),
        counts: focus.counts,
        focusTotal: focus.total,
        needsReplyTotal: needsReply.total,
        threads: [...byId.values()].slice(0, limit).map(thread => compactThread(thread)),
      }
    },
  }

  const draftTool = {
    name: 'mail_draft',
    description: 'Prepare or AI-generate a local email draft. This NEVER sends email: the draft is saved in "我的邮件" and the user must review and press Send there. Use mode "reply"/"reply_all"/"forward" with threadId, or mode "new" with accountId. Pass instruction/intent to generate AI-written content (which overwrites the body), or pass subject/bodyText without instruction to save a manual draft. To edit an existing draft, pass draftId plus fields and/or instruction.',
    parameters: {
      type: 'object',
      properties: {
        accountId: { type: 'string', description: 'Account id. Required for a new draft; inferred from threadId or draftId otherwise.' },
        threadId: { type: 'string', description: 'Thread to reply to, reply-all, or forward. Also used as context for AI generation.' },
        draftId: { type: 'string', description: 'Existing draft id to update or regenerate.' },
        mode: { type: 'string', enum: ['new', 'reply', 'reply_all', 'forward'], description: 'Draft kind. Defaults to reply when threadId is given, or the existing draft kind.' },
        instruction: { type: 'string', description: 'Free-form instruction for the AI writer, e.g. "确认预算可以按 42 万锁定，但请对方把华东区单独列项".' },
        intent: { type: 'string', description: 'Short description of what the email should achieve.' },
        tone: { type: 'string', enum: ['professional', 'friendly', 'concise', 'formal'], description: 'Tone for AI-written content.' },
        to: { type: 'string', description: 'Comma-separated recipients for a new draft (overrides existing to).' },
        cc: { type: 'string', description: 'Comma-separated cc recipients.' },
        subject: { type: 'string', description: 'Subject line.' },
        bodyText: { type: 'string', description: 'Plain-text body. Without instruction/intent this saves the draft as written.' },
        lang: { type: 'string', enum: ['zh', 'en'], description: 'Language of AI-generated content (default zh).' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.ok === false
          ? `起草失败：${value.message || '未知错误'}`
          : `已保存草稿「${value?.draft?.subject || '(无主题)'}」（草稿 ID：${value?.draft?.id}）${value?.generated ? '，内容由 AI 起草' : ''}。尚未发送——请打开“我的邮件”检查收件人、正文与语气后，由你确认发送。`,
      }],
    },
    presentCall(args) {
      return { card: 'generic', title: `起草邮件${args?.mode ? `（${args.mode}）` : ''}`, kind: 'edit', rawInput: args?.threadId ? String(args.threadId) : undefined }
    },
    async execute(args = {}) {
      const accounts = await safeAccounts(service)
      let draft = null
      if (args.draftId) {
        draft = service.getDraft(args.draftId)
      } else if (args.threadId) {
        const thread = service.getThreadDetail(args.threadId).thread
        const mode = args.mode && args.mode !== 'new' ? args.mode : 'reply'
        draft = service.composeForThread(thread.id, mode).draft
      } else if (args.mode === 'new' || (!args.mode && (args.accountId || args.subject !== undefined || args.bodyText !== undefined || args.to !== undefined))) {
        const account = pickAccount(accounts, args.accountId)
        if (!account) throw new CodedError('not_found', '还没有可用的邮箱账户，请先在“我的邮件”中连接邮箱。', 400)
        draft = service.createDraft({
          accountId: account.id,
          kind: 'new',
          to: args.to || '',
          cc: args.cc || '',
          subject: args.subject || '',
          bodyText: args.bodyText || '',
        })
      } else {
        throw new CodedError('bad_request', '请提供 threadId（回复/转发）、draftId（编辑草稿）或 accountId（新邮件）。', 400)
      }
      // Manual field edits are applied before any AI generation.
      const patch = {}
      for (const key of ['to', 'cc', 'subject', 'bodyText']) {
        if (typeof args[key] === 'string') patch[key] = args[key]
      }
      if (Object.keys(patch).length) draft = service.updateDraft(draft.id, patch)
      const wantsAi = Boolean(args.instruction || args.intent)
      if (!wantsAi) {
        return { ok: true, draft, generated: false, sent: false, note: '草稿已保存在本机，尚未发送；请用户在“我的邮件”页面确认后发送。' }
      }
      const result = await service.generateDraft({
        draftId: draft.id,
        threadId: args.threadId || (draft.sourceThreadId || undefined),
        accountId: draft.accountId,
        mode: draft.kind || args.mode || 'new',
        intent: args.intent || '',
        instruction: args.instruction || '',
        tone: args.tone || 'professional',
        lang: args.lang || 'zh',
      })
      return { ok: true, draft: result.draft, thread: result.thread || null, generated: true, sent: false, provider: result.provider, model: result.model, note: 'AI 已将正文写入草稿，尚未发送；请用户在“我的邮件”页面确认收件人、正文与语气后发送。' }
    },
  }

  const organizeTool = {
    name: 'mail_organize',
    description: 'Apply a reversible mailbox action to up to 20 threads: archive, unarchive, trash, restore, star, unstar, mark_read, mark_unread, label, unlabel, focus_done, focus_undo. Every call asks the user for approval first. No permanent deletion is supported. Returns a batchId that can be passed to mail_undo within 24 hours.',
    parameters: {
      type: 'object',
      properties: {
        threadIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'Thread ids to change (1–20).' },
        action: { type: 'string', enum: ['archive', 'unarchive', 'trash', 'restore', 'star', 'unstar', 'mark_read', 'mark_unread', 'label', 'unlabel', 'focus_done', 'focus_undo'], description: 'Reversible action to apply.' },
        label: { type: 'string', description: 'Label name, required for label/unlabel.' },
        reason: { type: 'string', description: 'Short reason to show in the approval prompt.' },
      },
      required: ['threadIds', 'action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.ok === false
          ? `整理失败：${value.message || '未知错误'}`
          : value?.changed
            ? `${value.label || '已完成整理'}${value.warnings?.length ? `；注意：${value.warnings.join(' ')}` : ''}。可在 24 小时内用 mail_undo 撤销${value.batchId ? `（batchId: ${value.batchId}）` : ''}。`
            : value?.message || '邮件已处于目标状态，无需变更。',
      }],
    },
    presentCall(args) {
      const action = ACTION_TEXT[args?.action] || { zh: String(args?.action || '整理') }
      return { card: 'generic', title: `${action.zh || args?.action} ${Array.isArray(args?.threadIds) ? args.threadIds.length : 0} 个邮件线程`, kind: 'edit', rawInput: args?.label ? String(args.label) : undefined }
    },
    async execute(args = {}) {
      const result = await service.organizeThreads({
        threadIds: args.threadIds,
        action: args.action,
        label: args.label || '',
        actor: 'agent',
        lang: 'zh',
      })
      return { ok: true, ...result }
    },
  }

  const undoTool = {
    name: 'mail_undo',
    description: 'Undo a recent mail organization batch (within 24 hours). Omit batchId to undo the most recent available batch. Restores local state and best-effort server flags/folders. Returns what was restored and any warnings.',
    parameters: {
      type: 'object',
      properties: {
        batchId: { type: 'string', description: 'Batch id returned by mail_organize. Omit to undo the latest available action.' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.ok === false
          ? `撤销失败：${value.message || '未知错误'}`
          : `已撤销「${value.label || '最近一次操作'}」，还原 ${value.restored} 个线程${value.warnings?.length ? `；${value.warnings.join(' ')}` : '。'}`,
      }],
    },
    presentCall() {
      return { card: 'generic', title: '撤销最近一次邮件整理', kind: 'edit' }
    },
    async execute(args = {}) {
      return { ok: true, ...(await service.undoBatch({ batchId: args.batchId || null, actor: 'agent' })) }
    },
  }

  const tools = [searchTool, readTool, focusTool, draftTool, organizeTool, undoTool]
  for (const tool of tools) {
    ctx.effect(() => ctx.tools.register(tool), `dsh-my-email ${tool.name} tool`)
  }
}

/**
 * Ask for explicit user approval before the agent changes any mail state.
 * Draft creation stays approval-free because it never sends and stays local.
 */
export function registerToolApproval(ctx) {
  if (typeof ctx?.on !== 'function') return
  const register = () => ctx.on('tools/pre-execute', (exec, next) => {
    if (!exec || exec.name !== 'mail_organize') return next()
    const args = exec.arguments || {}
    const action = String(args.action || '')
    const text = ACTION_TEXT[action] || { zh: action || '整理邮件', en: action || 'Organize mail' }
    const count = Array.isArray(args.threadIds) ? args.threadIds.length : 0
    const labelPart = action === 'label' || action === 'unlabel' ? (args.label ? `「${args.label}」` : '') : ''
    const reasonText = typeof args.reason === 'string' && args.reason.trim()
      ? args.reason.trim().slice(0, 160)
      : `${text.zh}${labelPart} ${count} 个邮件线程`
    return Promise.resolve({
      kind: 'ask',
      reason: `Mail action: ${text.en} ${count} thread(s)${labelPart ? ` (label: ${labelPart.replace(/[「」]/g, '')})` : ''}. ${reasonText}`,
      displayReason: {
        en: `Apply "${text.en}"${labelPart ? ` with label "${labelPart.replace(/[「」]/g, '')}"` : ''} to ${count} email thread${count === 1 ? '' : 's'}? ${reasonText}`,
        zh: `是否对 ${count} 个邮件线程执行「${text.zh}${labelPart}」？${reasonText}`,
      },
    })
  })
  if (typeof ctx.effect === 'function') ctx.effect(register, 'dsh-my-email mail_organize approval gate')
  else register()
}

export const MAIL_TOOL_NAMES = Object.keys(TOOL_NAMES)
export const MAIL_TOOL_TITLES = TOOL_NAMES

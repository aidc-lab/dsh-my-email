import { CodedError } from './util.js'

const API_PREFIX = '/dsh-my-email/api'
const MAX_BODY_BYTES = 1024 * 1024

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

function sendFailure(res, status, code, message, extraHeaders = {}) {
  sendJson(res, status, { ok: false, code, message }, extraHeaders)
}

function readHeader(req, name) {
  const headers = req?.headers || {}
  const value = headers[name] ?? headers[name.toLowerCase()]
  if (typeof value === 'string') return value
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
  return ''
}

async function readJsonBody(req) {
  const method = String(req.method || 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return {}
  const contentType = readHeader(req, 'content-type').toLowerCase()
  if (!contentType.includes('application/json')) {
    throw new CodedError('bad_content_type', '请求格式不正确，请使用 JSON 提交。', 415)
  }
  const declared = Number(readHeader(req, 'content-length') || 0)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new CodedError('body_too_large', '请求内容过大，请精简后重试。', 413)
  }
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.length
    if (total > MAX_BODY_BYTES) throw new CodedError('body_too_large', '请求内容过大，请精简后重试。', 413)
    chunks.push(buffer)
  }
  if (!total) return {}
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new CodedError('bad_json', '请求内容不是有效的 JSON。', 400)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CodedError('bad_json', '请求内容格式不正确。', 400)
  }
  return parsed
}

function parseQuery(searchParams) {
  const bool = name => ['1', 'true', 'yes', 'on'].includes(String(searchParams.get(name) || '').toLowerCase())
  const int = name => {
    const raw = searchParams.get(name)
    if (raw === null || raw === '') return undefined
    const value = Number(raw)
    return Number.isFinite(value) ? value : undefined
  }
  const str = name => searchParams.get(name) ?? undefined
  const since = int('since')
  const until = int('until')
  return {
    accountId: str('accountId') || undefined,
    view: str('view') || undefined,
    limit: int('limit'),
    offset: int('offset'),
    q: str('q') || '',
    from: str('from') || '',
    labelId: str('labelId') || undefined,
    folderScope: str('folderScope') || undefined,
    unread: bool('unread'),
    hasAttachment: bool('hasAttachment'),
    starred: bool('starred'),
    includeDone: bool('includeDone'),
    since,
    until,
  }
}

function safeDecode(value) {
  try { return decodeURIComponent(value) } catch { throw new CodedError('bad_url', '请求地址格式不正确。', 400) }
}

function attachmentHeaders(attachment) {
  const rawName = String(attachment.filename || 'attachment.bin')
  const clean = rawName.replace(/[\r\n"\\]/g, '_').slice(0, 180) || 'attachment.bin'
  const ascii = clean.replace(/[^\x20-\x7e]/g, '_')
  const encoded = encodeURIComponent(clean)
  return {
    'content-type': attachment.contentType || 'application/octet-stream',
    'content-length': String(attachment.content?.length || 0),
    'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  }
}

/**
 * Create the authenticated API handler for the DSH web server prefix route.
 * All routes sit behind the host's session admission (`auth: 'required'`).
 */
export function createHandler(service) {
  const handler = async (req, res) => {
    try {
      const method = String(req.method || 'GET').toUpperCase()
      const rawUrl = req.url || '/'
      const url = new URL(rawUrl, 'http://dsh-my-email.local')
      const pathname = url.pathname
      if (pathname !== API_PREFIX && !pathname.startsWith(`${API_PREFIX}/`)) {
        sendFailure(res, 404, 'not_found', '接口不存在。')
        return
      }
      const endpoint = pathname.slice(API_PREFIX.length).replace(/\/+$/, '') || '/'
      const query = parseQuery(url.searchParams)
      const json = async () => {
        const body = await readJsonBody(req)
        return body
      }

      // ---------------------------------------------------------------- health / bootstrap
      if (endpoint === '/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, plugin: 'dsh-my-email' })
        return
      }
      if (endpoint === '/bootstrap' && method === 'GET') {
        sendJson(res, 200, { ok: true, ...(await service.getBootstrap({ accountId: query.accountId })) })
        return
      }

      // ---------------------------------------------------------------- threads
      if (endpoint === '/threads' && method === 'GET') {
        sendJson(res, 200, { ok: true, ...service.listThreads(query) })
        return
      }
      let match = endpoint.match(/^\/threads\/([^/]+)$/)
      if (match && method === 'GET') {
        const threadId = safeDecode(match[1])
        sendJson(res, 200, { ok: true, ...service.getThreadDetail(threadId) })
        return
      }
      match = endpoint.match(/^\/threads\/([^/]+)\/read$/)
      if (match && method === 'POST') {
        const threadId = safeDecode(match[1])
        sendJson(res, 200, { ok: true, ...service.markThreadRead(threadId) })
        return
      }
      match = endpoint.match(/^\/threads\/([^/]+)\/attachments\/([^/]+)$/)
      if (match && method === 'GET') {
        const threadId = safeDecode(match[1])
        const attachmentId = safeDecode(match[2])
        const attachment = service.getAttachment(threadId, attachmentId)
        const headers = attachmentHeaders(attachment)
        if (res.headersSent || res.writableEnded) return
        res.writeHead(200, headers)
        res.end(attachment.content)
        return
      }
      match = endpoint.match(/^\/threads\/([^/]+)\/compose$/)
      if (match && method === 'POST') {
        const threadId = safeDecode(match[1])
        const body = await json()
        sendJson(res, 200, { ok: true, ...service.composeForThread(threadId, body.kind || 'reply') })
        return
      }
      match = endpoint.match(/^\/threads\/([^/]+)\/analyze$/)
      if (match && method === 'POST') {
        const threadId = safeDecode(match[1])
        const body = await json()
        sendJson(res, 200, { ok: true, ...(await service.analyzeThread(threadId, { force: Boolean(body.force), lang: body.lang })) })
        return
      }
      match = endpoint.match(/^\/threads\/([^/]+)\/bucket$/)
      if (match && method === 'PATCH') {
        const threadId = safeDecode(match[1])
        const body = await json()
        const bucket = body.bucket === null || body.bucket === '' ? null : body.bucket
        sendJson(res, 200, { ok: true, ...(service.setManualBucket(threadId, bucket)) })
        return
      }
      match = endpoint.match(/^\/threads\/([^/]+)\/needs-reply$/)
      if (match && method === 'PATCH') {
        const threadId = safeDecode(match[1])
        const body = await json()
        const value = body.value === null || body.value === '' ? null : body.value
        sendJson(res, 200, { ok: true, ...(service.setNeedsReplyOverride(threadId, value)) })
        return
      }

      // ---------------------------------------------------------------- drafts
      if (endpoint === '/drafts' && method === 'POST') {
        const body = await json()
        sendJson(res, 200, { ok: true, draft: service.createDraft(body) })
        return
      }
      match = endpoint.match(/^\/drafts\/([^/]+)$/)
      if (match && method === 'PATCH') {
        const draftId = safeDecode(match[1])
        const body = await json()
        sendJson(res, 200, { ok: true, draft: service.updateDraft(draftId, body) })
        return
      }
      if (match && method === 'DELETE') {
        const draftId = safeDecode(match[1])
        sendJson(res, 200, { ok: true, ...service.deleteDraft(draftId) })
        return
      }
      match = endpoint.match(/^\/drafts\/([^/]+)\/send$/)
      if (match && method === 'POST') {
        const draftId = safeDecode(match[1])
        sendJson(res, 200, { ok: true, ...(await service.sendDraft(draftId)) })
        return
      }
      match = endpoint.match(/^\/drafts\/([^/]+)\/generate$/)
      if (match && method === 'POST') {
        const draftId = safeDecode(match[1])
        const body = await json()
        sendJson(res, 200, { ok: true, ...(await service.generateDraft({ ...body, draftId })) })
        return
      }

      // ---------------------------------------------------------------- batch actions
      if (endpoint === '/organize' && method === 'POST') {
        const body = await json()
        sendJson(res, 200, { ok: true, ...(await service.organizeThreads({
          threadIds: body.threadIds,
          action: body.action,
          label: body.label || '',
          actor: 'user',
          lang: body.lang,
        })) })
        return
      }
      if (endpoint === '/undo' && method === 'POST') {
        const body = await json()
        sendJson(res, 200, { ok: true, ...(await service.undoBatch({ batchId: body.batchId || null, actor: 'user' })) })
        return
      }

      // ---------------------------------------------------------------- AI
      if (endpoint === '/ai/state' && method === 'GET') {
        sendJson(res, 200, { ok: true, ai: await service.getAiState({ accountId: query.accountId || null }) })
        return
      }
      if (endpoint === '/ai/search' && method === 'POST') {
        const body = await json()
        sendJson(res, 200, { ok: true, ...(await service.searchWithAi({ accountId: body.accountId, query: body.query, lang: body.lang })) })
        return
      }
      match = endpoint.match(/^\/accounts\/([^/]+)\/analyze-pending$/)
      if (match && method === 'POST') {
        const accountId = safeDecode(match[1])
        const body = await json()
        sendJson(res, 200, { ok: true, ...(await service.analyzePending({ accountId, limit: body.limit })) })
        return
      }

      // ---------------------------------------------------------------- accounts
      if (endpoint === '/accounts' && method === 'POST') {
        const body = await json()
        sendJson(res, 200, { ok: true, account: await service.verifyAndAddAccount(body) })
        return
      }
      if (endpoint === '/accounts/demo' && method === 'POST') {
        sendJson(res, 200, { ok: true, account: await service.addDemoAccount() })
        return
      }
      match = endpoint.match(/^\/accounts\/([^/]+)$/)
      if (match && method === 'DELETE') {
        const accountId = safeDecode(match[1])
        sendJson(res, 200, { ok: true, ...(await service.removeAccount(accountId)) })
        return
      }
      match = endpoint.match(/^\/accounts\/([^/]+)\/sync$/)
      if (match && method === 'POST') {
        const accountId = safeDecode(match[1])
        sendJson(res, 200, { ok: true, ...(await service.syncNow(accountId)) })
        return
      }

      // ---------------------------------------------------------------- labels
      if (endpoint === '/labels' && method === 'POST') {
        const body = await json()
        sendJson(res, 200, { ok: true, ...(service.createLabel(body)) })
        return
      }

      // ---------------------------------------------------------------- settings
      if (endpoint === '/settings' && method === 'PATCH') {
        const body = await json()
        const settings = service.updateSettings(body)
        sendJson(res, 200, { ok: true, settings, ai: await service.getAiState({ settings }) })
        return
      }

      // ---------------------------------------------------------------- fallbacks
      const knownPath = [
        /^\/threads(\/[^/]+(\/(read|attachments\/[^/]+|compose|analyze|bucket|needs-reply))?)?$/,
        /^\/drafts(\/[^/]+(\/(send|generate))?)?$/,
        /^\/organize$/, /^\/undo$/, /^\/ai\/(state|search)$/,
        /^\/accounts(\/demo|\/[^/]+(\/sync|\/analyze-pending))?$/,
        /^\/labels$/, /^\/settings$/, /^\/(health|bootstrap)$/,
      ].some(pattern => pattern.test(endpoint))
      if (!knownPath) {
        sendFailure(res, 404, 'not_found', '接口不存在。')
        return
      }
      sendFailure(res, 405, 'method_not_allowed', `不支持的请求方法：${method}`, { allow: 'GET, POST, PATCH, DELETE' })
    } catch (error) {
      if (res.headersSent || res.writableEnded) return
      if (error instanceof CodedError) {
        sendFailure(res, error.status || 400, error.code || 'bad_request', error.message)
        return
      }
      try { service._log?.('error', `api failed: ${error?.stack || error}`) } catch { /* ignore */ }
      sendFailure(res, 500, 'internal_error', '服务暂时出了点问题，请稍后重试。')
    }
  }

  return { handler, apiPrefix: API_PREFIX }
}

export const API_PATH = API_PREFIX

const BASE = '/dsh-my-email/api'

export class ApiError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

function qs(params = {}) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let response
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError('无法连接邮件服务，请确认 DSH 正在运行后重试。', { code: 'network' })
  }
  let data = null
  const text = await response.text().catch(() => '')
  if (text) {
    try { data = JSON.parse(text) } catch { data = null }
  }
  if (!response.ok) {
    throw new ApiError(data?.message || `请求失败（${response.status}）`, {
      status: response.status,
      code: data?.code || '',
    })
  }
  if (data === null) throw new ApiError('邮件服务返回了无法解析的内容。', { status: response.status })
  return data
}

const enc = encodeURIComponent

export const api = {
  bootstrap(accountId) { return request(`/bootstrap${qs({ accountId })}`) },
  threads(params = {}) { return request(`/threads${qs(params)}`) },
  thread(id) { return request(`/threads/${enc(id)}`) },
  markRead(id) { return request(`/threads/${enc(id)}/read`, { method: 'POST', body: {} }) },
  analyze(id, options = {}) { return request(`/threads/${enc(id)}/analyze`, { method: 'POST', body: options }) },
  setBucket(id, bucket) { return request(`/threads/${enc(id)}/bucket`, { method: 'PATCH', body: { bucket } }) },
  setNeedsReply(id, value) { return request(`/threads/${enc(id)}/needs-reply`, { method: 'PATCH', body: { value } }) },
  createLabel(accountId, name, color = null) { return request('/labels', { method: 'POST', body: { accountId, name, color } }) },
  search(accountId, query, lang = 'zh') { return request('/ai/search', { method: 'POST', body: { accountId, query, lang } }) },
  organize(payload) { return request('/organize', { method: 'POST', body: payload }) },
  undo(batchId) { return request('/undo', { method: 'POST', body: batchId ? { batchId } : {} }) },
  composeThread(threadId, kind) { return request(`/threads/${enc(threadId)}/compose`, { method: 'POST', body: { kind } }) },
  createDraft(payload) { return request('/drafts', { method: 'POST', body: payload }) },
  updateDraft(id, payload) { return request(`/drafts/${enc(id)}`, { method: 'PATCH', body: payload }) },
  deleteDraft(id) { return request(`/drafts/${enc(id)}`, { method: 'DELETE' }) },
  generateDraft(id, payload) { return request(`/drafts/${enc(id)}/generate`, { method: 'POST', body: payload }) },
  sendDraft(id, payload = {}) { return request(`/drafts/${enc(id)}/send`, { method: 'POST', body: payload }) },
  addAccount(payload) { return request('/accounts', { method: 'POST', body: payload }) },
  addDemo() { return request('/accounts/demo', { method: 'POST', body: {} }) },
  removeAccount(id) { return request(`/accounts/${enc(id)}`, { method: 'DELETE' }) },
  syncAccount(id) { return request(`/accounts/${enc(id)}/sync`, { method: 'POST', body: {} }) },
  analyzePending(id, limit = 8) { return request(`/accounts/${enc(id)}/analyze-pending`, { method: 'POST', body: { limit } }) },
  updateSettings(patch) { return request('/settings', { method: 'PATCH', body: patch }) },
  aiState(accountId) { return request(`/ai/state${qs({ accountId })}`) },
  attachmentUrl(threadId, attachmentId) { return `${BASE}/threads/${enc(threadId)}/attachments/${enc(attachmentId)}` },
}

export const cx = (...parts) => parts.filter(Boolean).join(' ')

export const AI_BUCKETS = [
  { value: 'action', label: '需处理', hint: '需要你回复或采取行动' },
  { value: 'informational', label: '仅通知', hint: '值得知道，但无需行动' },
  { value: 'low_priority', label: '可稍后', hint: '推广、订阅或低价值内容' },
  { value: 'unclear', label: '待确认', hint: '信息不足，无法可靠判断' },
]

export function bucketMeta(bucket) {
  switch (bucket) {
    case 'action': return { label: '需处理', tone: 'accent' }
    case 'informational': return { label: '仅通知', tone: 'info' }
    case 'low_priority': return { label: '可稍后', tone: 'muted' }
    case 'unclear': return { label: '待确认', tone: 'warn' }
    default: return null
  }
}

export const FOLDER_LABELS = {
  inbox: '收件箱',
  sent: '已发送',
  archive: '已归档',
  spam: '垃圾邮件',
  trash: '已删除',
  draft: '草稿',
  all: '全部邮件',
}

export const SEARCH_FOLDER_OPTIONS = [
  { value: 'all', label: '全部邮件' },
  { value: 'inbox', label: '收件箱' },
  { value: 'sent', label: '已发送' },
  { value: 'archive', label: '已归档' },
]

export function pad2(n) { return String(n).padStart(2, '0') }

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function formatClock(ts) {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatListDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  if (sameDay(d, now)) return formatClock(ts)
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

export function formatShortDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  if (sameDay(d, now)) return `今天 ${formatClock(ts)}`
  const yesterday = new Date(now.getTime() - 86400000)
  if (sameDay(d, yesterday)) return `昨天 ${formatClock(ts)}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${formatClock(ts)}`
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${formatClock(ts)}`
}

export function formatFullDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${formatClock(ts)}`
}

export function formatRelative(ts) {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 0) return formatShortDate(ts)
  const minute = 60000
  if (diff < minute) return '刚刚'
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} 小时前`
  if (diff < 48 * 60 * minute) return '昨天'
  return formatShortDate(ts)
}

export function formatDue(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  if (sameDay(d, now)) return '今天'
  const tomorrow = new Date(now.getTime() + 86400000)
  if (sameDay(d, tomorrow)) return '明天'
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function oneLine(text, max = 120) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

export function senderLabel(message) {
  if (!message) return ''
  const sender = message.sender || {}
  return sender.name || sender.email || '未知发件人'
}

export function personLabel(person) {
  if (!person) return ''
  return person.name || person.email || ''
}

export function contactString(list) {
  if (!Array.isArray(list)) return ''
  return list.map(item => item?.email ? (item.name ? `${item.name} <${item.email}>` : item.email) : personLabel(item)).filter(Boolean).join(', ')
}

export function threadPeople(thread) {
  const participants = Array.isArray(thread?.participants) ? thread.participants : []
  if (!participants.length) return thread?.counterpart?.name || thread?.counterpart?.email || '未知联系人'
  return participants.slice(0, 3).map(person => personLabel(person)).filter(Boolean).join('、') + (participants.length > 3 ? ` 等 ${participants.length} 人` : '')
}

export function threadCounterpart(thread) {
  if (!thread) return { name: '未知联系人', email: '' }
  if (thread.counterpart?.name || thread.counterpart?.email) return thread.counterpart
  const participants = Array.isArray(thread.participants) ? thread.participants : []
  return participants[0] || { name: '未知联系人', email: '' }
}

export function splitEmailsForReply(kind, messages, accountEmail) {
  // Reply targets are resolved by the host. This helper only supplies a readable hint.
  if (kind === 'reply') return '回复发件人'
  if (kind === 'reply_all') return '回复全部'
  return '转发'
}

export function composeKindLabel(kind) {
  switch (kind) {
    case 'reply': return '回复'
    case 'reply_all': return '全部回复'
    case 'forward': return '转发'
    default: return '新邮件'
  }
}

export function filtersToParams(filters = {}) {
  const params = { view: 'search' }
  if (filters.q) params.q = filters.q
  if (filters.from) params.from = filters.from
  if (Number.isFinite(filters.since)) params.since = filters.since
  if (Number.isFinite(filters.until)) params.until = filters.until
  if (filters.folderScope && filters.folderScope !== 'all') params.folderScope = filters.folderScope
  if (filters.unread) params.unread = true
  if (filters.hasAttachment) params.hasAttachment = true
  if (filters.starred) params.starred = true
  return params
}

export function filtersToChips(filters = {}) {
  const chips = []
  if (filters.q) chips.push({ key: 'q', label: `关键词「${oneLine(filters.q, 24)}」` })
  if (filters.from) chips.push({ key: 'from', label: `来自 ${filters.from}` })
  if (Number.isFinite(filters.since) || Number.isFinite(filters.until)) {
    let label = ''
    if (Number.isFinite(filters.since) && Number.isFinite(filters.until)) label = `${formatShortDate(filters.since).split(' ')[0]} – ${formatShortDate(filters.until).split(' ')[0]}`
    else if (Number.isFinite(filters.since)) label = `${formatShortDate(filters.since).split(' ')[0]} 之后`
    else label = `${formatShortDate(filters.until).split(' ')[0]} 之前`
    chips.push({ key: 'time', label })
  }
  if (filters.folderScope && filters.folderScope !== 'all') chips.push({ key: 'folderScope', label: FOLDER_LABELS[filters.folderScope] || '指定文件夹' })
  if (filters.unread) chips.push({ key: 'unread', label: '未读' })
  if (filters.hasAttachment) chips.push({ key: 'hasAttachment', label: '有附件' })
  if (filters.starred) chips.push({ key: 'starred', label: '已加星标' })
  return chips
}

export function clearFilter(filters = {}, key) {
  const next = { ...filters }
  if (key === 'time') { next.since = null; next.until = null }
  else if (key === 'folderScope') next.folderScope = 'all'
  else if (key === 'unread' || key === 'hasAttachment' || key === 'starred') next[key] = false
  else next[key] = ''
  return next
}

export function emptyFilters() {
  return { q: '', from: '', since: null, until: null, folderScope: 'all', unread: false, hasAttachment: false, starred: false }
}

export function summarizeFilters(filters = {}) {
  const parts = []
  if (filters.q) parts.push(`关键词「${oneLine(filters.q, 30)}」`)
  if (filters.from) parts.push(`来自 ${filters.from}`)
  if (Number.isFinite(filters.since) && Number.isFinite(filters.until)) parts.push(`时间在 ${formatShortDate(filters.since).split(' ')[0]} 至 ${formatShortDate(filters.until).split(' ')[0]}`)
  else if (Number.isFinite(filters.since)) parts.push(`时间晚于 ${formatShortDate(filters.since).split(' ')[0]}`)
  else if (Number.isFinite(filters.until)) parts.push(`时间早于 ${formatShortDate(filters.until).split(' ')[0]}`)
  if (filters.folderScope && filters.folderScope !== 'all') parts.push(`位于${FOLDER_LABELS[filters.folderScope] || '指定文件夹'}`)
  if (filters.unread) parts.push('未读')
  if (filters.hasAttachment) parts.push('带附件')
  if (filters.starred) parts.push('已加星标')
  return parts.length ? `已按 ${parts.join('、')} 筛选` : '未设置筛选条件'
}

export function viewTitle(view, labels = [], searchState = null) {
  if (view === 'search') return '搜索结果'
  if (view === 'focus') return '今日聚焦'
  if (view === 'needs_reply') return '待我回复'
  if (view === 'inbox') return '收件箱'
  if (view === 'starred') return '已加星标'
  if (view === 'sent') return '已发送'
  if (view === 'drafts') return '草稿'
  if (view === 'archive') return '已归档'
  if (view === 'trash') return '已删除'
  if (typeof view === 'string' && view.startsWith('label:')) {
    const id = view.slice(6)
    return labels.find(label => label.id === id)?.name || '标签'
  }
  return '邮件'
}

export function viewSubtitle(view, { labels = [], title = '' } = {}) {
  if (view === 'focus') return '先处理重要的，其余稍后再看。'
  if (view === 'needs_reply') return '等你回应的邮件，按优先级排好了。'
  if (view === 'inbox') return '所有新邮件，按时间排序。'
  if (view === 'starred') return '你标记为重要的邮件。'
  if (view === 'sent') return '已发出的邮件。'
  if (view === 'drafts') return '自动保存在本机的草稿。'
  if (view === 'archive') return '已归档，随时可搜索。'
  if (view === 'trash') return '删除的邮件可在这里恢复。'
  if (view === 'search') return '先看关键判断，再读原文。'
  if (typeof view === 'string' && view.startsWith('label:')) return `标签「${title}」下的邮件。`
  return ''
}

export function kindLabel(kind) {
  if (kind === 'reply') return '回复'
  if (kind === 'reply_all') return '回复全部'
  if (kind === 'forward') return '转发'
  return '新邮件'
}

export function messageAnchorId(messageId) {
  return `msg-${String(messageId || '').replace(/[^a-zA-Z0-9_-]/g, '')}`
}

export function toneLabel(tone) {
  switch (tone) {
    case 'friendly': return '友好'
    case 'concise': return '简洁'
    case 'formal': return '正式'
    default: return '专业'
  }
}

export function parseModelValue(value) {
  const index = String(value || '').indexOf('::')
  if (index < 0) return { provider: '', model: '' }
  return { provider: value.slice(0, index), model: value.slice(index + 2) }
}

export function modelValue(provider, model) {
  return provider && model ? `${provider}::${model}` : ''
}

export function modelLabel(route) {
  if (!route || !route.provider) return ''
  return route.model || route.provider
}

export function relativeLabelForBatch(batch) {
  if (!batch) return ''
  return formatRelative(batch.createdAt)
}

export function initialChar(name) {
  const text = String(name || '').trim()
  if (!text) return '邮'
  // Prefer the first CJK character or Latin initial.
  const clean = text.replace(/^["'\s]+/, '')
  return clean.slice(0, 1).toUpperCase()
}

export function accountTitle(account) {
  return account?.name || account?.senderName || account?.email || '邮箱'
}

export function warningList(result) {
  if (!result) return []
  if (Array.isArray(result.warnings)) return result.warnings.filter(Boolean)
  if (result.warning) return [result.warning]
  return []
}

export function hasAttachmentReminder(subject, body) {
  const text = `${subject || ''}\n${body || ''}`
  return /(附件|attach|enclosed|enclosure|attaché)/i.test(text)
}

export function initialsFromEmail(email) {
  const local = String(email || '').split('@')[0] || '邮'
  return local.slice(0, 1).toUpperCase()
}

const LEGACY_THEME_COLORS = {
  // previous powder-blue palette (v0.2)
  '#3f6f96': '#1d5ff5',
  '#4d8069': '#0b7f5e',
  '#9a6a34': '#b45f06',
  '#a85f52': '#cc4037',
  '#756399': '#6d4ae0',
  '#55799c': '#0a76aa',
  '#9b5f75': '#c13d80',
  // v0.1 slate palette
  '#58738d': '#1d5ff5',
  '#9a7447': '#b45f06',
  '#4f7b6a': '#0b7f5e',
  '#776a8e': '#6d4ae0',
  '#9c5f5d': '#cc4037',
  '#557b85': '#0a76aa',
  '#667583': '#c13d80',
  '#a36f66': '#cc4037',
  '#4f8079': '#0b7f5e',
  '#a1814e': '#b45f06',
  '#7e6e98': '#6d4ae0',
  '#567f9c': '#0a76aa',
  // previous sea-glass palette
  '#33757f': '#1d5ff5',
  '#4b7b64': '#0b7f5e',
  '#9a6a38': '#b45f06',
  '#a65e51': '#cc4037',
  '#6f6290': '#6d4ae0',
  '#467594': '#0a76aa',
  '#9b5a6c': '#c13d80',
  '#a86252': '#cc4037',
  '#467f69': '#0b7f5e',
  '#8f6a38': '#b45f06',
  '#716a97': '#6d4ae0',
  '#437695': '#0a76aa',
  '#357981': '#1d5ff5',
}

// Accounts and labels saved under earlier palettes keep their stored color;
// map those legacy tones to the current Spark palette at render time.
export function themeColor(color) {
  if (!color) return color
  return LEGACY_THEME_COLORS[String(color).toLowerCase()] || color
}

export function colorFromString(text) {
  const palette = ['#1d5ff5', '#0b7f5e', '#b45f06', '#cc4037', '#6d4ae0', '#0a76aa', '#c13d80']
  let hash = 0
  for (const ch of String(text || '')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0
  return palette[hash % palette.length]
}

export function shortProviderLabel(provider) {
  switch (provider) {
    case 'gmail': return 'Gmail'
    case 'outlook': return 'Outlook'
    case 'qq': return 'QQ 邮箱'
    case '163': return '网易 163'
    case '126': return '网易 126'
    case 'icloud': return 'iCloud'
    case 'custom': return 'IMAP'
    default: return provider || 'IMAP'
  }
}

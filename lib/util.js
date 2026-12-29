import { createHash, randomBytes } from 'node:crypto'
import sanitizeHtml from 'sanitize-html'

export const AI_PROMPT_VERSION = 'mail-analysis-2026-12-28.v1'
export const BUNDLE_NAME = 'dsh-my-email'
export const CREDENTIAL_PREFIX = 'dsh-my-email/account-'

export function nowMs() {
  return Date.now()
}

export function newId(prefix) {
  return `${prefix}_${randomBytes(9).toString('hex')}`
}

export function iso(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return null
  return new Date(Number(ms)).toISOString()
}

export function toMs(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : null
}

export class CodedError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message)
    this.name = 'CodedError'
    this.code = code
    this.status = status
    if (details !== undefined) this.details = details
  }
}

export function jsonParse(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

export function truncate(value, max = 160) {
  const str = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (str.length <= max) return str
  return `${str.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

export function cleanMessageId(value) {
  if (!value) return null
  const first = Array.isArray(value) ? value[0] : value
  const text = String(first ?? '').trim().replace(/^<+/, '').replace(/>+$/, '')
  return text || null
}

export function normaliseReferenceList(value) {
  if (!value) return []
  const list = Array.isArray(value) ? value : String(value).split(/\s+/)
  const out = []
  for (const item of list) {
    const id = cleanMessageId(item)
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

const SUBJECT_PREFIX = /^\s*(?:(?:re|fwd?|fw|回复|答复|转发)\s*[:：]\s*)+/iu

export function displaySubject(subject) {
  let value = String(subject ?? '').replace(/[\r\n\t]+/g, ' ').trim()
  if (!value) return '（无主题）'
  const stripped = value.replace(SUBJECT_PREFIX, '').trim()
  return stripped || value
}

export function subjectKey(subject) {
  return displaySubject(subject).toLowerCase().replace(/\s+/g, ' ').trim()
}

export function stripReplyPrefix(subject) {
  return displaySubject(subject)
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function textToHtml(text) {
  const value = String(text ?? '').replace(/\r\n?/g, '\n')
  if (!value.trim()) return ''
  return value
    .split(/\n{2,}/)
    .map(block => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

export function isEmail(value) {
  return /^[^\s@<>()",;:[\]]+@[^\s@<>()",;:[\]]+\.[^\s@<>()",;:[\]]+$/u.test(String(value ?? '').trim())
}

/**
 * Parse a comma/semicolon separated address list, or an array of such strings
 * or `{name,email}` objects. Returns `{name,email}` objects with lowercase
 * deduplication by address.
 */
export function parseContactsInput(input, field = 'address', options = {}) {
  const allowEmpty = options.allowEmpty !== false
  if (input === null || input === undefined || input === '') {
    if (allowEmpty) return []
    throw new CodedError('bad_address', `${field} 不能为空`)
  }
  const raw = Array.isArray(input) ? input : String(input).split(/[,;，；]+/u)
  const out = []
  const seen = new Set()
  for (const entry of raw) {
    if (entry === null || entry === undefined) continue
    let name = ''
    let email = ''
    if (typeof entry === 'object') {
      email = String(entry.email ?? '').trim()
      name = String(entry.name ?? '').trim()
    } else {
      const text = String(entry).trim()
      if (!text) continue
      const angle = text.match(/^(.*?)<([^<>]+)>\s*$/u)
      if (angle) {
        name = angle[1].trim().replace(/^["']|["']$/g, '').trim()
        email = angle[2].trim()
      } else {
        email = text
      }
    }
    email = email.toLowerCase()
    if (!isEmail(email)) {
      throw new CodedError('bad_address', `${field} 中的邮箱地址格式不正确：${email || '(空)'}`)
    }
    const key = email
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ name: truncate(name, 80), email })
    if (out.length > 60) throw new CodedError('too_many_recipients', `${field} 中收件人过多`)
  }
  return out
}

export function formatAddress(contact) {
  const c = contact && typeof contact === 'object' ? contact : { email: String(contact ?? '') }
  const email = String(c.email ?? '').trim()
  const name = String(c.name ?? '').trim()
  if (!email) return name
  return name ? `${name} <${email}>` : email
}

export function formatAddressList(list) {
  if (!Array.isArray(list)) return ''
  return list.map(formatAddress).filter(Boolean).join(', ')
}

export function contactKey(contact) {
  return String(contact?.email ?? '').trim().toLowerCase()
}

export function safeFilename(name, fallback = 'attachment') {
  const base = String(name ?? '').replace(/[\r\n]/g, '').split(/[\\/]/).pop().trim()
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').slice(0, 160)
  return cleaned || fallback
}

/**
 * Sanitize an email HTML body for isolated iframe rendering.
 * - scripts, forms, iframes, stylesheets, event handlers and inline styles are stripped.
 * - remote images are removed unless `allowImages` is true.
 * - links open in a new tab and get rel=noopener.
 */
export function sanitiseEmailHtml(input, { allowImages = false } = {}) {
  const source = String(input ?? '')
  const blockedImages = (source.match(/<img\b/gi) || []).length
  const baseTags = [
    'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'p', 'br', 'div', 'span',
    'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'hr', 'font', 'center', 'small',
    'sub', 'sup', 'dl', 'dt', 'dd',
  ]
  const allowedTags = allowImages ? [...baseTags, 'img'] : baseTags
  const allowedAttributes = {
    a: ['href', 'name', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'referrerpolicy'],
    table: ['border', 'cellpadding', 'cellspacing', 'width', 'align', 'bgcolor'],
    tr: ['align', 'valign', 'bgcolor', 'height'],
    td: ['colspan', 'rowspan', 'width', 'height', 'align', 'valign', 'bgcolor'],
    th: ['colspan', 'rowspan', 'width', 'height', 'align', 'valign', 'bgcolor'],
    font: ['color', 'face', 'size'],
    '*': ['dir', 'lang', 'title'],
  }
  if (allowImages) {
    allowedAttributes.table.push('background')
    allowedAttributes.tr.push('background')
    allowedAttributes.td.push('background')
  }
  const transformTags = {
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        ...attribs,
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
      },
    }),
  }
  if (allowImages) {
    transformTags.img = (tagName, attribs) => ({
      tagName,
      attribs: {
        ...attribs,
        loading: 'lazy',
        referrerpolicy: 'no-referrer',
      },
    })
  }
  const clean = sanitizeHtml(source, {
    allowedTags,
    allowedAttributes,
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: allowImages
      ? { img: ['http', 'https', 'data'] }
      : {},
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'template', 'title', 'head'],
    transformTags,
  })
  return { html: clean, blockedImages: allowImages ? 0 : blockedImages }
}

export function normalizeEmailForReply(subject) {
  const value = String(subject ?? '').trim()
  if (!value) return 'Re: （无主题）'
  if (/^(?:re|回复)\s*[:：]/iu.test(value)) return value
  return `Re: ${value}`
}

export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

export const ACCOUNT_COLORS = ['#1d5ff5', '#cc4037', '#0b7f5e', '#b45f06', '#6d4ae0', '#0a76aa']

export function colorForIndex(index) {
  return ACCOUNT_COLORS[index % ACCOUNT_COLORS.length]
}

export function labelColor(name) {
  const palette = ['#1d5ff5', '#0b7f5e', '#b45f06', '#cc4037', '#6d4ae0', '#0a76aa', '#c13d80']
  let hash = 0
  for (const ch of String(name)) hash = (hash * 31 + ch.codePointAt(0)) >>> 0
  return palette[hash % palette.length]
}

import nodemailer from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer/index.js'
import { ImapFlow } from 'imapflow'
import { CodedError, formatAddress, formatAddressList, isEmail, newId, nowMs } from './util.js'
import { resolveFoldersFromList, resolveStoredFolders } from './imap.js'

function cleanHeader(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim()
}

export function messageIdFor(account, prefix = 'msg') {
  const domain = String(account.email || 'local').split('@')[1] || 'local.dsh'
  return `${newId(prefix)}.${Date.now()}@${domain}`
}

/**
 * Build the raw RFC 5322 message once. The same buffer is handed to SMTP and
 * appended to the Sent mailbox, so the saved copy matches what was delivered.
 */
export async function buildRawMessage({ account, to, cc, bcc, subject, text, html, messageId, inReplyTo, references, attachments }) {
  const sender = { name: account.senderName || '', email: account.email }
  const recipients = [...(to || []), ...(cc || []), ...(bcc || [])]
  if (!recipients.length) throw new CodedError('no_recipients', '请至少填写一位收件人', 400)
  for (const contact of recipients) {
    if (!isEmail(contact.email)) throw new CodedError('bad_address', `收件人邮箱格式不正确：${contact.email || '(空)'}`, 400)
  }
  if (!isEmail(sender.email)) throw new CodedError('bad_sender', '发件邮箱地址无效，请检查账户设置', 400)
  const id = cleanHeader(messageId) || messageIdFor(account)
  const mail = {
    from: formatAddress(sender),
    to: formatAddressList(to || []),
    cc: (cc || []).length ? formatAddressList(cc || []) : undefined,
    bcc: (bcc || []).length ? formatAddressList(bcc || []) : undefined,
    subject: cleanHeader(subject) || '（无主题）',
    text: String(text ?? ''),
    html: html || undefined,
    messageId: `<${id.replace(/^<|>$/g, '')}>`,
    inReplyTo: inReplyTo ? `<${String(inReplyTo).replace(/^<|>$/g, '')}>` : undefined,
    references: Array.isArray(references) && references.length
      ? references.map(r => `<${String(r).replace(/^<|>$/g, '')}>`).join(' ')
      : undefined,
    attachments: (attachments || []).map(att => ({
      filename: att.filename,
      content: att.content,
      contentType: att.contentType,
      contentDisposition: att.contentDisposition || 'attachment',
    })),
    date: new Date(),
  }
  const raw = await new Promise((resolve, reject) => {
    const compiled = new MailComposer(mail).compile()
    compiled.build((error, message) => {
      if (error) reject(error)
      else resolve(message)
    })
  })
  return { raw, messageId: id.replace(/^<|>$/g, ''), envelope: { from: sender.email, to: recipients.map(r => r.email) } }
}

function transportFor(account, password) {
  if (!account?.smtpHost) throw new CodedError('smtp_not_configured', '该账户尚未配置 SMTP 服务器', 400)
  if (!password) throw new CodedError('smtp_no_password', '未找到该账户的邮箱授权码，请到设置中重新保存', 400)
  return nodemailer.createTransport({
    host: account.smtpHost,
    port: Number(account.smtpPort) || (account.smtpSecure ? 465 : 587),
    secure: account.smtpSecure !== false,
    auth: { user: account.username || account.email, pass: password },
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
  })
}

export async function verifySmtp(account, password) {
  const transport = transportFor(account, password)
  try {
    await transport.verify()
    return { ok: true }
  } finally {
    try { transport.close() } catch { /* ignore */ }
  }
}

export async function sendSmtp(account, password, { raw, envelope }) {
  const transport = transportFor(account, password)
  try {
    const info = await transport.sendMail({ envelope, raw })
    const rejected = Array.isArray(info.rejected) ? info.rejected : []
    if (rejected.length) {
      throw new CodedError('smtp_rejected', `服务器拒收了部分收件人：${rejected.join(', ')}`, 502)
    }
    return { ok: true, response: String(info.response || '').slice(0, 300), accepted: info.accepted || envelope.to }
  } finally {
    try { transport.close() } catch { /* ignore */ }
  }
}

/**
 * Append the already-built raw message to the server's Sent mailbox. This is
 * purely a convenience mirror: failure never rolls back an accepted send.
 */
export async function appendToSent(account, password, raw) {
  if (!account?.imapHost || !password) return { ok: false, warning: 'not_configured' }
  const client = new ImapFlow({
    host: account.imapHost,
    port: Number(account.imapPort) || (account.imapSecure ? 993 : 143),
    secure: account.imapSecure !== false,
    auth: { user: account.username || account.email, pass: password },
    logger: false,
    socketTimeout: 45000,
    greetingTimeout: 15000,
  })
  client.on('error', () => {})
  try {
    await client.connect()
    let sentPath = resolveStoredFolders(account).sent
    if (!sentPath) {
      try {
        const list = await client.list()
        sentPath = resolveFoldersFromList(list).sent
        if (sentPath) {
          // Persist only the discovered sent path; keep the rest from account.folders.
          account.folders = { ...(account.folders || {}), sent: sentPath }
        }
      } catch { /* ignore */ }
    }
    if (!sentPath) return { ok: false, warning: '未找到“已发送”文件夹，未写入服务器副本。' }
    const result = await client.append(sentPath, raw, ['\\Seen'], new Date())
    return { ok: true, ...(result?.uid ? { uid: Number(result.uid) } : {}) }
  } catch (error) {
    return { ok: false, warning: `邮件已发送，但写入“已发送”失败：${String(error?.message || error).slice(0, 160)}` }
  } finally {
    try {
      if (client.usable) await client.logout()
      else client.close()
    } catch {
      try { client.close() } catch { /* ignore */ }
    }
  }
}

export { nowMs }

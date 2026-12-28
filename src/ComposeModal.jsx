import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import { ConfirmDialog, Modal, Segmented, Spinner } from './ui.jsx'
import { api } from './api.js'
import { contactString, cx, hasAttachmentReminder, kindLabel, toneLabel } from './utils.js'

function fieldsFromDraft(draft) {
  return {
    toText: contactString(draft?.to || []),
    ccText: contactString(draft?.cc || []),
    bccText: contactString(draft?.bcc || []),
    subject: draft?.subject || '',
    bodyText: draft?.bodyText || '',
  }
}

function serializeFields(fields) {
  return JSON.stringify({
    toText: fields.toText ?? '',
    ccText: fields.ccText ?? '',
    bccText: fields.bccText ?? '',
    subject: fields.subject ?? '',
    bodyText: fields.bodyText ?? '',
  })
}

function hasAnyContent(fields) {
  return ['toText', 'ccText', 'bccText', 'subject', 'bodyText'].some(key => String(fields[key] || '').trim().length > 0)
}

const TONE_OPTIONS = [
  { value: 'concise', label: '简洁' },
  { value: 'friendly', label: '友好' },
  { value: 'professional', label: '专业' },
  { value: 'formal', label: '正式' },
]

function intentPresets(kind) {
  if (kind === 'forward') return ['请对方查收，并说明希望对方如何跟进', '简要说明背景，请对方参考']
  if (kind === 'new') return ['约对方沟通时间，并说明来意', '感谢对方的帮助，并说明下一步', '发送一份资料，并请对方反馈']
  return ['确认收到，并同意对方的安排', '礼貌婉拒，并说明原因', '询问更多细节，以便我进一步确认', '感谢对方，并说明下一步计划']
}

function composeTitle(kind) {
  if (kind === 'reply') return '回复邮件'
  if (kind === 'reply_all') return '回复全部'
  if (kind === 'forward') return '转发邮件'
  return '写邮件'
}

export default function ComposeModal({
  compose,
  account,
  ai,
  onClose,
  onSent,
  onOpenSettings,
  onNotify,
}) {
  const initial = compose?.draft || null
  const thread = compose?.thread || null
  const kind = compose?.kind || initial?.kind || 'new'
  const initialFields = useMemo(() => fieldsFromDraft(initial), [initial])
  const initialSnapshot = serializeFields(initialFields)
  const initialHasBody = Boolean(initialFields.bodyText.trim())

  const [toText, setToText] = useState(initialFields.toText)
  const [ccText, setCcText] = useState(initialFields.ccText)
  const [bccText, setBccText] = useState(initialFields.bccText)
  const [subject, setSubject] = useState(initialFields.subject)
  const [bodyText, setBodyText] = useState(initialFields.bodyText)
  const [showCc, setShowCc] = useState(Boolean(initialFields.ccText.trim()))
  const [showBcc, setShowBcc] = useState(Boolean(initialFields.bccText.trim()))
  const [baseline, setBaseline] = useState(initialSnapshot)
  const [draftId, setDraftId] = useState(initial?.id || null)
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState(null)
  const [error, setError] = useState('')
  const [attachmentAsk, setAttachmentAsk] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [intent, setIntent] = useState('')
  const [instruction, setInstruction] = useState('')
  const [tone, setTone] = useState('professional')
  const [overwriteAsk, setOverwriteAsk] = useState(false)
  const [aiGenerated, setAiGenerated] = useState(Boolean(initial?.aiGenerated))
  const [undoSnapshot, setUndoSnapshot] = useState(null)
  const [aiMeta, setAiMeta] = useState(null)

  const draftIdRef = useRef(initial?.id || null)
  const createdByUsRef = useRef(Boolean(initial && compose?.reused === false))
  const saveChainRef = useRef(Promise.resolve())
  const pendingSavesRef = useRef(0)
  const autoStartedRef = useRef(false)
  const closingRef = useRef(false)

  const fields = { toText, ccText, bccText, subject, bodyText }
  const snapshot = serializeFields(fields)
  const isDirty = snapshot !== baseline
  const hasContent = hasAnyContent(fields)
  const busy = sending || generating || saving
  const demoAccount = Boolean(account?.isDemo)
  const presets = intentPresets(kind)
  const canUseAi = Boolean(ai?.available)

  function buildPayload(fieldsOverride = fields) {
    return {
      to: fieldsOverride.toText,
      cc: fieldsOverride.ccText,
      bcc: fieldsOverride.bccText,
      subject: fieldsOverride.subject,
      bodyText: fieldsOverride.bodyText,
    }
  }

  function trackSave(promise) {
    pendingSavesRef.current += 1
    setSaving(true)
    return promise.finally(() => {
      pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1)
      setSaving(pendingSavesRef.current > 0)
    })
  }

  function enqueueSave({ force = false, fieldsOverride = null } = {}) {
    const payloadFields = fieldsOverride || fields
    const payload = buildPayload(payloadFields)
    const payloadSnapshot = serializeFields(payloadFields)
    if (!draftIdRef.current && !force && !hasAnyContent(payloadFields)) return Promise.resolve(null)
    const task = saveChainRef.current
      .catch(() => {})
      .then(async () => {
        let id = draftIdRef.current
        if (!id) {
          const result = await api.createDraft({ accountId: account.id, ...payload })
          id = result.draft?.id
          if (!id) throw new Error('草稿创建失败')
          draftIdRef.current = id
          createdByUsRef.current = true
          setDraftId(id)
        } else {
          await api.updateDraft(id, payload)
        }
        setBaseline(payloadSnapshot)
        setLastSavedAt(Date.now())
        return id
      })
    saveChainRef.current = task
    return task
  }

  useEffect(() => {
    if (!isDirty || sending || generating || closingRef.current) return undefined
    const timer = window.setTimeout(() => {
      if (closingRef.current) return
      const payloadFields = { toText, ccText, bccText, subject, bodyText }
      if (!draftIdRef.current && !hasAnyContent(payloadFields)) return
      trackSave(enqueueSave({ fieldsOverride: payloadFields })).catch(saveError => {
        setError(`草稿自动保存失败：${saveError?.message || '请稍后重试'}`)
      })
    }, 1000)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, isDirty, sending, generating])

  useEffect(() => {
    if (autoStartedRef.current) return undefined
    autoStartedRef.current = true
    if (!compose?.autoGenerate) return undefined
    setAiOpen(true)
    const defaultIntent = kind === 'forward'
      ? '请对方查收，并简要说明转发这封邮件的原因。'
      : kind === 'new'
        ? '写一封简洁、得体的邮件，清楚表达来意。'
        : '回复这封邮件，回应对方的请求并明确下一步。'
    setIntent(defaultIntent)
    // 已有正文的复用草稿不自动覆盖，交给用户决定追加还是替换。
    if (!ai?.available || initialHasBody) return undefined
    const timer = window.setTimeout(() => {
      generateDraftNow('replace', defaultIntent, 'professional')
    }, 120)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function generateDraftNow(modeArg = 'replace', intentArg = null, toneArg = null) {
    if (generating || sending || !account) return
    const useIntent = String(intentArg ?? intent).trim()
    if (!useIntent) {
      setError('请先告诉 AI 你想怎么回复，例如「确认收到并同意对方的安排」。')
      return
    }
    if (!canUseAi) {
      setError('还没有可用的 AI 模型。请到「设置 → AI 与隐私」连接模型后再试。')
      return
    }
    const previous = { subject, bodyText }
    const useTone = toneArg || tone
    setOverwriteAsk(false)
    setGenerating(true)
    setError('')
    try {
      const id = await trackSave(enqueueSave({ force: true }))
      const result = await api.generateDraft(id, {
        threadId: thread?.id || initial?.sourceThreadId || null,
        mode: kind === 'new' ? 'new' : kind,
        intent: useIntent,
        instruction: String(instruction || '').trim(),
        tone: useTone,
        accountId: account.id,
      })
      const generatedBody = String(result.draft?.bodyText ?? '')
      const generatedSubject = String(result.draft?.subject ?? '')
      const nextSubject = previous.subject.trim() ? previous.subject : generatedSubject
      let nextBody = generatedBody
      if (modeArg === 'append' && previous.bodyText.trim()) {
        nextBody = `${previous.bodyText.replace(/\s+$/, '')}\n\n${generatedBody.trim()}`
      }
      const changedByClient = nextSubject !== generatedSubject || nextBody !== generatedBody
      if (changedByClient) {
        await api.updateDraft(id, { subject: nextSubject, bodyText: nextBody })
      }
      const finalFields = { toText, ccText, bccText, subject: nextSubject, bodyText: nextBody }
      setSubject(nextSubject)
      setBodyText(nextBody)
      setBaseline(serializeFields(finalFields))
      setLastSavedAt(Date.now())
      setAiGenerated(true)
      setAiMeta({ provider: result.provider || '', model: result.model || '' })
      if (previous.bodyText.trim() || (previous.subject.trim() && previous.subject !== nextSubject)) {
        setUndoSnapshot(previous)
      }
    } catch (generateError) {
      setError(`AI 起草失败：${generateError?.message || '请稍后重试'}`)
    } finally {
      setGenerating(false)
    }
  }

  function handleGenerateClick() {
    if (generating || sending) return
    if (!intent.trim()) {
      setError('请先告诉 AI 你想怎么回复，例如「确认收到并同意对方的安排」。')
      return
    }
    if (!canUseAi) {
      setError('还没有可用的 AI 模型。请到「设置 → AI 与隐私」连接模型后再试。')
      return
    }
    setError('')
    if (bodyText.trim()) setOverwriteAsk(true)
    else generateDraftNow('replace')
  }

  function undoAi() {
    if (!undoSnapshot) return
    setSubject(undoSnapshot.subject)
    setBodyText(undoSnapshot.bodyText)
    setUndoSnapshot(null)
    setAiGenerated(false)
    setAiMeta(null)
    setOverwriteAsk(false)
    setError('')
  }

  async function handleClose() {
    if (sending) {
      setError('邮件正在发送，请稍候…')
      return
    }
    if (generating) {
      setError('AI 正在起草，请稍候再关闭，或等待生成完成。')
      return
    }
    if (closingRef.current) return
    closingRef.current = true
    const payloadFields = { toText, ccText, bccText, subject, bodyText }
    const emptyFields = !hasAnyContent(payloadFields)
    try {
      if (!isDirty) {
        const id = draftIdRef.current
        if (id && createdByUsRef.current && (emptyFields || (kind !== 'new' && !bodyText.trim()))) {
          try {
            await api.deleteDraft(id)
            draftIdRef.current = null
            setDraftId(null)
          } catch { /* 清理空草稿失败不阻止关闭 */ }
        }
        onClose?.()
        return
      }
      if (emptyFields && createdByUsRef.current) {
        const id = draftIdRef.current
        if (id) {
          try {
            await api.deleteDraft(id)
            draftIdRef.current = null
            setDraftId(null)
          } catch { /* 清理空草稿失败不阻止关闭 */ }
        }
        onClose?.()
        return
      }
      await trackSave(enqueueSave({ force: true, fieldsOverride: payloadFields }))
      onNotify?.('草稿已保存', 'ok')
      onClose?.()
    } catch (closeError) {
      closingRef.current = false
      setError(`草稿保存失败，内容仍保留在编辑器中：${closeError?.message || '请稍后重试'}`)
    }
  }

  async function performSend() {
    if (sending) return
    if (demoAccount) {
      setError('演示账户仅用于体验，不能真实发送邮件。请先连接你自己的邮箱。')
      return
    }
    if (!toText.trim()) {
      setError('请填写至少一位收件人。')
      return
    }
    if (!bodyText.trim()) {
      setError('邮件正文不能为空。')
      return
    }
    setSending(true)
    setError('')
    try {
      const id = await trackSave(enqueueSave({ force: true }))
      const result = await api.sendDraft(id)
      draftIdRef.current = null
      onSent?.(result)
    } catch (sendError) {
      setError(`未发送：${sendError?.message || '发送失败，请稍后重试'}`)
      setSending(false)
    }
  }

  function handleSend() {
    if (sending || generating) return
    if (demoAccount) {
      setError('演示账户仅用于体验，不能真实发送邮件。请先连接你自己的邮箱。')
      return
    }
    if (!toText.trim()) {
      setError('请填写至少一位收件人。')
      return
    }
    if (!bodyText.trim()) {
      setError('邮件正文不能为空。')
      return
    }
    if (!hasAttachmentReminder(subject, bodyText)) {
      performSend()
      return
    }
    // 正文里提到“附件”时再提醒一次；当前版本不支持在编辑器中添加附件。
    setAttachmentAsk(true)
  }

  const descriptionText = thread?.subject
    ? `${kindLabel(kind)} · ${thread.subject}`
    : kind === 'new'
      ? '收件人、主题和正文都会自动保存为草稿'
      : '编辑中的内容会自动保存为草稿'

  const statusLabel = saving
    ? '正在保存草稿…'
    : error
      ? ''
      : lastSavedAt
        ? '草稿已保存'
        : isDirty
          ? '稍后自动保存'
          : initial?.id
            ? '草稿已保存'
            : '内容会自动保存为草稿'

  const finishSendAfterAsk = () => {
    setAttachmentAsk(false)
    performSend()
  }

  return (
    <>
      <Modal
        title={composeTitle(kind)}
        subtitle={descriptionText}
        icon="pencil"
        size="lg"
        eyebrow="我的邮件"
        className="me-compose-modal"
        onClose={handleClose}
        backdropClose={false}
        footer={(
          <div className="me-compose-foot">
            <div className="me-compose-status">
              {saving ? <Spinner size={13} /> : <Icon name={isDirty ? 'pencil' : 'check'} size={14} />}
              <span>{statusLabel}</span>
              {!error && isDirty && !saving && (
                <button type="button" className="me-link-btn" onClick={() => { trackSave(enqueueSave()).catch(saveError => setError(`草稿保存失败：${saveError?.message || ''}`)) }}>立即保存</button>
              )}
              {!error && !isDirty && lastSavedAt && <span className="me-compose-saved-time">{new Date(lastSavedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>}
            </div>
            <div className="me-compose-actions">
              <button type="button" className="me-btn me-btn-quiet" onClick={handleClose} disabled={sending || generating}>取消</button>
              <button
                type="button"
                className="me-btn"
                onClick={() => { trackSave(enqueueSave()).catch(saveError => setError(`草稿保存失败：${saveError?.message || ''}`)) }}
                disabled={busy || (!hasContent && !draftId)}
                title={demoAccount ? '演示账户可保存草稿，但不能真实发送' : '保存到本地草稿'}
              >
                {saving ? <Spinner size={14} /> : <Icon name="download" size={14} />} 保存草稿
              </button>
              <button
                type="button"
                className="me-btn me-btn-primary me-compose-send"
                onClick={handleSend}
                disabled={sending || generating || demoAccount}
                title={demoAccount ? '演示账户仅用于体验，不能真实发送邮件' : '发送邮件（⌘/Ctrl + Enter）'}
              >
                {sending ? <Spinner size={14} light /> : <Icon name="send" size={14} />}
                {sending ? '发送中…' : demoAccount ? '演示账户不能发送' : '发送'}
              </button>
            </div>
          </div>
        )}
      >
        <form
          className="me-compose-form"
          onSubmit={event => { event.preventDefault(); handleSend() }}
          onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault()
              handleSend()
            }
          }}
        >
          {demoAccount && (
            <div className="me-compose-banner is-demo" role="note">
              <Icon name="info" size={15} />
              <span>这是演示账户，仅用于体验阅读、AI 摘要和写作。邮件不会真实发送；连接你自己的邮箱后才能发信。</span>
            </div>
          )}
          {error && (
            <div className="me-compose-banner is-error" role="alert">
              <Icon name="alert" size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="me-compose-from" title="发件账户在账户切换器中选择">
            <span className="me-compose-from-label">发件人</span>
            <span className="me-compose-from-account">
              <span className="me-compose-from-avatar">{String(account?.senderName || account?.name || account?.email || '我').slice(0, 1)}</span>
              <span>{account?.senderName || account?.name || '我'} <span className="me-compose-from-email">&lt;{account?.email || ''}&gt;</span></span>
            </span>
          </div>

          <div className="me-compose-field">
            <label htmlFor="me-compose-to" className="me-field-label">收件人</label>
            <div className="me-compose-input-wrap">
              <input
                id="me-compose-to"
                type="text"
                className="me-input"
                value={toText}
                disabled={generating || sending}
                placeholder="姓名 <name@example.com>，多个收件人用逗号分隔"
                autoComplete="off"
                spellCheck={false}
                onChange={event => setToText(event.target.value)}
              />
              <div className="me-compose-recipient-toggles">
                {!showCc && <button type="button" className="me-link-btn" onClick={() => setShowCc(true)} disabled={generating || sending}>添加抄送</button>}
                {!showBcc && <button type="button" className="me-link-btn" onClick={() => setShowBcc(true)} disabled={generating || sending}>添加密送</button>}
              </div>
            </div>
          </div>

          {showCc && (
            <div className="me-compose-field">
              <label htmlFor="me-compose-cc" className="me-field-label">抄送</label>
              <input
                id="me-compose-cc"
                type="text"
                className="me-input"
                value={ccText}
                disabled={generating || sending}
                placeholder="抄送人，多个用逗号分隔（可留空）"
                autoComplete="off"
                spellCheck={false}
                onChange={event => setCcText(event.target.value)}
              />
            </div>
          )}
          {showBcc && (
            <div className="me-compose-field">
              <label htmlFor="me-compose-bcc" className="me-field-label">密送</label>
              <input
                id="me-compose-bcc"
                type="text"
                className="me-input"
                value={bccText}
                disabled={generating || sending}
                placeholder="密送人，多个用逗号分隔（可留空）"
                autoComplete="off"
                spellCheck={false}
                onChange={event => setBccText(event.target.value)}
              />
            </div>
          )}

          <div className="me-compose-field">
            <label htmlFor="me-compose-subject" className="me-field-label">主题</label>
            <input
              id="me-compose-subject"
              type="text"
              className="me-input"
              value={subject}
              disabled={generating || sending}
              placeholder={kind === 'new' ? '写一个清晰的主题' : '主题'}
              maxLength={500}
              onChange={event => setSubject(event.target.value)}
            />
          </div>

          <div className="me-compose-body-head">
            <label htmlFor="me-compose-body" className="me-field-label">正文</label>
            <div className="me-compose-body-tools">
              <button
                type="button"
                className={cx('me-btn me-btn-sm me-ai-write-btn', aiOpen && 'is-active')}
                aria-expanded={aiOpen}
                onClick={() => { setAiOpen(open => !open); setError('') }}
                disabled={generating || sending}
              >
                <Icon name="sparkles" size={14} /> 帮我写
              </button>
            </div>
          </div>

          {aiOpen && (
            <div className="me-compose-ai" aria-label="AI 起草">
              <div className="me-compose-ai-head">
                <div>
                  <strong><Icon name="sparkles" size={14} /> AI 起草</strong>
                  <span>告诉 AI 你的意图，它会结合这封邮件的上下文写进正文，不会自动发送。</span>
                </div>
                <button type="button" className="me-icon-btn me-icon-btn-sm" aria-label="收起 AI 起草" onClick={() => setAiOpen(false)} disabled={generating}>
                  <Icon name="x" size={15} />
                </button>
              </div>
              {!canUseAi ? (
                <div className="me-compose-ai-unavailable">
                  <p>还没有可用的 AI 模型。请先在 DSH 中配置模型，或到「设置 → AI 与隐私」选择模型。</p>
                  <button type="button" className="me-btn me-btn-sm me-btn-primary" onClick={onOpenSettings}>去设置</button>
                </div>
              ) : (
                <>
                  <div className="me-compose-ai-presets" role="group" aria-label="快捷意图">
                    {presets.map(preset => (
                      <button
                        key={preset}
                        type="button"
                        className={cx('me-chip-btn', intent === preset && 'is-active')}
                        disabled={generating}
                        onClick={() => setIntent(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <label className="me-field me-field-compact">
                    <span>你想怎么回复？</span>
                    <textarea
                      className="me-input me-compose-ai-intent"
                      rows={2}
                      value={intent}
                      disabled={generating}
                      placeholder="例如：确认收到并同意对方的安排，说明我会在周五前回复详细方案。"
                      onChange={event => setIntent(event.target.value)}
                    />
                  </label>
                  <label className="me-field me-field-compact">
                    <span>补充要求（可选）</span>
                    <input
                      type="text"
                      className="me-input"
                      value={instruction}
                      disabled={generating}
                      placeholder="例如：不要做出任何未经确认的承诺；控制在 120 字以内"
                      onChange={event => setInstruction(event.target.value)}
                    />
                  </label>
                  <div className="me-compose-ai-row">
                    <div className="me-compose-ai-tone">
                      <span>语气</span>
                      <Segmented value={tone} options={TONE_OPTIONS} onChange={setTone} ariaLabel="AI 起草语气" />
                    </div>
                    <button
                      type="button"
                      className="me-btn me-btn-primary me-btn-sm me-compose-ai-generate"
                      disabled={generating || sending || !intent.trim()}
                      onClick={handleGenerateClick}
                    >
                      {generating ? <Spinner size={14} light /> : <Icon name="sparkles" size={14} />}
                      {generating ? '正在起草…' : bodyText.trim() ? '生成并写入正文' : '生成草稿'}
                    </button>
                  </div>
                  {generating && (
                    <div className="me-compose-ai-progress" role="status">
                      <span className="me-ai-progress-bar" />
                      <span>AI 正在阅读邮件并起草，这可能需要几秒钟…</span>
                    </div>
                  )}
                  {overwriteAsk && !generating && (
                    <div className="me-compose-ai-overwrite" role="alertdialog" aria-label="正文已有内容">
                      <div>
                        <strong>正文里已经有内容了</strong>
                        <span>要把 AI 起草的内容追加到末尾，还是替换现有正文？</span>
                      </div>
                      <div className="me-compose-ai-overwrite-actions">
                        <button type="button" className="me-btn me-btn-sm" onClick={() => { setOverwriteAsk(false); generateDraftNow('append') }}>追加到末尾</button>
                        <button type="button" className="me-btn me-btn-sm me-btn-primary" onClick={() => { setOverwriteAsk(false); generateDraftNow('replace') }}>替换现有正文</button>
                        <button type="button" className="me-btn me-btn-sm me-btn-quiet" onClick={() => setOverwriteAsk(false)}>取消</button>
                      </div>
                    </div>
                  )}
                  <p className="me-compose-ai-privacy"><Icon name="shield" size={12} /> 只会把当前邮件线程和你的要求发送给所选模型，用于起草；生成后仍需你检查并手动发送。</p>
                </>
              )}
            </div>
          )}

          {aiGenerated && (
            <div className="me-compose-ai-notice" role="note">
              <Icon name="sparkles" size={14} />
              <span>由 AI 起草，请检查收件人、事实与语气后再发送。{aiMeta?.model ? `（${aiMeta.provider ? `${aiMeta.provider} / ` : ''}${aiMeta.model}）` : ''}</span>
              {undoSnapshot && (
                <button type="button" className="me-link-btn" onClick={undoAi} disabled={generating || sending}>撤销 AI 内容</button>
              )}
            </div>
          )}

          <textarea
            id="me-compose-body"
            className="me-input me-compose-body"
            value={bodyText}
            rows={12}
            disabled={generating || sending}
            placeholder="写点什么…"
            onChange={event => setBodyText(event.target.value)}
          />
          <div className="me-compose-hint-row">
            <span className="me-compose-hint">
              <Icon name="shield" size={12} /> 草稿自动保存在本机；发送前会再校验收件人和正文。
            </span>
            <span className="me-compose-count">{bodyText.length} 字</span>
          </div>
        </form>
      </Modal>
      {attachmentAsk && (
        <ConfirmDialog
          title="发送前再检查一下"
          description="邮件里提到了附件，但当前版本还不能在编辑器中添加附件。确认不需要附件也可以发送吗？"
          confirmText="仍然发送"
          cancelText="返回检查"
          icon="alert"
          onCancel={() => setAttachmentAsk(false)}
          onConfirm={finishSendAfterAsk}
        />
      )}
    </>
  )
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import { Avatar, ErrorState, Spinner, useOutsideClick } from './ui.jsx'
import { api } from './api.js'
import {
  AI_BUCKETS,
  bucketMeta,
  cx,
  formatClock,
  formatDue,
  formatFullDate,
  formatRelative,
  formatSize,
  hasAttachmentReminder,
  messageAnchorId,
  oneLine,
  senderLabel,
  threadPeople,
  toneLabel,
  themeColor,
} from './utils.js'

const LABEL_COLORS = ['#3f6f96', '#4d8069', '#9a6a34', '#a85f52', '#756399', '#55799c', '#9b5f75']

function hexToRgba(hex, alpha = 0.12) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
  if (!match) return `rgba(63, 111, 150, ${alpha})`
  const value = parseInt(match[1], 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}

function BucketBadge({ value, small = false }) {
  const meta = bucketMeta(value)
  if (!meta) return null
  return <span className={cx('me-badge', `me-badge-${meta.tone}`, small && 'is-small')}>{meta.label}</span>
}

function LabelChip({ label, onRemove, busy = false, size = 'md' }) {
  const color = themeColor(label.color) || '#3f6f96'
  return (
    <span
      className={cx('me-label-chip', size === 'sm' && 'is-small')}
      style={{
        color,
        background: hexToRgba(color, 0.11),
        borderColor: hexToRgba(color, 0.24),
      }}
    >
      <span className="me-label-dot" style={{ background: color }} />
      <span className="me-label-name">{label.name}</span>
      {onRemove && (
        <button
          type="button"
          className="me-label-remove"
          aria-label={`移除标签 ${label.name}`}
          title={`移除标签 ${label.name}`}
          disabled={busy}
          onClick={event => { event.stopPropagation(); onRemove(label) }}
        >
          <Icon name="x" size={11} />
        </button>
      )}
    </span>
  )
}

function fileExtension(filename) {
  const match = /\.([a-zA-Z0-9]{1,8})$/.exec(String(filename || ''))
  return match ? match[1].toUpperCase() : 'FILE'
}

function AttachmentCard({ attachment, threadId, onNotify }) {
  const [busy, setBusy] = useState(false)
  const download = async () => {
    if (busy) return
    setBusy(true)
    try {
      const response = await fetch(api.attachmentUrl(threadId, attachment.id), { credentials: 'same-origin' })
      if (!response.ok) throw new Error('附件下载失败，请稍后重试')
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = attachment.filename || 'attachment'
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (error) {
      onNotify?.(error?.message || '附件下载失败，请稍后重试', 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      className="me-attachment"
      onClick={download}
      disabled={busy}
      title={`下载附件 ${attachment.filename || ''}`}
    >
      <span className="me-attachment-ext">{fileExtension(attachment.filename)}</span>
      <span className="me-attachment-info">
        <span className="me-attachment-name">{attachment.filename || '未命名附件'}</span>
        <span className="me-attachment-size">{formatSize(attachment.size)}{busy ? ' · 正在准备…' : ''}</span>
      </span>
      <span className="me-attachment-download">{busy ? <Spinner size={14} /> : <Icon name="download" size={15} />}</span>
    </button>
  )
}

function MessageCard({ message, thread, account, collapsed, onToggleCollapse, movable, highlighted, onJump, onNotify }) {
  const [showImages, setShowImages] = useState(false)
  const html = showImages && message.bodyHtmlWithImages ? message.bodyHtmlWithImages : message.bodyHtml
  const isOut = message.direction === 'out'
  const recipients = useMemo(() => {
    const to = Array.isArray(message.to) ? message.to : []
    return to.map(person => person?.name || person?.email || '').filter(Boolean).join('、')
  }, [message.to])
  const cc = useMemo(() => {
    const list = Array.isArray(message.cc) ? message.cc : []
    return list.map(person => person?.name || person?.email || '').filter(Boolean).join('、')
  }, [message.cc])
  const sender = message.sender || { name: '', email: '' }
  const hasImages = Number(message.blockedImages) > 0
  const canShowImages = Boolean(message.bodyHtmlWithImages)
  const anchorId = messageAnchorId(message.id)

  const onBodyClick = event => {
    const anchor = event.target?.closest ? event.target.closest('a') : null
    if (!anchor) return
    const href = anchor.getAttribute('href') || ''
    if (/^https?:\/\//i.test(href)) {
      event.preventDefault()
      window.open(href, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <article
      id={anchorId}
      className={cx('me-message', isOut && 'is-out', collapsed && 'is-collapsed', movable && 'is-movable', highlighted && 'is-highlighted')}
      aria-label={`${senderLabel(message)} 的邮件`}
    >
      <header className="me-message-head">
        <Avatar name={sender.name || sender.email} email={sender.email} size={34} />
        <div className="me-message-who">
          <div className="me-message-senderline">
            <strong className="me-message-sender">{isOut ? '我' : senderLabel(message)}</strong>
            {isOut && <span className="me-message-dir">已发送</span>}
            {!isOut && account?.email && String(sender.email || '').toLowerCase() === String(account.email).toLowerCase() && <span className="me-message-dir">我</span>}
            <span className="me-message-date" title={new Date(message.date).toLocaleString('zh-CN')}>{formatFullDate(message.date)}</span>
          </div>
          <div className="me-message-recipients" title={`收件人：${recipients}${cc ? `；抄送：${cc}` : ''}`}>
            {recipients ? <span>收件人：{oneLine(recipients, 70)}</span> : null}
            {cc ? <span>抄送：{oneLine(cc, 60)}</span> : null}
          </div>
        </div>
        {movable && (
          <button
            type="button"
            className="me-message-fold"
            aria-expanded={!collapsed}
            onClick={() => onToggleCollapse?.(message.id)}
            title={collapsed ? '展开这封邮件' : '收起这封邮件'}
          >
            <Icon name={collapsed ? 'chevronDown' : 'chevronRight'} size={15} />
            {collapsed ? '展开' : '收起'}
          </button>
        )}
      </header>

      {collapsed ? (
        <button type="button" className="me-message-snippet" onClick={() => onToggleCollapse?.(message.id)}>
          <span className="me-message-snippet-text">{oneLine(message.snippet || message.bodyText || '（无正文）', 150)}</span>
        </button>
      ) : (
        <>
          {hasImages && (
            <div className="me-privacy-bar" role="note">
              <span className="me-privacy-icon"><Icon name="shield" size={16} /></span>
              <div className="me-privacy-text">
                <strong>已阻止 {message.blockedImages} 张图片</strong>
                <span>图片可能包含追踪像素；显示后会直接连接发件人的服务器，可能泄露你的阅读状态。</span>
              </div>
              <button
                type="button"
                className="me-btn me-btn-sm me-btn-quiet"
                disabled={!canShowImages}
                onClick={() => setShowImages(value => !value)}
              >
                <Icon name="image" size={14} /> {showImages ? '重新隐藏图片' : '仍要显示图片'}
              </button>
            </div>
          )}
          {html ? (
            <div className="me-message-body" onClick={onBodyClick} dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <pre className="me-message-plain">{message.bodyText || '（这封邮件没有正文）'}</pre>
          )}
          {Array.isArray(message.attachments) && message.attachments.length > 0 && (
            <div className="me-attachments">
              <div className="me-attachments-head">
                <Icon name="paperclip" size={14} />
                <span>{message.attachments.length} 个附件</span>
              </div>
              <div className="me-attachments-grid">
                {message.attachments.map(attachment => (
                  <AttachmentCard key={attachment.id} attachment={attachment} threadId={thread.id} onNotify={onNotify} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </article>
  )
}

function AiCard({
  thread,
  messages,
  ai,
  analyzing,
  onAnalyze,
  onOpenSettings,
  onSetBucket,
  onSetNeedsReply,
  onJump,
}) {
  const [bucketOpen, setBucketOpen] = useState(false)
  const [detailsOpenFor, setDetailsOpenFor] = useState(null)
  const [busy, setBusy] = useState(null)
  const bucketRef = useRef(null)
  useOutsideClick(bucketRef, () => setBucketOpen(false), bucketOpen)

  const hasContent = Boolean(thread.aiOneLine)
  const isAnalyzing = Boolean(analyzing) || thread.aiStatus === 'analyzing'
  const bucket = bucketMeta(thread.effectiveBucket || thread.aiBucket)
  const manual = Boolean(thread.manualBucket || thread.needsReplyOverride)
  const lowConfidence = thread.aiStatus === 'ready' && Number(thread.aiConfidence) < 0.6
  const skipped = thread.aiStatus === 'skipped' || thread.isBulk
  const errorMessage = thread.aiStatus === 'error' ? (thread.aiError || 'AI 分析失败，请稍后重试。') : ''
  const stale = Boolean(thread.aiStale) && thread.aiStatus === 'ready'
  const points = Array.isArray(thread.aiPoints) ? thread.aiPoints : []
  const actions = Array.isArray(thread.aiActions) ? thread.aiActions : []
  const hasDetails = points.length > 0 || actions.length > 0
  const detailsOpen = detailsOpenFor === thread.id
  const toggleDetails = () => setDetailsOpenFor(open => (open === thread.id ? null : thread.id))
  const leadAction = actions[0]?.text || points[0]?.text || ''

  const run = async (key, fn) => {
    if (busy) return
    setBusy(key)
    try { await fn() } catch { /* 顶层会提示错误 */ } finally { setBusy(null) }
  }
  const chooseBucket = async value => {
    setBucketOpen(false)
    await run('bucket', () => onSetBucket?.(thread.id, value))
  }
  const resetBucket = async () => {
    setBucketOpen(false)
    await run('bucket', () => onSetBucket?.(thread.id, null))
  }
  const resetJudgement = async () => {
    await run('reply', async () => {
      if (thread.manualBucket) await onSetBucket?.(thread.id, null)
      if (thread.needsReplyOverride) await onSetNeedsReply?.(thread.id, null)
    })
  }
  const toggleReply = async () => {
    const next = thread.effectiveNeedsReply ? 'no' : 'yes'
    await run('reply', () => onSetNeedsReply?.(thread.id, next))
  }

  if (skipped && !hasContent) {
    return (
      <section className="me-ai-card is-skipped" aria-label="AI 分析">
        <div className="me-ai-skipped-row">
          <span className="me-ai-spark"><Icon name="sparkles" size={15} /></span>
          <div>
            <strong>已跳过这封邮件的 AI 深度分析</strong>
            <p>它看起来是订阅或群发邮件。你不会在这里看到摘要，也不会为它消耗模型调用。</p>
          </div>
        </div>
      </section>
    )
  }

  if (!hasContent && !isAnalyzing) {
    if (!ai?.available) {
      return (
        <section className="me-ai-card is-unavailable" aria-label="AI 分析">
          <div className="me-ai-unavailable">
            <span className="me-ai-spark"><Icon name="sparkles" size={16} /></span>
            <div>
              <strong>让 AI 先替你读这封邮件</strong>
              <p>连接模型后，AI 会自动总结要点、标注是否需要回复，并给出下一步建议。</p>
            </div>
            <button type="button" className="me-btn me-btn-sm me-btn-primary" onClick={onOpenSettings}>
              去设置
            </button>
          </div>
        </section>
      )
    }
    return (
      <section className="me-ai-card" aria-label="AI 分析" aria-busy={isAnalyzing}>
        <div className="me-ai-card-head">
          <span className="me-ai-badge"><Icon name="sparkles" size={14} /> AI 摘要</span>
        </div>
        {thread.aiStatus === 'error' ? (
          <div className="me-ai-error" role="alert">
            <Icon name="alert" size={16} />
            <div>
              <strong>AI 分析失败</strong>
              <p>{errorMessage}</p>
            </div>
            <button type="button" className="me-btn me-btn-sm" onClick={() => onAnalyze?.(thread, true)}>重试</button>
          </div>
        ) : (
          <div className="me-ai-empty">
            <p>
              {thread.aiStatus === 'analyzing'
                ? '上一次分析中断了。重新分析后，这里会出现摘要、引用依据和下一步建议。'
                : '这封邮件还没有 AI 摘要。你可以现在分析它，结果会自动保存在本地。'}
            </p>
            <button type="button" className="me-btn me-btn-sm me-btn-primary" onClick={() => onAnalyze?.(thread, true)}>
              <Icon name="sparkles" size={14} /> 立即分析
            </button>
          </div>
        )}
      </section>
    )
  }

  return (
    <section className={cx('me-ai-card', isAnalyzing && 'is-analyzing', lowConfidence && 'is-uncertain')} aria-label="AI 摘要" aria-busy={isAnalyzing}>
      <div className="me-ai-card-head">
        <span className="me-ai-badge"><Icon name="sparkles" size={14} /> AI 摘要</span>
        {thread.aiStatus === 'ready' && bucket && <BucketBadge value={thread.effectiveBucket || thread.aiBucket} />}
        {thread.effectiveNeedsReply && !isAnalyzing && (
          <span className="me-badge me-badge-accent me-badge-soft"><Icon name="reply" size={12} /> 需要回复</span>
        )}
        <span className="me-ai-head-spacer" />
        {thread.aiStatus === 'ready' && Number.isFinite(Number(thread.aiConfidence)) && (
          <span className="me-ai-confidence" title="AI 对本次判断的置信度；低于 60% 时会归入「待确认」">置信度 {Math.round(Number(thread.aiConfidence) * 100)}%</span>
        )}
        <button
          type="button"
          className="me-ai-reanalyze"
          disabled={isAnalyzing || !ai?.available}
          title={!ai?.available ? '尚未配置可用模型' : '重新读取这封邮件并刷新 AI 判断'}
          onClick={() => onAnalyze?.(thread, true)}
        >
          {isAnalyzing ? <Spinner size={13} /> : <Icon name="refresh" size={14} />}
          <span>{isAnalyzing ? '分析中…' : '重新分析'}</span>
        </button>
      </div>

      {isAnalyzing && (
        <div className="me-ai-progress" role="status">
          <span className="me-ai-progress-bar" />
          <span>{hasContent ? '正在重新分析，旧摘要会暂时保留…' : '正在阅读邮件并提炼要点…'}</span>
        </div>
      )}

      {errorMessage && (
        <div className="me-ai-error" role="alert">
          <Icon name="alert" size={16} />
          <div>
            <strong>本次分析失败，下面是上一次的结果</strong>
            <p>{errorMessage}</p>
          </div>
          <button type="button" className="me-btn me-btn-sm" onClick={() => onAnalyze?.(thread, true)}>重试</button>
        </div>
      )}

      {hasContent && (
        <>
          <p className="me-ai-oneline">{thread.aiOneLine}</p>

          {hasDetails && !detailsOpen && (
            <button type="button" className="me-ai-brief" aria-expanded="false" onClick={toggleDetails} title="展开完整 AI 分析">
              <span className="me-ai-brief-kicker">{actions.length ? '下一步' : '要点'}</span>
              <span className="me-ai-brief-text">{leadAction}</span>
              <span className="me-ai-brief-meta">{points.length > 0 ? `${points.length} 个要点` : ''}{points.length > 0 && actions.length > 0 ? ' · ' : ''}{actions.length > 0 ? `${actions.length} 项建议` : ''}</span>
              <span className="me-ai-brief-toggle">展开完整分析 <Icon name="chevronDown" size={14} /></span>
            </button>
          )}

          {hasDetails && detailsOpen && (
              <div className={cx('me-ai-grid', (!points.length || !actions.length) && 'is-single')}>
                {points.length > 0 && (
                  <div className="me-ai-col me-ai-col-points">
                    <div className="me-ai-section-title me-ai-points-title">
                      <span>要点</span>
                      <span className="me-ai-section-note">点击引用可回到原文</span>
                    </div>
                    <div className="me-ai-points">
                      {points.map((point, index) => (
                        <div className="me-ai-point" key={`${point.messageId || 'p'}-${index}`}>
                          <span className="me-ai-point-index">{index + 1}</span>
                          <div className="me-ai-point-main">
                            <p>{point.text}</p>
                            {point.quote && (
                              <button type="button" className="me-quote" onClick={() => onJump?.(point.messageId)} title="回到引用的邮件原文">
                                <span>“{oneLine(point.quote, 88)}”</span>
                                <span className="me-quote-jump">查看原文 <Icon name="chevronRight" size={11} /></span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {actions.length > 0 && (
                  <div className="me-ai-col me-ai-col-actions">
                    <div className="me-ai-actions">
                      <div className="me-ai-section-title"><span>下一步</span><span className="me-ai-section-note">AI 建议，不会自动执行</span></div>
                      {actions.map((action, index) => {
                        const due = action.dueAt ? new Date(action.dueAt) : null
                        const overdue = due && !Number.isNaN(due.getTime()) && due.getTime() < Date.now()
                        return (
                          <div className="me-ai-action" key={`${action.messageId || 'a'}-${index}`}>
                            <span className="me-ai-action-bullet" aria-hidden="true" />
                            <div className="me-ai-action-main">
                              <p>{action.text}</p>
                              <div className="me-ai-action-meta">
                                {due && !Number.isNaN(due.getTime()) && (
                                  <span className={cx('me-due', overdue && 'is-overdue')} title={due.toLocaleString('zh-CN')}>
                                    <Icon name="clock" size={12} />
                                    {overdue ? '已过期 · ' : ''}{formatDue(due.getTime())} {formatClock(due.getTime())}
                                  </span>
                                )}
                                {action.quote && (
                                  <button type="button" className="me-quote-inline" onClick={() => onJump?.(action.messageId)} title={`依据：${action.quote}`}>
                                    查看依据 <Icon name="chevronRight" size={11} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
            </div>
          )}

          {lowConfidence && (
            <div className="me-ai-note is-warn">
              <Icon name="alert" size={14} /> 这封邮件信息不足，AI 无法可靠判断分类。你可以手动更正，帮助以后的判断。
            </div>
          )}
          {stale && !isAnalyzing && (
            <div className="me-ai-note is-warn">
              <Icon name="alert" size={14} />
              <span>邮件内容有更新，这份摘要可能已经过时。</span>
              <button type="button" className="me-link-btn" onClick={() => onAnalyze?.(thread, true)}>重新分析</button>
            </div>
          )}
        </>
      )}

      {(!hasDetails || detailsOpen) && !skipped && (
        <div className="me-ai-verdict">
          <span className="me-ai-verdict-label">你的判断</span>
          <div className="me-ai-bucket-wrap" ref={bucketRef}>
            <button
              type="button"
              className="me-ai-select"
              aria-haspopup="listbox"
              aria-expanded={bucketOpen}
              disabled={busy === 'bucket'}
              onClick={() => setBucketOpen(open => !open)}
              title="不同意 AI 的分类？手动改一下"
            >
              {bucket ? <span className="me-ai-select-text">{bucket.label}</span> : <span className="me-ai-select-text is-muted">未分类</span>}
              <Icon name="chevronDown" size={13} />
            </button>
            {bucketOpen && (
              <div className="me-popover me-bucket-menu" role="listbox" aria-label="选择邮件分类">
                {AI_BUCKETS.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={thread.effectiveBucket === option.value}
                    className={cx('me-menu-item', thread.effectiveBucket === option.value && 'is-selected')}
                    onClick={() => chooseBucket(option.value)}
                  >
                    <span className="me-menu-item-main">
                      <span className="me-menu-item-label">{option.label}</span>
                      <span className="me-menu-item-desc">{option.hint}</span>
                    </span>
                    {thread.effectiveBucket === option.value && <Icon name="check" size={14} />}
                  </button>
                ))}
                {thread.manualBucket && (
                  <button type="button" className="me-menu-item me-menu-item-reset" onClick={resetBucket}>
                    <span className="me-menu-item-main"><span className="me-menu-item-label">恢复 AI 判断</span></span>
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className={cx('me-reply-pill', thread.effectiveNeedsReply && 'is-on')}
            disabled={busy === 'reply'}
            onClick={toggleReply}
            title="点击纠正：是否需要回复"
          >
            <Icon name={thread.effectiveNeedsReply ? 'reply' : 'check'} size={13} />
            {thread.effectiveNeedsReply ? '需要回复' : '无需回复'}
          </button>
          {manual && (
            <button type="button" className="me-link-btn me-ai-reset" disabled={busy === 'reply'} onClick={resetJudgement}>
              清除纠正
            </button>
          )}
        </div>
      )}

      {(!hasDetails || detailsOpen) && (
        <div className="me-ai-foot">
          <span><Icon name="shield" size={12} /> AI 可能出错，引用依据已核对；请以邮件原文为准。</span>
          <span className="me-ai-foot-meta">
            {thread.aiUpdatedAt ? `更新于 ${formatRelative(thread.aiUpdatedAt)}` : ''}
            {thread.aiProvider ? ` · ${thread.aiProvider}${thread.aiModel ? ` / ${thread.aiModel}` : ''}` : ''}
          </span>
        </div>
      )}

      {hasDetails && detailsOpen && (
        <div className="me-ai-collapse-row">
          <button type="button" className="me-ai-collapse" onClick={toggleDetails}>
            收起完整分析 <Icon name="chevronDown" size={14} />
          </button>
        </div>
      )}
    </section>
  )
}

function ReaderSkeleton() {
  return (
    <div className="me-reader" aria-label="正在加载邮件" role="status">
      <div className="me-reader-scroll">
        <div className="me-reader-skeleton">
          <span className="me-skeleton me-reader-skeleton-title" />
          <div className="me-reader-skeleton-meta"><span className="me-skeleton me-skeleton-avatar" /><span className="me-skeleton me-skeleton-line is-short" /></div>
          <div className="me-reader-skeleton-card">
            <span className="me-skeleton me-skeleton-line" style={{ width: '32%' }} />
            <span className="me-skeleton me-skeleton-line" style={{ width: '92%' }} />
            <span className="me-skeleton me-skeleton-line" style={{ width: '86%' }} />
            <span className="me-skeleton me-skeleton-line is-faint" style={{ width: '64%' }} />
          </div>
          <span className="me-skeleton me-reader-skeleton-body" />
          <span className="me-skeleton me-reader-skeleton-body is-short" />
        </div>
      </div>
    </div>
  )
}

export default function Reader({
  detail,
  loading = false,
  error = null,
  onRetry,
  onBack,
  isMobile = false,
  ai = null,
  account = null,
  analyzing = false,
  onAnalyze,
  onAction,
  onSetBucket,
  onSetNeedsReply,
  onLabelCreate,
  onCompose,
  onOpenSettings,
  onNotify,
  counts = null,
  onChangeView,
}) {
  const thread = detail?.thread || null
  const messages = useMemo(() => (Array.isArray(detail?.messages) ? detail.messages : []), [detail])
  const allLabels = useMemo(() => (Array.isArray(detail?.labels) ? detail.labels : []), [detail])
  const appliedLabels = useMemo(() => (Array.isArray(thread?.labels) ? thread.labels : []), [thread])
  const threadId = thread?.id || null

  const [labelsOpen, setLabelsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [newLabelName, setNewLabelName] = useState('')
  const [newLabelColor, setNewLabelColor] = useState(LABEL_COLORS[0])
  const [labelError, setLabelError] = useState('')
  const [busy, setBusy] = useState(null)
  const [collapsedIds, setCollapsedIds] = useState(() => new Set())
  const [highlightId, setHighlightId] = useState(null)
  const labelPopoverRef = useRef(null)
  const moreRef = useRef(null)
  const scrollRef = useRef(null)
  const highlightTimer = useRef(null)

  useOutsideClick(labelPopoverRef, () => setLabelsOpen(false), labelsOpen)
  useOutsideClick(moreRef, () => setMoreOpen(false), moreOpen)

  useEffect(() => {
    setLabelsOpen(false)
    setMoreOpen(false)
    setNewLabelName('')
    setNewLabelColor(LABEL_COLORS[0])
    setLabelError('')
    setBusy(null)
    setHighlightId(null)
    const base = new Set()
    if (messages.length > 2) messages.slice(0, -1).forEach(message => base.add(message.id))
    setCollapsedIds(base)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    return () => { if (highlightTimer.current) window.clearTimeout(highlightTimer.current) }
    // 仅在线程切换时重置阅读状态；同一线程的刷新不应吞掉展开状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId])

  useEffect(() => () => { if (highlightTimer.current) window.clearTimeout(highlightTimer.current) }, [])

  const toggleMessage = useCallback(id => {
    setCollapsedIds(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const jumpToMessage = useCallback(messageId => {
    if (!messageId) return
    setCollapsedIds(previous => {
      const next = new Set(previous)
      next.delete(messageId)
      return next
    })
    setHighlightId(messageId)
    window.setTimeout(() => {
      const element = document.getElementById(messageAnchorId(messageId))
      if (element) element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 2600)
  }, [])

  const runAction = async (key, action, label) => {
    if (busy) return
    setBusy(key)
    try { await onAction?.(action, thread, label) } catch { /* 由 App 统一提示 */ } finally { setBusy(null) }
  }

  const toggleLabel = async label => {
    const applied = appliedLabels.some(item => item.name.toLowerCase() === label.name.toLowerCase())
    await runAction(`label:${label.name}`, applied ? 'unlabel' : 'label', label.name)
  }

  const removeLabel = async label => {
    await runAction(`label:${label.name}`, 'unlabel', label.name)
  }

  const createAndApplyLabel = async event => {
    event.preventDefault()
    const name = newLabelName.trim()
    if (!name || busy) return
    if (name.length > 40) { setLabelError('标签名称不能超过 40 个字符'); return }
    setBusy('label-create')
    setLabelError('')
    try {
      await onLabelCreate?.(name, newLabelColor)
      await onAction?.('label', thread, name)
      setNewLabelName('')
    } catch (createError) {
      setLabelError(createError?.message || '创建标签失败，请稍后重试')
    } finally {
      setBusy(null)
    }
  }

  const moreAction = async (action, label) => {
    setMoreOpen(false)
    await runAction(action, action, label)
  }

  if (!thread) {
    if (loading) return <ReaderSkeleton />
    if (error) {
      return (
        <div className="me-reader">
          <div className="me-reader-scroll">
            <div className="me-reader-state">
              {isMobile && onBack && <button type="button" className="me-btn me-btn-quiet me-btn-sm" onClick={onBack}><Icon name="arrowLeft" size={15} /> 返回列表</button>}
              <ErrorState message={error} onRetry={onRetry} />
            </div>
          </div>
        </div>
      )
    }
    return (
      <div className="me-reader">
        <div className="me-reader-scroll">
          <div className="me-reader-welcome">
            <div className="me-welcome-art" aria-hidden="true">
              <span className="me-welcome-orbit is-one" />
              <span className="me-welcome-orbit is-two" />
              <span className="me-welcome-envelope"><Icon name="mailOpen" size={34} /></span>
              <span className="me-welcome-spark is-a"><Icon name="sparkles" size={17} /></span>
              <span className="me-welcome-spark is-b" />
            </div>
            <p className="me-eyebrow">我的邮件 · AI 阅读助手</p>
            <h2 className="me-welcome-title">选一封邮件，<br /><em>让今天从这里开始。</em></h2>
            <p className="me-welcome-desc">AI 已经替你读过收件箱，把要点、待办和回复建议放在每封邮件的最前面。原文和引用依据始终都在，判断权始终在你。</p>
            {counts && Number(counts.inbox || 0) + Number(counts.inboxUnread || 0) + Number(counts.focus || 0) + Number(counts.needsReply || 0) > 0 && (
              <div className="me-welcome-stats">
                <button type="button" onClick={() => onChangeView?.('focus')}>
                  <span className="me-welcome-stat-num">{counts.focus || 0}</span>
                  <span className="me-welcome-stat-label">今日聚焦</span>
                </button>
                <button type="button" onClick={() => onChangeView?.('inbox')}>
                  <span className="me-welcome-stat-num">{counts.inboxUnread || 0}</span>
                  <span className="me-welcome-stat-label">未读邮件</span>
                </button>
                <button type="button" onClick={() => onChangeView?.('needs_reply')}>
                  <span className="me-welcome-stat-num">{counts.needsReply || 0}</span>
                  <span className="me-welcome-stat-label">待我回复</span>
                </button>
              </div>
            )}
            <div className="me-welcome-actions">
              <button type="button" className="me-btn me-btn-primary" onClick={() => onChangeView?.('focus')}>
                <Icon name="sparkles" size={15} /> 查看今日聚焦
              </button>
              <button type="button" className="me-btn" onClick={() => onCompose?.('new')}>
                <Icon name="pencil" size={15} /> 写一封新邮件
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const folder = thread.folder || 'inbox'
  const inTrash = folder === 'trash'
  const inArchive = folder === 'archive'
  const movable = messages.length > 2
  const canFocus = !thread.isBulk && (thread.effectiveBucket === 'action' || thread.effectiveBucket === 'low_priority' || thread.focusDone)
  const toneText = thread.replyTone ? `草稿语气：${toneLabel(thread.replyTone)}` : ''

  return (
    <div className="me-reader" aria-label={`邮件阅读：${thread.subject || '无主题'}`}>
      <div className="me-reader-scroll" ref={scrollRef}>
        {isMobile && onBack && (
          <div className="me-reader-mobilebar">
            <button type="button" className="me-btn me-btn-quiet me-btn-sm" onClick={onBack}>
              <Icon name="arrowLeft" size={15} /> 返回列表
            </button>
          </div>
        )}

        <header className="me-reader-head">
          <div className="me-reader-subject-row">
            <h1 className="me-reader-subject">{thread.subject || '（无主题）'}</h1>
            <div className="me-reader-actions">
              <button
                type="button"
                className={cx('me-icon-btn me-reader-star', thread.starred && 'is-on')}
                aria-label={thread.starred ? '取消星标' : '加星标'}
                aria-pressed={Boolean(thread.starred)}
                title={thread.starred ? '取消星标' : '加星标'}
                disabled={busy === 'star'}
                onClick={() => runAction('star', thread.starred ? 'unstar' : 'star')}
              >
                <Icon name="star" size={18} filled={Boolean(thread.starred)} />
              </button>
              {inTrash ? (
                <button type="button" className="me-btn me-btn-sm me-reader-primary" disabled={busy === 'restore'} onClick={() => runAction('restore', 'restore')}>
                  <Icon name="undo" size={15} /> 恢复
                </button>
              ) : (
                <button type="button" className="me-btn me-btn-sm me-reader-primary" disabled={busy === 'archive'} onClick={() => runAction('archive', inArchive ? 'unarchive' : 'archive')}>
                  <Icon name={inArchive ? 'inbox' : 'archive'} size={15} /> {inArchive ? '移回收件箱' : '归档'}
                </button>
              )}
              {!inTrash && (
                <button
                  type="button"
                  className="me-icon-btn me-reader-danger"
                  aria-label="移入垃圾箱"
                  title="移入垃圾箱"
                  disabled={busy === 'trash'}
                  onClick={() => runAction('trash', 'trash')}
                >
                  <Icon name="trash" size={17} />
                </button>
              )}
              <div className="me-more-wrap" ref={moreRef}>
                <button
                  type="button"
                  className="me-icon-btn"
                  aria-label="更多邮件操作"
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  title="更多操作"
                  onClick={() => setMoreOpen(open => !open)}
                >
                  <Icon name="more" size={18} />
                </button>
                {moreOpen && (
                  <div className="me-popover me-reader-more" role="menu" aria-label="更多邮件操作">
                    <button type="button" role="menuitem" className="me-menu-item" disabled={busy === 'mark_unread'} onClick={() => moreAction('mark_unread', 'mark_unread')}>
                      <Icon name="mailOpen" size={15} /> 标为未读
                    </button>
                    {canFocus && (
                      <button
                        type="button"
                        role="menuitem"
                        className="me-menu-item"
                        disabled={busy === 'focus'}
                        onClick={() => moreAction(thread.focusDone ? 'focus_undo' : 'focus_done', thread.focusDone ? 'focus_undo' : 'focus_done')}
                      >
                        <Icon name="check" size={15} /> {thread.focusDone ? '恢复为待办' : '标记为已完成'}
                      </button>
                    )}
                    {inTrash && (
                      <button type="button" role="menuitem" className="me-menu-item" disabled={busy === 'restore'} onClick={() => moreAction('restore', 'restore')}>
                        <Icon name="undo" size={15} /> 移回收件箱
                      </button>
                    )}
                    <div className="me-menu-separator" />
                    <button type="button" role="menuitem" className="me-menu-item is-muted" onClick={() => { setMoreOpen(false); setLabelsOpen(true) }}>
                      <Icon name="tag" size={15} /> 管理标签…
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="me-reader-people">
            <Avatar name={threadPeople(thread)} size={28} />
            <div className="me-reader-people-text">
              <span className="me-reader-people-line">
                <strong>{threadPeople(thread)}</strong>
                <span className="me-meta-dot">·</span>
                <span>共 {messages.length} 封</span>
                <span className="me-meta-dot">·</span>
                <span title={new Date(thread.latestAt).toLocaleString('zh-CN')}>{formatRelative(thread.latestAt)}</span>
              </span>
              {toneText && <span className="me-reader-people-sub">{toneText}</span>}
            </div>
          </div>

          <div className="me-reader-badges">
            {thread.focusDone && <span className="me-badge me-badge-muted"><Icon name="check" size={12} /> 已完成</span>}
            {!thread.hasAttachments && hasAttachmentReminder(thread.subject, messages.map(m => m.bodyText || '').join(' ')) && <span className="me-badge me-badge-plain"><Icon name="alert" size={12} /> 附件提醒</span>}
          </div>

          <div className="me-label-row">
            {appliedLabels.map(label => (
              <LabelChip key={label.id} label={label} busy={Boolean(busy)} onRemove={() => removeLabel(label)} />
            ))}
            <div className="me-label-add-wrap" ref={labelPopoverRef}>
              <button
                type="button"
                className={cx('me-label-add', labelsOpen && 'is-open')}
                aria-haspopup="dialog"
                aria-expanded={labelsOpen}
                onClick={() => { setLabelsOpen(open => !open); setLabelError('') }}
              >
                <Icon name="tag" size={14} /> {appliedLabels.length ? '编辑标签' : '添加标签'}
              </button>
              {labelsOpen && (
                <div className="me-popover me-label-popover" role="dialog" aria-label="管理标签">
                  <div className="me-label-popover-title">给这封邮件加标签</div>
                  {allLabels.length === 0 ? (
                    <p className="me-popover-hint">还没有标签。在下面新建一个，用它来给邮件分组。</p>
                  ) : (
                    <div className="me-label-options">
                      {allLabels.map(label => {
                        const applied = appliedLabels.some(item => item.id === label.id)
                        return (
                          <button
                            key={label.id}
                            type="button"
                            className={cx('me-label-option', applied && 'is-applied')}
                            disabled={Boolean(busy)}
                            onClick={() => toggleLabel(label)}
                          >
                            <span className="me-label-dot" style={{ background: themeColor(label.color) }} />
                            <span className="me-label-option-name">{label.name}</span>
                            {applied && <Icon name="check" size={14} />}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <form className="me-label-create" onSubmit={createAndApplyLabel}>
                    <label htmlFor="me-new-label-input" className="me-label-create-title">新建标签</label>
                    <div className="me-label-create-row">
                      <input
                        id="me-new-label-input"
                        type="text"
                        className="me-input me-input-sm"
                        value={newLabelName}
                        maxLength={40}
                        placeholder="例如：项目、账单、朋友"
                        disabled={Boolean(busy)}
                        aria-invalid={Boolean(labelError)}
                        onChange={event => { setNewLabelName(event.target.value); setLabelError('') }}
                      />
                      <button type="submit" className="me-btn me-btn-sm me-btn-primary" disabled={!newLabelName.trim() || Boolean(busy)}>
                        {busy === 'label-create' ? '创建中…' : '创建并添加'}
                      </button>
                    </div>
                    <div className="me-label-colors" role="group" aria-label="标签颜色">
                      {LABEL_COLORS.map(color => (
                        <button
                          key={color}
                          type="button"
                          className={cx('me-label-swatch', newLabelColor === color && 'is-selected')}
                          style={{ background: color }}
                          aria-label={`选择颜色 ${color}`}
                          aria-pressed={newLabelColor === color}
                          onClick={() => setNewLabelColor(color)}
                        />
                      ))}
                    </div>
                    {labelError && <p className="me-field-error" role="alert">{labelError}</p>}
                  </form>
                </div>
              )}
            </div>
          </div>
        </header>

        <AiCard
          thread={thread}
          messages={messages}
          ai={ai}
          analyzing={analyzing}
          onAnalyze={onAnalyze}
          onOpenSettings={onOpenSettings}
          onSetBucket={onSetBucket}
          onSetNeedsReply={onSetNeedsReply}
          onJump={jumpToMessage}
        />

        <div className="me-messages">
          {messages.map(message => (
            <MessageCard
              key={message.id}
              message={message}
              thread={thread}
              account={account}
              movable={movable}
              collapsed={movable && collapsedIds.has(message.id)}
              onToggleCollapse={toggleMessage}
              highlighted={highlightId === message.id}
              onJump={jumpToMessage}
              onNotify={onNotify}
            />
          ))}
        </div>

        <div className="me-reader-end" aria-hidden="true"><span>邮件结束</span></div>
      </div>

      {!inTrash && messages.length > 0 && (
        <div className="me-reply-dock">
          <div className="me-reply-bar">
            <button type="button" className="me-btn me-btn-primary me-reply-main" onClick={() => onCompose?.('reply', thread)} title="回复">
              <Icon name="reply" size={15} /> <span>回复</span>
            </button>
            <button type="button" className="me-btn" onClick={() => onCompose?.('reply_all', thread)} title="回复全部">
              <Icon name="replyAll" size={15} /> <span>回复全部</span>
            </button>
            <button type="button" className="me-btn" onClick={() => onCompose?.('forward', thread)} title="转发">
              <Icon name="send" size={15} /> <span>转发</span>
            </button>
            <button type="button" className="me-btn me-btn-quiet me-reply-ai" onClick={() => onCompose?.('reply', thread, { aiDraft: true })} title="让 AI 根据这封邮件起草回复，你可以先修改再发送">
              <Icon name="sparkles" size={15} /> <span>让 AI 帮我写回复</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

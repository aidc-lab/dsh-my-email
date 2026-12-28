import React, { useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import { EmptyState, ErrorState, SkeletonList, Spinner, useOutsideClick } from './ui.jsx'
import {
  AI_BUCKETS,
  bucketMeta,
  contactString,
  cx,
  filtersToChips,
  formatListDate,
  formatRelative,
  kindLabel,
  oneLine,
  threadCounterpart,
  threadPeople,
  themeColor,
} from './utils.js'

function RowCheckbox({ checked, onChange, label }) {
  return (
    <button
      type="button"
      className={cx('me-row-check', checked && 'is-checked')}
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={event => { event.stopPropagation(); onChange?.() }}
    >
      {checked && <Icon name="check" size={12} strokeWidth={2.4} />}
    </button>
  )
}

function AiPill({ thread }) {
  if (thread.aiStatus === 'analyzing') {
    return <span className="me-ai-pill is-analyzing"><Spinner size={11} /> 分析中</span>
  }
  if (thread.aiStatus === 'error') {
    return <span className="me-ai-pill is-error" title={thread.aiError || 'AI 分析失败'}><Icon name="alert" size={11} /> 待重试</span>
  }
  if (thread.aiStatus === 'ready' || thread.aiStatus === 'stale') {
    const meta = bucketMeta(thread.effectiveBucket || thread.aiBucket)
    const text = thread.aiOneLine || meta?.label || '已整理'
    return (
      <span className={cx('me-ai-pill', meta ? `is-${meta.tone}` : 'is-muted')} title={oneLine(text, 120)}>
        <Icon name="sparkles" size={11} />
        <span>{oneLine(text, 40)}</span>
      </span>
    )
  }
  if (thread.aiStatus === 'skipped') return <span className="me-ai-pill is-muted">订阅 · 未深入分析</span>
  return null
}

function ThreadRow({ thread, selected, checked, onOpen, onToggleSelect, onRowAction, view }) {
  const meta = bucketMeta(thread.effectiveBucket || thread.aiBucket)
  const unread = thread.unreadCount > 0
  const counterpart = threadCounterpart(thread)
  const isOutgoing = thread.folder === 'sent' || thread.lastDirection === 'out'
  const name = isOutgoing
    ? `发给 ${contactString(thread.participants?.slice(0, 2)) || counterpart.name || counterpart.email || '收件人'}`
    : (counterpart.name || counterpart.email || threadPeople(thread))
  const inTrash = view === 'trash'
  const inArchive = view === 'archive'
  const labels = Array.isArray(thread.labels) ? thread.labels : []
  const hasAiNote = ['analyzing', 'error', 'ready', 'stale', 'skipped'].includes(thread.aiStatus)

  return (
    <div className={cx('me-thread-row', selected && 'is-selected', unread && 'is-unread')} data-thread-id={thread.id}>
      <RowCheckbox checked={checked} onChange={() => onToggleSelect?.(thread.id)} label={`选择邮件：${thread.subject || '无主题'}`} />
      <button type="button" className="me-row-body" onClick={() => onOpen?.(thread.id)} aria-label={`${unread ? '未读邮件' : '邮件'}：${thread.subject || '无主题'}`}>
        <span className="me-row-line1">
          <span className="me-row-sender">{name}</span>
          {thread.messageCount > 1 && <span className="me-row-count" title={`共 ${thread.messageCount} 封邮件`}>{thread.messageCount}</span>}
          {meta && <span className={cx('me-row-bucket', `is-${meta.tone}`)}>{meta.label}</span>}
          {thread.isBulk && <span className="me-row-sub">订阅</span>}
          <span className="me-row-date">{formatListDate(thread.latestAt)}</span>
        </span>
        <span className="me-row-line2">
          {unread && <span className="me-unread-dot" aria-label="未读" />}
          <span className="me-row-subject">{thread.subject || '（无主题）'}</span>
          {thread.hasAttachments && <Icon name="paperclip" size={13} className="me-row-clip" />}
          {thread.starred && <Icon name="star" size={13} filled className="me-row-starred" />}
        </span>
        <span className={cx('me-row-line3', hasAiNote && 'has-ai')}>
          {hasAiNote
            ? <span className="me-row-ai"><AiPill thread={thread} /></span>
            : <span className="me-row-preview">{oneLine(thread.snippet || '', 140)}</span>}
        </span>
        {labels.length > 0 && (
          <span className="me-row-labels">
            {labels.slice(0, 2).map(label => (
              <span className="me-label-chip" key={label.id}><span className="me-label-dot" style={{ background: themeColor(label.color) }} />{label.name}</span>
            ))}
            {labels.length > 2 && <span className="me-label-more">+{labels.length - 2}</span>}
          </span>
        )}
      </button>
      <div className="me-row-actions">
        <button
          type="button"
          className={cx('me-row-action', thread.starred && 'is-on')}
          aria-label={thread.starred ? '取消星标' : '加星标'}
          title={thread.starred ? '取消星标' : '加星标'}
          onClick={event => { event.stopPropagation(); onRowAction?.('star', thread) }}
        >
          <Icon name="star" size={15} filled={Boolean(thread.starred)} />
        </button>
        {inTrash ? (
          <button
            type="button"
            className="me-row-action"
            aria-label="恢复邮件"
            title="恢复到收件箱"
            onClick={event => { event.stopPropagation(); onRowAction?.('restore', thread) }}
          >
            <Icon name="undo" size={15} />
          </button>
        ) : (
          <button
            type="button"
            className="me-row-action"
            aria-label={inArchive ? '取消归档' : '归档'}
            title={inArchive ? '移回收件箱' : '归档（稍后在已归档中查找）'}
            onClick={event => { event.stopPropagation(); onRowAction?.(inArchive ? 'unarchive' : 'archive', thread) }}
          >
            <Icon name={inArchive ? 'inbox' : 'archive'} size={15} />
          </button>
        )}
        {!inTrash && (
          <button
            type="button"
            className="me-row-action is-danger"
            aria-label="删除邮件"
            title="删除（可撤销）"
            onClick={event => { event.stopPropagation(); onRowAction?.('trash', thread) }}
          >
            <Icon name="trash" size={15} />
          </button>
        )}
      </div>
    </div>
  )
}

function DraftRow({ draft, onOpenDraft, onDeleteDraft }) {
  const recipients = contactString(draft.to)
  return (
    <div className="me-draft-row">
      <span className="me-draft-icon"><Icon name="pencil" size={16} /></span>
      <button type="button" className="me-draft-body" onClick={() => onOpenDraft?.(draft)}>
        <span className="me-draft-line1">
          <span className="me-draft-to">{recipients || '未填写收件人'}</span>
          <span className="me-draft-date">{formatListDate(draft.updatedAt)}</span>
        </span>
        <span className="me-draft-line2">
          <span className="me-draft-subject">{draft.subject || '（无主题）'}</span>
          {draft.aiGenerated && <span className="me-ai-pill is-accent"><Icon name="sparkles" size={11} /> AI 草稿</span>}
          {draft.kind && draft.kind !== 'new' && <span className="me-row-sub">{kindLabel(draft.kind)}</span>}
        </span>
        <span className="me-draft-preview">{oneLine(draft.bodyText || '还没有正文…', 130)}</span>
      </button>
      <div className="me-draft-actions">
        <button type="button" className="me-row-action" title="继续编辑" aria-label="继续编辑草稿" onClick={() => onOpenDraft?.(draft)}>
          <Icon name="pencil" size={15} />
        </button>
        <button type="button" className="me-row-action is-danger" title="删除草稿" aria-label="删除草稿" onClick={() => onDeleteDraft?.(draft)}>
          <Icon name="trash" size={15} />
        </button>
      </div>
    </div>
  )
}

export default function ThreadList({
  view,
  title,
  threads = [],
  drafts = [],
  loading = false,
  loadingMore = false,
  error = null,
  total = 0,
  hasMore = false,
  selectedThreadId = null,
  selectedIds = [],
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onOpenThread,
  onOpenDraft,
  onDeleteDraft,
  onCompose,
  onLoadMore,
  onRetry,
  onRowAction,
  onBulk,
  labels = [],
  ai = { available: false },
  onOpenSettings,
  onSync,
  onChangeView,
  onRemoveChip,
  onClearSearch,
  searchState = null,
  searchLoading = false,
  account,
  syncing = false,
}) {
  const [labelMenuOpen, setLabelMenuOpen] = useState(false)
  const labelRef = useRef(null)
  useOutsideClick(labelRef, () => setLabelMenuOpen(false), labelMenuOpen)

  const allSelected = threads.length > 0 && threads.every(thread => selectedIds.includes(thread.id))
  const someSelected = selectedIds.length > 0
  const inTrash = view === 'trash'
  const inArchive = view === 'archive'
  const chips = view === 'search' && searchState?.filters ? filtersToChips(searchState.filters) : []

  function bulk(action, labelName = undefined) {
    if (!selectedIds.length) return
    onBulk?.(action, selectedIds.slice(), labelName)
  }

  function handleBulkLabel(label) {
    setLabelMenuOpen(false)
    bulk('label', label.name)
  }

  const empty = (() => {
    if (view === 'drafts') {
      return (
        <EmptyState
          icon="pencil"
          title="还没有草稿"
          description="写邮件时，内容会自动保存在本机的草稿里。"
          action={<button type="button" className="me-btn me-btn-primary" onClick={() => onCompose?.()}><Icon name="pencil" size={15} /> 写一封新邮件</button>}
        />
      )
    }
    if (view === 'focus') {
      if (!ai?.available) {
        return (
          <EmptyState
            icon="sparkles"
            title="让 AI 先替你看一遍邮件"
            description="连接一个可用模型后，我会识别重要邮件、待回复事项和截止时间，并告诉你判断依据。"
            action={<button type="button" className="me-btn me-btn-primary" onClick={() => onOpenSettings?.()}><Icon name="settings" size={15} /> 去设置中开启</button>}
          />
        )
      }
      return (
        <EmptyState
          icon="focus"
          title="今天没有需要优先处理的邮件"
          description="重要的已经处理完，或者还没有新的邮件需要关注。可以切换到收件箱，或稍后再回来看看。"
          action={<button type="button" className="me-btn me-btn-quiet" onClick={() => onChangeView?.('inbox')}>查看收件箱</button>}
        />
      )
    }
    if (view === 'needs_reply') {
      return (
        <EmptyState
          icon="reply"
          title="没有等你回复的邮件"
          description={ai?.available ? '所有需要你回应的邮件都已经处理完了。' : '连接 AI 后，我会识别出真正等你回复的邮件。'}
          action={!ai?.available ? <button type="button" className="me-btn me-btn-primary" onClick={() => onOpenSettings?.()}><Icon name="settings" size={15} /> 去设置中开启</button> : null}
        />
      )
    }
    if (view === 'search') {
      return (
        <EmptyState
          icon="search"
          title="没有找到匹配的邮件"
          description="试试更宽泛的关键词，或移除一两个筛选条件。"
          action={<button type="button" className="me-btn me-btn-quiet" onClick={() => onClearSearch?.()}>清除搜索</button>}
        />
      )
    }
    if (view === 'starred') return <EmptyState icon="star" title="还没有加星标的邮件" description="在邮件行或阅读页点击星标，重要的邮件会出现在这里。" />
    if (view === 'archive') return <EmptyState icon="archive" title="已归档里还没有邮件" description="归档后的邮件不会丢失，随时可以用搜索找到。" />
    if (view === 'trash') return <EmptyState icon="trash" title="已删除里没有邮件" description="删除的邮件会先放在这里，你可以随时恢复。" />
    if (view === 'sent') return <EmptyState icon="sent" title="还没有已发送的邮件" description="发送第一封邮件后，它会出现在这里。" />
    if (typeof view === 'string' && view.startsWith('label:')) return <EmptyState icon="tag" title="这个标签下还没有邮件" description="在阅读邮件时给它加上这个标签，之后就能在这里快速找到。" />
    return (
      <EmptyState
        icon="inbox"
        title="收件箱是空的"
        description={account?.isDemo ? '演示邮箱里暂时没有这封邮件。' : account?.syncing ? '正在同步邮件，稍等片刻。' : '点击刷新同步邮箱，新邮件会出现在这里。'}
        action={!account?.isDemo && !syncing ? <button type="button" className="me-btn me-btn-quiet" onClick={() => onSync?.()}><Icon name="refresh" size={15} /> 立即同步</button> : null}
      />
    )
  })()

  const showEmpty = !loading && !searchLoading && !error && (view === 'drafts' ? drafts.length === 0 : threads.length === 0)

  return (
    <section className={cx('me-list', someSelected && 'is-batch')} aria-label="邮件列表">
      <div className="me-list-head">
        <div className="me-list-title">
          {someSelected && view !== 'drafts' ? (
            <>
              <h2>已选择 {selectedIds.length} 封</h2>
              <button type="button" className="me-link-btn" onClick={() => onSelectAll?.(!allSelected)}>{allSelected ? '取消全选' : '全选'}</button>
            </>
          ) : (
            <>
              <h2>{title}</h2>
              <span className="me-list-count">{loading || searchLoading ? '正在加载' : `共 ${view === 'drafts' ? drafts.length : total} 封`}</span>
            </>
          )}
        </div>
        {!someSelected && threads.length > 0 && view !== 'drafts' && (
          <label className="me-select-all" title="全选当前列表">
            <RowCheckbox checked={allSelected} onChange={() => onSelectAll?.(!allSelected)} label="全选当前列表" />
            <span>全选</span>
          </label>
        )}
      </div>

      {someSelected && view !== 'drafts' && (
        <div className="me-bulk-bar" role="toolbar" aria-label="批量操作">
          <div className="me-bulk-actions">
            {inTrash ? (
              <button type="button" className="me-bulk-btn" onClick={() => bulk('restore')}><Icon name="undo" size={15} /> 恢复</button>
            ) : (
              <button type="button" className="me-bulk-btn" onClick={() => bulk(inArchive ? 'unarchive' : 'archive')}><Icon name={inArchive ? 'inbox' : 'archive'} size={15} /> {inArchive ? '移回收件箱' : '归档'}</button>
            )}
            {!inTrash && (
              <button type="button" className="me-bulk-btn is-danger" onClick={() => bulk('trash')}><Icon name="trash" size={15} /> 删除</button>
            )}
            <button type="button" className="me-bulk-btn" onClick={() => bulk('mark_read')}><Icon name="mailOpen" size={15} /> 已读</button>
            <button type="button" className="me-bulk-btn" onClick={() => bulk('mark_unread')}><Icon name="mail" size={15} /> 未读</button>
            <button type="button" className="me-bulk-btn" onClick={() => bulk('star')}><Icon name="star" size={15} /> 星标</button>
            <div className="me-bulk-label-wrap" ref={labelRef}>
              <button type="button" className="me-bulk-btn" onClick={() => setLabelMenuOpen(open => !open)} aria-haspopup="menu" aria-expanded={labelMenuOpen}>
                <Icon name="tag" size={15} /> 标签 <Icon name="chevronDown" size={12} />
              </button>
              {labelMenuOpen && (
                <div className="me-popover me-bulk-label-menu" role="menu">
                  {labels.length === 0 && <div className="me-popover-empty">还没有标签，先到阅读页或侧栏新建。</div>}
                  {labels.map(label => (
                    <button type="button" key={label.id} role="menuitem" className="me-menu-item" onClick={() => handleBulkLabel(label)}>
                      <span className="me-label-dot" style={{ background: themeColor(label.color) }} />
                      <span className="me-menu-item-main"><span>{label.name}</span></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {someSelected && !inTrash && view !== 'drafts' && (
        <div className="me-bulk-hint"><Icon name="shield" size={13} /> 批量操作会先询问你，并可在 15 秒内撤销；不会永久删除邮件。</div>
      )}

      {view === 'search' && (searchLoading || searchState) && (
        <div className="me-search-insight" aria-live="polite">
          {searchLoading ? (
            <div className="me-search-insight-loading"><Spinner size={15} /> <span>正在理解你的搜索…</span></div>
          ) : (
            <>
              <div className="me-search-insight-head">
                <span className={cx('me-search-mode', searchState.usedAi && 'is-ai')}>
                  <Icon name={searchState.usedAi ? 'sparkles' : 'search'} size={14} />
                  {searchState.usedAi ? 'AI 理解' : '关键词搜索'}
                </span>
                {searchState.usedAi && searchState.model && <span className="me-search-model">{searchState.provider ? `${searchState.provider} · ` : ''}{searchState.model}</span>}
                <button type="button" className="me-link-btn me-search-clear-all" onClick={() => onClearSearch?.()}>清除搜索</button>
              </div>
              <p className="me-search-explanation">{searchState.explanation || '正在整理查找条件…'}</p>
              {searchState.warning && (
                <div className="me-search-warning"><Icon name="alert" size={14} /> {searchState.warning}</div>
              )}
              {searchState.adjusted && !searchState.warning && (
                <div className="me-search-adjusted">已手动调整筛选条件，结果已更新。</div>
              )}
              {chips.length > 0 && (
                <div className="me-search-chips">
                  {chips.map(chip => (
                    <span className="me-search-chip" key={chip.key}>
                      {chip.label}
                      <button type="button" aria-label={`移除条件：${chip.label}`} onClick={() => onRemoveChip?.(chip.key)}>
                        <Icon name="x" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {error && <ErrorState message={error} onRetry={onRetry} />}

      {(loading || searchLoading) && <SkeletonList rows={7} />}

      {!loading && !searchLoading && !error && (
        <>
          {view === 'drafts' ? (
            <div className="me-drafts-list">
              {drafts.map(draft => (
                <DraftRow key={draft.id} draft={draft} onOpenDraft={onOpenDraft} onDeleteDraft={onDeleteDraft} />
              ))}
            </div>
          ) : (
            <div className="me-thread-list">
              {threads.map(thread => (
                <ThreadRow
                  key={thread.id}
                  thread={thread}
                  view={view}
                  selected={selectedThreadId === thread.id}
                  checked={selectedIds.includes(thread.id)}
                  onOpen={onOpenThread}
                  onToggleSelect={onToggleSelect}
                  onRowAction={onRowAction}
                />
              ))}
            </div>
          )}

          {showEmpty && empty}

          {view !== 'drafts' && threads.length > 0 && hasMore && (
            <div className="me-load-more">
              <button type="button" className="me-btn me-btn-quiet" onClick={() => onLoadMore?.()} disabled={loadingMore}>
                {loadingMore && <Spinner size={14} />}
                {loadingMore ? '正在加载…' : '加载更多'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

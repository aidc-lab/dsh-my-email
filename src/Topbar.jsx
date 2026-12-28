import React, { useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import { Spinner, useOutsideClick } from './ui.jsx'
import { cx, emptyFilters, SEARCH_FOLDER_OPTIONS } from './utils.js'

function greetingInfo() {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 11) return { text: '早上好' }
  if (hour >= 11 && hour < 14) return { text: '中午好' }
  if (hour >= 14 && hour < 18) return { text: '下午好' }
  return { text: '晚上好' }
}

function dateInputValue(ts) {
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function dateInputToTs(value, endOfDay = false) {
  if (!value) return null
  const parts = String(value).split('-').map(Number)
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return null
  const date = endOfDay
    ? new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999)
    : new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0)
  const time = date.getTime()
  return Number.isFinite(time) ? time : null
}

function formatGreetingName(account) {
  const source = account?.senderName || account?.name || account?.email || ''
  const name = account?.isDemo && source === '演示邮箱' ? '你' : String(source).split('@')[0]
  return name || '你'
}

export default function Topbar({
  account,
  counts = {},
  view,
  title,
  query,
  onQueryChange,
  onSearchSubmit,
  onClearSearch,
  searchState,
  onApplySearchFilters,
  onOpenMobileNav,
  onOpenSettings,
  onSync,
  syncing = false,
  ai = { available: false },
  mobileReading = false,
  onBackToList,
  searchInputRef,
  searchLoading = false,
}) {
  const [filterOpen, setFilterOpen] = useState(false)
  const [draft, setDraft] = useState(emptyFilters())
  const filterRef = useRef(null)
  useOutsideClick(filterRef, () => setFilterOpen(false), filterOpen)

  const greeting = greetingInfo()
  const name = formatGreetingName(account)
  const inSearch = view === 'search'
  const filters = searchState?.filters || emptyFilters()
  const subtitle = (() => {
    if (account?.syncing) return account.syncProgress?.message || '正在同步邮箱，请稍候。'
    if (account?.isDemo) return '你正在查看演示邮箱，可以放心体验所有功能。'
    if (!ai.available) return '连接 AI 后，我会帮你把重要邮件排在前面。'
    const focus = counts.focus || 0
    const reply = counts.needsReply || 0
    if (focus > 0 && reply > 0) return `今天有 ${focus} 封值得优先查看，其中 ${reply} 封在等你回复。`
    if (focus > 0) return `今天有 ${focus} 封值得优先查看，其余已替你排好序。`
    if (reply > 0) return `有 ${reply} 封邮件在等你回复，可以从「待我回复」开始。`
    return '收件箱很安静，可以先看看今日聚焦。'
  })()

  function openFilter() {
    setDraft({ ...emptyFilters(), ...filters })
    setFilterOpen(open => !open)
  }

  function applyFilters(event) {
    event?.preventDefault?.()
    const next = {
      ...emptyFilters(),
      q: String(draft.q || '').trim(),
      from: String(draft.from || '').trim(),
      since: draft.since ?? null,
      until: draft.until ?? null,
      folderScope: draft.folderScope || 'all',
      unread: Boolean(draft.unread),
      hasAttachment: Boolean(draft.hasAttachment),
      starred: Boolean(draft.starred),
    }
    if (Number.isFinite(next.since) && Number.isFinite(next.until) && next.since > next.until) {
      // 用户把起止日期选反了：交换日期本身，开始取当天 00:00，结束取当天 23:59:59。
      const swappedSince = dateInputToTs(dateInputValue(draft.until), false)
      const swappedUntil = dateInputToTs(dateInputValue(draft.since), true)
      next.since = swappedSince
      next.until = swappedUntil
    }
    setFilterOpen(false)
    onApplySearchFilters?.(next)
  }

  function resetFilters() {
    setDraft({ ...emptyFilters(), q: String(filters.q || '') })
  }

  return (
    <header className="me-topbar">
      <div className="me-topbar-left">
        {mobileReading ? (
          <button type="button" className="me-icon-btn me-mobile-only" aria-label="返回邮件列表" onClick={onBackToList}>
            <Icon name="arrowLeft" size={20} />
          </button>
        ) : (
          <button type="button" className="me-icon-btn me-mobile-only" aria-label="打开邮件导航" onClick={onOpenMobileNav}>
            <Icon name="menu" size={20} />
          </button>
        )}
        <div className="me-greeting">
          <div className="me-greeting-line">
            <h1>{greeting.text}，{name}。</h1>
          </div>
          <p title={subtitle}>{subtitle}</p>
        </div>
      </div>

      <form
        className="me-search"
        role="search"
        onSubmit={event => {
          event.preventDefault()
          onSearchSubmit?.(query)
        }}
      >
        <span className="me-search-icon"><Icon name="search" size={18} /></span>
        <input
          ref={searchInputRef}
          type="text"
          value={query}
          onChange={event => onQueryChange?.(event.target.value)}
          placeholder="搜索邮件，或描述你要找的内容…"
          aria-label="搜索邮件，支持自然语言"
          autoComplete="off"
          spellCheck="false"
          maxLength={500}
        />
        {searchLoading && <span className="me-search-spinner"><Spinner size={15} /></span>}
        {!searchLoading && query && (
          <button
            type="button"
            className="me-search-clear"
            aria-label="清空搜索"
            onMouseDown={event => event.preventDefault()}
            onClick={() => { onQueryChange?.(''); onClearSearch?.(); searchInputRef?.current?.focus() }}
          >
            <Icon name="x" size={15} />
          </button>
        )}
        <button type="submit" className="me-search-submit">搜索</button>
      </form>

      <div className="me-topbar-actions">
        {inSearch && (
          <div className="me-filter-wrap" ref={filterRef}>
            <button
              type="button"
              className={cx('me-btn me-btn-quiet me-btn-sm me-filter-btn', filterOpen && 'is-active')}
              onClick={openFilter}
              aria-haspopup="dialog"
              aria-expanded={filterOpen}
              title="筛选搜索结果"
            >
              <Icon name="filter" size={15} />
              <span>筛选</span>
            </button>
            {filterOpen && (
              <form className="me-popover me-filter-popover" onSubmit={applyFilters} aria-label="筛选搜索结果">
                <div className="me-filter-title">筛选结果</div>
                <label className="me-field me-field-compact">
                  <span>关键词</span>
                  <input className="me-input" value={draft.q || ''} onChange={event => setDraft(prev => ({ ...prev, q: event.target.value }))} placeholder="主题、正文或联系人" />
                </label>
                <label className="me-field me-field-compact">
                  <span>发件人</span>
                  <input className="me-input" value={draft.from || ''} onChange={event => setDraft(prev => ({ ...prev, from: event.target.value }))} placeholder="姓名或邮箱地址" />
                </label>
                <div className="me-field-row">
                  <label className="me-field me-field-compact">
                    <span>开始日期</span>
                    <input className="me-input" type="date" value={dateInputValue(draft.since)} onChange={event => setDraft(prev => ({ ...prev, since: dateInputToTs(event.target.value, false) }))} />
                  </label>
                  <label className="me-field me-field-compact">
                    <span>结束日期</span>
                    <input className="me-input" type="date" value={dateInputValue(draft.until)} onChange={event => setDraft(prev => ({ ...prev, until: dateInputToTs(event.target.value, true) }))} />
                  </label>
                </div>
                <label className="me-field me-field-compact">
                  <span>文件夹</span>
                  <select className="me-select" value={draft.folderScope || 'all'} onChange={event => setDraft(prev => ({ ...prev, folderScope: event.target.value }))}>
                    {SEARCH_FOLDER_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <div className="me-filter-checks">
                  <button type="button" className={cx('me-check-pill', draft.unread && 'is-active')} aria-pressed={Boolean(draft.unread)} onClick={() => setDraft(prev => ({ ...prev, unread: !prev.unread }))}>
                    {draft.unread && <Icon name="check" size={12} />} 未读
                  </button>
                  <button type="button" className={cx('me-check-pill', draft.hasAttachment && 'is-active')} aria-pressed={Boolean(draft.hasAttachment)} onClick={() => setDraft(prev => ({ ...prev, hasAttachment: !prev.hasAttachment }))}>
                    {draft.hasAttachment && <Icon name="check" size={12} />} 有附件
                  </button>
                  <button type="button" className={cx('me-check-pill', draft.starred && 'is-active')} aria-pressed={Boolean(draft.starred)} onClick={() => setDraft(prev => ({ ...prev, starred: !prev.starred }))}>
                    {draft.starred && <Icon name="check" size={12} />} 已加星标
                  </button>
                </div>
                <div className="me-filter-actions">
                  <button type="button" className="me-btn me-btn-quiet me-btn-sm" onClick={resetFilters}>重置</button>
                  <button type="submit" className="me-btn me-btn-primary me-btn-sm">应用筛选</button>
                </div>
              </form>
            )}
          </div>
        )}

        <button
          type="button"
          className={cx('me-topbar-ai', ai.available ? 'is-ready' : 'is-off')}
          onClick={onOpenSettings}
          title="查看 AI 与模型设置"
        >
          <span>{ai.available ? 'AI 已就绪' : 'AI 未连接'}</span>
        </button>

        {!account?.isDemo && (
          <button
            type="button"
            className="me-icon-btn"
            onClick={() => { onSync?.() }}
            disabled={!account || syncing}
            aria-label={syncing ? '正在同步邮箱' : '立即同步邮箱'}
            title={syncing ? '正在同步…' : '立即同步邮箱'}
          >
            {syncing ? <Spinner size={17} /> : <Icon name="refresh" size={18} />}
          </button>
        )}

        <button type="button" className="me-icon-btn me-topbar-settings" onClick={onOpenSettings} aria-label="设置" title="设置">
          <Icon name="settings" size={19} />
        </button>
      </div>
    </header>
  )
}

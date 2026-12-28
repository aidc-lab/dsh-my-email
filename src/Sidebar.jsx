import React, { useRef, useState } from 'react'
import { Icon, MailLogo } from './icons.jsx'
import { Avatar, HostSidebarToggle, Spinner, useOutsideClick } from './ui.jsx'
import { accountTitle, cx, formatRelative, shortProviderLabel, themeColor } from './utils.js'

const LABEL_COLORS = ['#3f6f96', '#4d8069', '#9a6a34', '#a85f52', '#756399', '#55799c', '#9b5f75']

function CountBadge({ count, active = false }) {
  if (!count || count <= 0) return null
  return <span className={cx('me-nav-count', active && 'is-active')}>{count > 99 ? '99+' : count}</span>
}

function NavItem({ icon, label, count = 0, active = false, onClick, accent = false, title }) {
  return (
    <button
      type="button"
      className={cx('me-nav-item', active && 'is-active', accent && 'is-accent')}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={title || label}
    >
      <span className="me-nav-icon"><Icon name={icon} size={18} /></span>
      <span className="me-nav-label">{label}</span>
      <CountBadge count={count} active={active} />
    </button>
  )
}

export default function Sidebar({
  accounts = [],
  selectedAccountId,
  onSelectAccount,
  counts = {},
  view = 'inbox',
  onViewChange,
  labels = [],
  onCreateLabel,
  onCompose,
  onOpenAccounts,
  onOpenSettings,
  onSync,
  syncing = false,
  onAnalyzePending,
  pendingBusy = false,
  ai = { available: false, pending: 0 },
  activity = [],
  onUndo,
  undoBusy = false,
  mobileOpen = false,
  onCloseMobile,
  hostSidebarCollapsed = false,
  onToggleHostSidebar = null,
}) {
  const [accountOpen, setAccountOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [labelOpen, setLabelOpen] = useState(false)
  const [labelName, setLabelName] = useState('')
  const [labelColor, setLabelColor] = useState(LABEL_COLORS[0])
  const [labelBusy, setLabelBusy] = useState(false)
  const [labelError, setLabelError] = useState('')

  const accountRef = useRef(null)
  const activityRef = useRef(null)
  useOutsideClick(accountRef, () => setAccountOpen(false), accountOpen)
  useOutsideClick(activityRef, () => setActivityOpen(false), activityOpen)

  const account = accounts.find(item => item.id === selectedAccountId) || accounts[0] || null
  const undoable = activity.filter(batch => batch.available).length

  function go(nextView) {
    onViewChange?.(nextView)
    onCloseMobile?.()
    setAccountOpen(false)
    setActivityOpen(false)
  }

  async function submitLabel(event) {
    event?.preventDefault?.()
    const name = labelName.trim()
    if (!name) {
      setLabelError('请输入标签名称')
      return
    }
    setLabelBusy(true)
    setLabelError('')
    try {
      await onCreateLabel?.(name, labelColor)
      setLabelName('')
      setLabelOpen(false)
    } catch (error) {
      setLabelError(error?.message || '创建标签失败，请重试')
    } finally {
      setLabelBusy(false)
    }
  }

  return (
    <aside className={cx('me-sidebar', mobileOpen && 'is-mobile-open')} aria-label="邮件导航">
      <div className="me-brand-row">
        <div className="me-brand-cluster">
          {hostSidebarCollapsed && (
            <HostSidebarToggle onToggle={onToggleHostSidebar} />
          )}
          <div className="me-brand">
            <MailLogo size={33} />
            <div>
              <span className="me-brand-name">我的邮件</span>
              <span className="me-brand-sub">AI 邮件工作台</span>
            </div>
          </div>
        </div>
        <button type="button" className="me-sidebar-mobile-close" aria-label="关闭邮件导航" onClick={onCloseMobile}>
          <Icon name="x" size={19} />
        </button>
      </div>

      {account && (
        <div className="me-account-wrap" ref={accountRef}>
          <button
            type="button"
            className="me-account-button"
            onClick={() => setAccountOpen(open => !open)}
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            title="切换邮箱账户"
          >
            <Avatar name={accountTitle(account)} email={account.email} color={account.color} size={34} />
            <span className="me-account-meta">
              <strong>{accountTitle(account)}</strong>
              <small>{account.email}</small>
            </span>
            <Icon name="chevronDown" size={15} className={cx('me-account-chevron', accountOpen && 'is-open')} />
          </button>
          {accountOpen && (
            <div className="me-popover me-account-menu" role="menu" aria-label="邮箱账户">
              <div className="me-popover-caption">邮箱账户</div>
              {accounts.map(item => (
                <button
                  type="button"
                  key={item.id}
                  role="menuitemradio"
                  aria-checked={item.id === account.id}
                  className={cx('me-menu-item', item.id === account.id && 'is-selected')}
                  onClick={() => {
                    setAccountOpen(false)
                    if (item.id !== account.id) onSelectAccount?.(item.id)
                  }}
                >
                  <Avatar name={accountTitle(item)} email={item.email} color={item.color} size={26} />
                  <span className="me-menu-item-main">
                    <span>{accountTitle(item)}</span>
                    <small>{item.email}</small>
                  </span>
                  {item.isDemo && <span className="me-tag me-tag-soft">演示</span>}
                  {item.id === account.id && <Icon name="check" size={15} />}
                </button>
              ))}
              <div className="me-popover-divider" />
              <button type="button" role="menuitem" className="me-menu-item" onClick={() => { setAccountOpen(false); onOpenAccounts?.('add') }}>
                <span className="me-menu-item-icon"><Icon name="plus" size={16} /></span>
                <span className="me-menu-item-main"><span>添加邮箱账户</span></span>
              </button>
              <button type="button" role="menuitem" className="me-menu-item" onClick={() => { setAccountOpen(false); onOpenAccounts?.('manage') }}>
                <span className="me-menu-item-icon"><Icon name="settings" size={16} /></span>
                <span className="me-menu-item-main"><span>管理邮箱账户</span></span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="me-compose-wrap">
        <button type="button" className="me-compose-btn" onClick={() => { onCompose?.(); onCloseMobile?.() }}>
          <Icon name="pencil" size={17} />
          <span>写邮件</span>
        </button>
      </div>

      <nav className="me-nav" aria-label="邮件视图">
        <div className="me-nav-section">
          <div className="me-nav-caption">智能视图</div>
          <NavItem icon="focus" label="今日聚焦" count={counts.focus} active={view === 'focus'} onClick={() => go('focus')} accent title="AI 排好优先级的今日邮件" />
          <NavItem icon="inbox" label="收件箱" count={counts.inboxUnread} active={view === 'inbox'} onClick={() => go('inbox')} title="收件箱未读邮件" />
          <NavItem icon="reply" label="待我回复" count={counts.needsReply} active={view === 'needs_reply'} onClick={() => go('needs_reply')} />
          <NavItem icon="star" label="已加星标" active={view === 'starred'} onClick={() => go('starred')} />
          <NavItem icon="sent" label="已发送" active={view === 'sent'} onClick={() => go('sent')} />
          <NavItem icon="pencil" label="草稿" count={counts.drafts} active={view === 'drafts'} onClick={() => go('drafts')} />
        </div>

        <div className="me-nav-section me-labels-section">
          <div className="me-nav-caption-row">
            <span className="me-nav-caption">标签</span>
            <button
              type="button"
              className="me-nav-add"
              aria-label="新建标签"
              title="新建标签"
              onClick={() => { setLabelOpen(open => !open); setLabelError('') }}
            >
              <Icon name={labelOpen ? 'x' : 'plus'} size={14} />
            </button>
          </div>
          {labelOpen && (
            <form className="me-label-create" onSubmit={submitLabel}>
              <input
                className="me-input me-input-dark"
                value={labelName}
                onChange={event => { setLabelName(event.target.value); setLabelError('') }}
                placeholder="标签名称，如「发票」"
                maxLength={24}
                aria-label="标签名称"
                data-autofocus
              />
              <div className="me-label-colors" role="group" aria-label="标签颜色">
                {LABEL_COLORS.map(color => (
                  <button
                    type="button"
                    key={color}
                    className={cx('me-label-color', labelColor === color && 'is-selected')}
                    style={{ background: color }}
                    aria-label={`选择颜色 ${color}`}
                    aria-pressed={labelColor === color}
                    onClick={() => setLabelColor(color)}
                  />
                ))}
              </div>
              {labelError && <div className="me-label-error" role="alert">{labelError}</div>}
              <div className="me-label-create-actions">
                <button type="button" className="me-mini-btn" onClick={() => { setLabelOpen(false); setLabelError('') }} disabled={labelBusy}>取消</button>
                <button type="submit" className="me-mini-btn is-primary" disabled={labelBusy}>{labelBusy ? '创建中…' : '创建'}</button>
              </div>
            </form>
          )}
          <div className="me-label-list">
            {labels.length === 0 && !labelOpen && <div className="me-label-empty">用标签整理项目与客户</div>}
            {labels.map(label => {
              const active = view === `label:${label.id}`
              return (
                <button
                  type="button"
                  key={label.id}
                  className={cx('me-nav-item me-label-item', active && 'is-active')}
                  onClick={() => go(`label:${label.id}`)}
                  aria-current={active ? 'page' : undefined}
                  title={label.name}
                >
                  <span className="me-label-dot" style={{ background: themeColor(label.color) || '#3f6f96' }} />
                  <span className="me-nav-label">{label.name}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="me-nav-section">
          <div className="me-nav-caption">更多</div>
          <NavItem icon="archive" label="已归档" active={view === 'archive'} onClick={() => go('archive')} />
          <NavItem icon="trash" label="已删除" active={view === 'trash'} onClick={() => go('trash')} />
        </div>
      </nav>

      <div className="me-sidebar-foot">
        {ai?.available && ai.pending > 0 && (
          <button type="button" className="me-sidebar-ai" onClick={() => { onAnalyzePending?.(); onCloseMobile?.() }} disabled={pendingBusy}>
            <span className="me-sidebar-ai-icon">{pendingBusy ? <Spinner size={14} /> : <Icon name="sparkles" size={15} />}</span>
            <span>{pendingBusy ? '正在整理…' : `待分析 ${ai.pending} 封`}</span>
            {!pendingBusy && <Icon name="arrowUp" size={13} style={{ transform: 'rotate(45deg)' }} />}
          </button>
        )}

        <div className="me-sidebar-activity-wrap" ref={activityRef}>
          <button
            type="button"
            className={cx('me-side-link', activityOpen && 'is-active')}
            onClick={() => setActivityOpen(open => !open)}
            aria-haspopup="dialog"
            aria-expanded={activityOpen}
          >
            <Icon name="clock" size={16} />
            <span>最近操作</span>
            {undoable > 0 && <span className="me-side-dot" aria-label={`${undoable} 个可撤销操作`} />}
          </button>
          {activityOpen && (
            <div className="me-activity-popover" role="dialog" aria-label="最近操作记录">
              <div className="me-activity-head">
                <strong>最近操作</strong>
                <small>整理动作可在这里撤销</small>
              </div>
              {activity.length === 0 && <div className="me-activity-empty">还没有可以撤销的操作。</div>}
              <div className="me-activity-list">
                {activity.slice(0, 15).map(batch => (
                  <div className="me-activity-item" key={batch.id}>
                    <div className="me-activity-text">
                      <span>{batch.label || '整理邮件'}</span>
                      <small>{formatRelative(batch.createdAt)}{batch.undoneAt ? ' · 已撤销' : ''}</small>
                    </div>
                    {batch.available ? (
                      <button type="button" className="me-mini-btn is-primary" disabled={undoBusy} onClick={() => { onUndo?.(batch.id); setActivityOpen(false) }}>撤销</button>
                    ) : (
                      <span className="me-activity-state">{batch.undoneAt ? '已撤销' : '已过期'}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {account && (
          <button
            type="button"
            className="me-side-link me-sync-link"
            onClick={() => { onSync?.(); onCloseMobile?.() }}
            disabled={account.isDemo || syncing}
            title={account.isDemo ? '演示邮箱为本地示例数据，无需同步' : '立即同步该邮箱'}
          >
            {syncing ? <Spinner size={15} /> : <Icon name="refresh" size={16} />}
            <span>{account.isDemo ? '演示邮箱 · 本地示例' : syncing ? '正在同步…' : '立即同步'}</span>
          </button>
        )}
        {account && !account.isDemo && (
          <div className="me-sync-caption">
            {account.syncing
              ? (account.syncProgress?.message || '正在连接邮箱…')
              : account.syncError
                ? `同步未完成：${account.syncError}`
                : account.lastSyncAt
                  ? `上次同步 ${formatRelative(account.lastSyncAt)}`
                  : '尚未同步，点击上方按钮开始'}
          </div>
        )}

        <div className="me-sidebar-foot-row">
          <button type="button" className="me-side-link" onClick={onOpenSettings}>
            <Icon name="settings" size={16} />
            <span>设置</span>
          </button>
          {account && <span className="me-side-provider">{account.isDemo ? '演示' : shortProviderLabel(account.provider)}</span>}
        </div>
      </div>
    </aside>
  )
}

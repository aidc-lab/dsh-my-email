import React, { useMemo, useState } from 'react'
import { Icon } from './icons.jsx'
import { Avatar, ConfirmDialog, Modal, Spinner } from './ui.jsx'
import { api } from './api.js'
import { accountTitle, cx, formatRelative, shortProviderLabel } from './utils.js'

const PROVIDERS = [
  {
    value: 'qq', label: 'QQ 邮箱', icon: 'mail', hint: '使用 QQ 邮箱网页版中生成的「授权码」，不是 QQ 密码。',
    imapHost: 'imap.qq.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.qq.com', smtpPort: 465, smtpSecure: true,
  },
  {
    value: '163', label: '163 邮箱', icon: 'mail', hint: '在 163 邮箱网页版「设置 → POP3/SMTP/IMAP」中开启 IMAP/SMTP 并获取授权码。',
    imapHost: 'imap.163.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.163.com', smtpPort: 465, smtpSecure: true,
  },
  {
    value: '126', label: '126 邮箱', icon: 'mail', hint: '在 126 邮箱网页版「设置 → POP3/SMTP/IMAP」中开启服务并获取授权码。',
    imapHost: 'imap.126.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.126.com', smtpPort: 465, smtpSecure: true,
  },
  {
    value: 'gmail', label: 'Gmail', icon: 'mail', hint: '通常需要开启两步验证并生成「应用专用密码」，普通登录密码可能无法连接。',
    imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true,
  },
  {
    value: 'outlook', label: 'Outlook', icon: 'mail', hint: '部分 Outlook / Microsoft 365 账户只允许 OAuth 或应用密码；如果连接失败，请检查账户的安全设置。',
    imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false,
  },
  {
    value: 'icloud', label: 'iCloud', icon: 'mail', hint: '使用 Apple ID 的「App 专用密码」；需要先在 Apple ID 设置中开启双重认证。',
    imapHost: 'imap.mail.me.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.mail.me.com', smtpPort: 587, smtpSecure: false,
  },
  {
    value: 'exmail', label: '腾讯企业邮', icon: 'mail', hint: '使用客户端专用密码，或按企业管理员要求开启安全登录。',
    imapHost: 'imap.exmail.qq.com', imapPort: 993, imapSecure: true,
    smtpHost: 'smtp.exmail.qq.com', smtpPort: 465, smtpSecure: true,
  },
  {
    value: 'custom', label: '其他 / 自定义', icon: 'settings', hint: '手动填写 IMAP 与 SMTP 服务器信息，适用于自建邮箱或其他服务商。',
    imapHost: '', imapPort: 993, imapSecure: true,
    smtpHost: '', smtpPort: 465, smtpSecure: true,
  },
]

const INITIAL_PROVIDER = PROVIDERS[0]

function bindProvider(provider) {
  return {
    provider: provider.value,
    imapHost: provider.imapHost,
    imapPort: provider.imapPort,
    imapSecure: provider.imapSecure,
    smtpHost: provider.smtpHost,
    smtpPort: provider.smtpPort,
    smtpSecure: provider.smtpSecure,
  }
}

export default function AccountModal({
  mode = 'manage',
  accounts = [],
  selectedAccountId = null,
  onClose,
  onSwitch,
  onAdded,
  onRemoved,
  onAddDemo,
}) {
  const [step, setStep] = useState(mode === 'add' ? 'add' : 'manage')
  const [busy, setBusy] = useState(false)
  const [demoBusy, setDemoBusy] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState(null)
  const [removeBusy, setRemoveBusy] = useState(false)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const [senderName, setSenderName] = useState('')
  const [username, setUsername] = useState('')
  const [server, setServer] = useState(() => bindProvider(INITIAL_PROVIDER))
  const [advanced, setAdvanced] = useState(false)

  const activeProvider = useMemo(() => PROVIDERS.find(item => item.value === server.provider) || PROVIDERS[PROVIDERS.length - 1], [server.provider])
  const hasDemo = accounts.some(item => item.isDemo)

  function chooseProvider(value) {
    const provider = PROVIDERS.find(item => item.value === value)
    if (!provider) return
    setServer(bindProvider(provider))
    setError('')
  }

  function switchToAdd() {
    setError('')
    setStep('add')
  }

  function switchToManage() {
    setError('')
    setStep('manage')
  }

  async function submitAdd(event) {
    event?.preventDefault?.()
    if (busy) return
    setError('')
    if (!email.trim()) { setError('请输入邮箱地址'); return }
    if (!password) { setError('请输入邮箱密码或应用专用授权码'); return }
    if (!server.imapHost.trim() || !server.smtpHost.trim()) { setError('请填写 IMAP 与 SMTP 服务器地址'); return }
    setBusy(true)
    try {
      const created = await api.addAccount({
        email: email.trim(),
        password,
        provider: server.provider,
        name: name.trim(),
        senderName: senderName.trim(),
        username: username.trim() || email.trim(),
        imapHost: server.imapHost.trim(),
        imapPort: Number(server.imapPort) || undefined,
        imapSecure: Boolean(server.imapSecure),
        smtpHost: server.smtpHost.trim(),
        smtpPort: Number(server.smtpPort) || undefined,
        smtpSecure: Boolean(server.smtpSecure),
      })
      setPassword('')
      setBusy(false)
      await onAdded?.(created)
    } catch (addError) {
      setBusy(false)
      setError(addError?.message || '连接失败，请检查邮箱地址、授权码和服务器设置。')
    }
  }

  async function confirmRemove() {
    if (!removeTarget || removeBusy) return
    setRemoveBusy(true)
    setError('')
    try {
      await api.removeAccount(removeTarget.id)
      setRemoveBusy(false)
      const removed = removeTarget
      setRemoveTarget(null)
      await onRemoved?.(removed)
    } catch (removeError) {
      setRemoveBusy(false)
      setRemoveTarget(null)
      setError(removeError?.message || '移除账户失败，请稍后重试。')
    }
  }

  async function addDemo() {
    if (demoBusy) return
    setDemoBusy(true)
    setError('')
    try {
      const account = await api.addDemo()
      setDemoBusy(false)
      await onAdded?.(account, { demo: true })
    } catch (demoError) {
      setDemoBusy(false)
      setError(demoError?.message || '添加演示邮箱失败，请稍后重试。')
    }
  }

  const addMode = step === 'add'
  const busyAny = busy || demoBusy || removeBusy
  const close = busyAny ? () => {} : onClose

  const addForm = (
    <>
      {error && (
        <div className="me-form-alert is-error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="me-account-provider-section">
        <div className="me-field-label">选择邮箱服务商</div>
        <div className="me-provider-grid" role="radiogroup" aria-label="邮箱服务商">
          {PROVIDERS.map(provider => (
            <button
              key={provider.value}
              type="button"
              role="radio"
              aria-checked={server.provider === provider.value}
              className={cx('me-provider-card', server.provider === provider.value && 'is-active')}
              onClick={() => chooseProvider(provider.value)}
              disabled={busy}
            >
              <span className="me-provider-card-icon"><Icon name={provider.icon} size={17} /></span>
              <span>{provider.label}</span>
              {server.provider === provider.value && <Icon name="check" size={14} className="me-provider-card-check" />}
            </button>
          ))}
        </div>
        <p className="me-provider-hint"><Icon name="info" size={13} /> {activeProvider.hint}</p>
      </div>

      <div className="me-form-grid">
        <label className="me-field">
          <span>邮箱地址</span>
          <input
            type="email"
            className="me-input"
            value={email}
            onChange={event => { setEmail(event.target.value); setError('') }}
            placeholder="you@example.com"
            autoComplete="username"
            autoFocus
            disabled={busy}
            maxLength={254}
          />
        </label>
        <label className="me-field">
          <span>密码 / 应用专用授权码</span>
          <div className="me-secret-input">
            <input
              type={showPassword ? 'text' : 'password'}
              className="me-input"
              value={password}
              onChange={event => { setPassword(event.target.value); setError('') }}
              placeholder="填写授权码，而不是网页登录密码"
              autoComplete="new-password"
              disabled={busy}
              maxLength={512}
            />
            <button type="button" className="me-secret-toggle" onClick={() => setShowPassword(open => !open)} tabIndex={-1} aria-label={showPassword ? '隐藏授权码' : '显示授权码'}>
              {showPassword ? '隐藏' : '显示'}
            </button>
          </div>
        </label>
        <label className="me-field">
          <span>账户备注名 <small>可选</small></span>
          <input
            type="text"
            className="me-input"
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="例如：工作邮箱、个人邮箱"
            disabled={busy}
            maxLength={80}
          />
        </label>
        <label className="me-field">
          <span>发件人署名 <small>可选</small></span>
          <input
            type="text"
            className="me-input"
            value={senderName}
            onChange={event => setSenderName(event.target.value)}
            placeholder="例如：王敏"
            disabled={busy}
            maxLength={80}
          />
        </label>
      </div>

      <div className="me-account-advanced">
        <button type="button" className="me-account-advanced-toggle" onClick={() => setAdvanced(open => !open)} aria-expanded={advanced}>
          <Icon name={advanced ? 'chevronDown' : 'chevronRight'} size={15} />
          <span>高级：服务器与端口设置</span>
          <small>{server.imapHost || '未填写'}</small>
        </button>
        {advanced && (
          <div className="me-account-advanced-body">
            <div className="me-form-grid">
              <label className="me-field">
                <span>IMAP 服务器</span>
                <input type="text" className="me-input" value={server.imapHost} onChange={event => setServer(prev => ({ ...prev, imapHost: event.target.value }))} placeholder="imap.example.com" disabled={busy} autoComplete="off" spellCheck={false} />
              </label>
              <div className="me-field-row">
                <label className="me-field">
                  <span>IMAP 端口</span>
                  <input type="number" className="me-input" value={server.imapPort} onChange={event => setServer(prev => ({ ...prev, imapPort: event.target.value }))} min={1} max={65535} disabled={busy} />
                </label>
                <label className="me-field me-field-inline">
                  <input type="checkbox" checked={Boolean(server.imapSecure)} onChange={event => setServer(prev => ({ ...prev, imapSecure: event.target.checked }))} disabled={busy} />
                  <span>SSL/TLS</span>
                </label>
              </div>
              <label className="me-field">
                <span>SMTP 服务器</span>
                <input type="text" className="me-input" value={server.smtpHost} onChange={event => setServer(prev => ({ ...prev, smtpHost: event.target.value }))} placeholder="smtp.example.com" disabled={busy} autoComplete="off" spellCheck={false} />
              </label>
              <div className="me-field-row">
                <label className="me-field">
                  <span>SMTP 端口</span>
                  <input type="number" className="me-input" value={server.smtpPort} onChange={event => setServer(prev => ({ ...prev, smtpPort: event.target.value }))} min={1} max={65535} disabled={busy} />
                </label>
                <label className="me-field me-field-inline">
                  <input type="checkbox" checked={Boolean(server.smtpSecure)} onChange={event => setServer(prev => ({ ...prev, smtpSecure: event.target.checked }))} disabled={busy} />
                  <span>SSL/TLS</span>
                </label>
              </div>
              <label className="me-field me-field-wide">
                <span>登录用户名 <small>默认与邮箱地址相同</small></span>
                <input type="text" className="me-input" value={username} onChange={event => setUsername(event.target.value)} placeholder={email || 'you@example.com'} disabled={busy} autoComplete="off" spellCheck={false} />
              </label>
            </div>
            <p className="me-form-hint">465 端口通常配合 SSL/TLS；587 端口通常关闭 SSL/TLS 并使用 STARTTLS。不确定时请保持服务商预设。</p>
          </div>
        )}
      </div>

      <div className="me-account-security">
        <span className="me-account-security-icon"><Icon name="shield" size={16} /></span>
        <div>
          <strong>授权码只保存在本机</strong>
          <p>密码保存在 DSH 凭证存储中，不会显示在界面或写入日志。添加前会分别测试 IMAP 与 SMTP 连接。</p>
        </div>
      </div>
    </>
  )

  const manageView = (
    <>
      {error && (
        <div className="me-form-alert is-error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      )}
      <div className="me-account-manage-head">
        <p>已连接的邮箱。邮件、AI 摘要和草稿都只保存在本机；你可以随时切换或移除账户。</p>
      </div>
      {accounts.length === 0 ? (
        <div className="me-account-empty">
          <span className="me-empty-icon"><Icon name="mail" size={24} /></span>
          <strong>还没有连接邮箱</strong>
          <p>添加一个真实邮箱，或先用演示邮箱体验整理、AI 摘要与写信。</p>
          <div className="me-account-empty-actions">
            <button type="button" className="me-btn me-btn-primary me-btn-sm" onClick={switchToAdd}>连接我的邮箱</button>
            {!hasDemo && (
              <button type="button" className="me-btn me-btn-sm" onClick={addDemo} disabled={demoBusy}>
                {demoBusy ? <Spinner size={14} /> : <Icon name="sparkles" size={14} />} 先体验演示邮箱
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="me-account-list">
          {accounts.map(item => {
            const active = item.id === selectedAccountId
            return (
              <div key={item.id} className={cx('me-account-row', active && 'is-selected')}>
                <Avatar name={accountTitle(item)} email={item.email} color={item.color} size={40} />
                <div className="me-account-row-main">
                  <div className="me-account-row-title">
                    <strong>{accountTitle(item)}</strong>
                    {item.isDemo && <span className="me-tag me-tag-soft">演示</span>}
                    {active && <span className="me-tag me-tag-accent">当前</span>}
                  </div>
                  <div className="me-account-row-email">{item.email}</div>
                  <div className="me-account-row-meta">
                    <span>{item.isDemo ? '本地示例数据' : shortProviderLabel(item.provider)}</span>
                    {!item.isDemo && item.lastSyncAt && <span>上次同步 {formatRelative(item.lastSyncAt)}</span>}
                    {!item.isDemo && item.syncError && <span className="is-error">同步失败：{item.syncError}</span>}
                  </div>
                </div>
                <div className="me-account-row-actions">
                  {!active && (
                    <button type="button" className="me-btn me-btn-sm me-btn-quiet" onClick={() => onSwitch?.(item.id)} disabled={busyAny || removeBusy}>
                      切换
                    </button>
                  )}
                  <button
                    type="button"
                    className="me-icon-btn me-account-remove"
                    aria-label={`移除邮箱 ${item.email}`}
                    title="移除邮箱账户"
                    onClick={() => { setError(''); setRemoveTarget(item) }}
                    disabled={busyAny || removeBusy}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {accounts.length > 0 && !hasDemo && (
        <div className="me-account-demo-row">
          <div>
            <strong>想先看看效果？</strong>
            <span>演示邮箱使用本地示例邮件，不会连接任何服务器。</span>
          </div>
          <button type="button" className="me-btn me-btn-sm" onClick={addDemo} disabled={demoBusy || removeBusy}>
            {demoBusy ? <Spinner size={14} /> : <Icon name="sparkles" size={14} />} 添加演示邮箱
          </button>
        </div>
      )}
      <p className="me-form-hint me-account-manage-note"><Icon name="info" size={13} /> 邮件同步使用 IMAP / SMTP。部分服务商（如 Gmail、Outlook）需要先在网页端开启 IMAP 并生成应用专用密码；本插件当前不支持 OAuth 登录。</p>
    </>
  )

  return (
    <>
      <Modal
        title={addMode ? '连接邮箱账户' : '邮箱账户'}
        subtitle={addMode ? '添加后会自动测试连接并保存授权信息；稍等片刻即可开始同步。' : '管理已连接的邮箱与授权信息'}
        icon={addMode ? 'lock' : 'mail'}
        size="lg"
        eyebrow="我的邮件"
        className="me-account-modal"
        onClose={close}
        backdropClose={!busyAny}
        footer={addMode ? (
          <>
            {accounts.length > 0 && (
              <button type="button" className="me-btn me-btn-quiet me-account-foot-back" onClick={switchToManage} disabled={busy}>
                <Icon name="arrowLeft" size={15} /> 返回账户列表
              </button>
            )}
            <div className="me-modal-foot-spacer" />
            <button type="button" className="me-btn me-btn-quiet" onClick={close} disabled={busy}>取消</button>
            <button type="submit" form="me-account-add-form" className="me-btn me-btn-primary" disabled={busy || !email.trim() || !password}>
              {busy ? <><Spinner size={14} light /> 正在测试连接…</> : <><Icon name="lock" size={15} /> 测试连接并添加</>}
            </button>
          </>
        ) : (
          <>
            <div className="me-modal-foot-spacer" />
            <button type="button" className="me-btn me-btn-quiet" onClick={close} disabled={busyAny}>关闭</button>
            {step === 'manage' && accounts.length > 0 && (
              <button type="button" className="me-btn me-btn-primary" onClick={switchToAdd} disabled={busyAny}>
                <Icon name="plus" size={15} /> 添加邮箱
              </button>
            )}
          </>
        )}
      >
        {addMode ? (
          <form id="me-account-add-form" onSubmit={submitAdd} noValidate>
            {addForm}
          </form>
        ) : manageView}
      </Modal>
      {removeTarget && (
        <ConfirmDialog
          title="移除这个邮箱账户？"
          description={`将移除本地保存的邮件缓存、草稿与授权信息（${removeTarget.email}）。邮箱服务器上的邮件不会被删除。此操作不可撤销。`}
          confirmText={removeBusy ? '正在移除…' : '移除账户'}
          cancelText="保留账户"
          tone="danger"
          icon="trash"
          busy={removeBusy}
          onCancel={() => { if (!removeBusy) setRemoveTarget(null) }}
          onConfirm={confirmRemove}
        />
      )}
    </>
  )
}
